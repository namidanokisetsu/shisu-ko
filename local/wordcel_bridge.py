"""Local Wordcel lookup for the Turkish Shisu-ko launcher."""
import atexit
import ipaddress
import json
import logging
import math
import os
from pathlib import Path
import queue
import subprocess
import tempfile
from threading import Lock, Thread
from anki_export import Exporter, configuration
from rust_lookup import lookup


PATH = "/wordcel"
ORIGIN = "chrome-extension://kjdgcecmoeakmeclhpeahjempipflaoo"
PICTURE_WAIT = 1.0
log = logging.getLogger(__name__)


class Worker:
    def __init__(self, command):
        self.command = command
        self.lock = Lock()
        self.process = None
        self.responses = None
        atexit.register(self.close)

    def start(self):
        if self.process is not None and self.process.poll() is None:
            return
        self.responses = queue.Queue()
        self.process = subprocess.Popen(
            self.command,
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, encoding="utf-8", bufsize=1,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        Thread(target=self.read_responses, args=(self.process.stdout, self.responses), daemon=True).start()

    @staticmethod
    def read_responses(stream, responses):
        with stream:
            for line in stream:
                responses.put(line)
        responses.put(None)

    def close(self):
        process, self.process = self.process, None
        if process is not None and process.poll() is None:
            process.terminate()
            try:
                process.wait(timeout=3)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()
        if process is not None:
            process.stdin.close()

    def request(self, payload):
        with self.lock:
            self.start()
            try:
                self.process.stdin.write(json.dumps(payload, ensure_ascii=False) + "\n")
                self.process.stdin.flush()
                line = self.responses.get(timeout=15)
                if line is None:
                    raise OSError("Wordcel’s lookup process stopped.")
                return json.loads(line)
            except (OSError, ValueError, queue.Empty):
                self.close()
                raise


def subtitle_context(server, app, request):
    video_id, line, time = request.get("video"), request["line"], request.get("time")
    if not isinstance(video_id, str) or not server.VIDEO_ID_RE.fullmatch(video_id):
        return None, None, []
    with app.lock:
        session = app.sessions.get(video_id)
    if session is None:
        return None, None, []
    with session.lock:
        cues = sorted(session.cues, key=lambda cue: cue["start"])
        if request["action"] == "mine":
            if request.get("session") != session.token:
                return None, None, []
            cue = next((cue for cue in cues if cue["id"] == request.get("cue") and cue["text"] == line), None)
        else:
            time = time if type(time) in (int, float) and math.isfinite(time) and not session.live else session.want_t
            cue = min((cue for cue in cues if cue["text"] == line),
                      key=lambda cue: abs(cue["start"] - time), default=None)
        if cue is None:
            return None, None, []
        index = cues.index(cue)
        return session, cue, cues[max(0, index - 1):index + 2]


def mining_picture(miner, session, cue, settings, picture_slot):
    # The prefetch may already have the exact frame. Keep a slow YouTube request off the save path.
    ready = miner.premine.take(session, cue, settings, wait=0)
    if ready["picture"]:
        return ready["picture"]
    if not picture_slot.acquire(blocking=False):
        return None

    result = queue.Queue(maxsize=1)

    def fetch():
        try:
            result.put(miner.picture(session, cue))
        finally:
            picture_slot.release()

    try:
        Thread(target=fetch, daemon=True, name="wordcel-picture").start()
    except RuntimeError:
        picture_slot.release()
        log.exception("Could not start Wordcel picture capture")
        return None
    try:
        return result.get(timeout=PICTURE_WAIT)
    except queue.Empty:
        log.info("Wordcel picture took too long; adding the card without it")
        return None


def prepare_media(server, app, session, cue, neighbors, directory, picture_slot):
    if app.miner is None:
        return {}
    with session.lock:
        settings = session.anki or server.ANKI_SETTINGS_DEFAULT
    media = {}
    span = {"start": neighbors[0]["start"], "end": neighbors[-1]["end"]}
    start, end = server.clip_span(span, settings["pad_ms"])
    connected = all(b["start"] - a["end"] <= server.MINE_CONTEXT_GAP
                    for a, b in zip(neighbors, neighbors[1:]))
    if not connected or end - start > server.MAX_CLIP_SECONDS:
        start, end = server.clip_span(cue, settings["pad_ms"])
    try:
        data, _, extension = app.clip(session.video_id, start, end, settings["format"])
        path = Path(directory) / f"sentence.{extension}"
        path.write_bytes(data)
        media["sentence_audio"] = {"path": str(path)}
    except (server.ClipNotReady, ValueError, OSError) as error:
        log.info("Wordcel sentence audio unavailable: %s", error)
    if app.miner.frames is not None:
        picture = mining_picture(app.miner, session, cue, settings, picture_slot)
        if picture:
            path = Path(directory) / "picture.jpg"
            path.write_bytes(picture)
            media["picture"] = {"path": str(path)}
    return media


def install(server, executable, dictionaries, resources, profile, anki_path, extension_origin=ORIGIN):
    worker = Worker([str(executable), "--library", str(dictionaries)])
    settings_path = dictionaries.parent / "settings.json"
    audio = Worker([str(executable), "--popup-audio", str(resources), str(settings_path), profile])
    picture_slot = Lock()
    try:
        worker.start()
    except OSError as error:
        log.warning("Wordcel lookup unavailable: %s", error)

    class LookupHandler(server.Handler):
        def do_POST(self):
            if self.path != PATH:
                return super().do_POST()
            origin = self.headers.get("Origin")
            if (not ipaddress.ip_address(self.client_address[0]).is_loopback
                    or origin not in (None, extension_origin)
                    or self.headers.get("X-Shisuko-Wordcel") != "1"):
                return self._json(403, {"ok": False, "error": "Lookup caller not allowed."}, close=True)
            try:
                length = int(self.headers.get("Content-Length", "0"))
                if not 0 < length <= 12000:
                    return self._json(400, {"ok": False, "error": "Invalid lookup size."}, close=True)
                request = json.loads(self.rfile.read(length))
                if not isinstance(request, dict):
                    raise ValueError("Invalid lookup request.")
                action = request.get("action")
                if action == "audio_settings":
                    return self._json(200, audio.request({"action": "settings"}))
                if action == "audio":
                    return self._json(200, play_audio(audio, request.get("audio")))
                try:
                    anki = configuration(anki_path)
                except (ValueError, OSError):
                    if action != "lookup":
                        raise
                    anki = None
                if action == "browse":
                    note = request.get("note")
                    if not anki or type(note) is not int or note <= 0:
                        raise ValueError("No Anki note to open.")
                    Exporter(server, anki).call("guiBrowse", query=f"nid:{note}")
                    return self._json(200, {"ok": True})
                if action not in ("lookup", "mine"):
                    raise ValueError("Unknown lookup action.")
                line, start, end = request.get("line"), request.get("start"), request.get("end")
                if (not isinstance(line, str) or len(line) > 2000 or type(start) is not int
                        or type(end) is not int or not 0 <= start < end <= len(line) or end - start > 64):
                    raise ValueError("Invalid subtitle word.")
                session, cue, neighbors = subtitle_context(server, self.app, request)
                context = "\n".join(c["text"].strip() for c in neighbors) if cue else line
                if action == "lookup":
                    result = lookup(worker, line, start, end)
                    middle = neighbors.index(cue) if cue else 0
                    return self._json(200, dict(result, anki=anki is not None,
                                                context=context, cue=cue["id"] if cue else None,
                                                session=session.token if session else None,
                                                before=neighbors[middle - 1]["text"] if middle else "",
                                                after=neighbors[middle + 1]["text"] if middle + 1 < len(neighbors) else ""))
                term, reading, selection = (request.get(key, "") for key in ("term", "reading", "selection"))
                if not all(isinstance(value, str) and len(value) <= 1000 for value in (term, reading, selection)):
                    raise ValueError("Invalid Anki selection.")
                if not cue:
                    raise ValueError("The subtitle changed. Hover over the word again.")
                if not anki:
                    raise ValueError("Set up the Anki export in wordcel-anki.json first.")
                exporter = Exporter(server, anki)
                sentence = " ".join(context.split())
                note = exporter.note(lookup(worker, line, start, end), term, reading, sentence, selection)
                with tempfile.TemporaryDirectory(prefix="shisuko-wordcel-") as directory:
                    media = prepare_media(server, self.app, session, cue, neighbors, directory, picture_slot)
                    result = exporter.add(note, media)
                if result.get("ok") and self.app.miner is not None:
                    log.info("Wordcel saved note %s from %s at %.2f", result["note"], session.video_id, cue["start"])
                self._json(200, result)
            except (ValueError, RuntimeError) as error:
                self._json(400, {"ok": False, "error": str(error)})
            except server.AnkiUnreachable:
                self._json(503, {"ok": False, "error": "AnkiConnect is unavailable. Open Anki and try again."})
            except (OSError, queue.Empty) as error:
                log.warning("Wordcel request failed: %s", error)
                self._json(503, {"ok": False, "error": "Wordcel lookup is temporarily unavailable."})

    server.Handler = LookupHandler


def play_audio(worker, request):
    if not isinstance(request, dict):
        raise ValueError("Invalid audio request.")
    kind = request.get("kind")
    if kind == "ema":
        text = request.get("text")
        if not isinstance(text, str) or not 0 < len(text) <= 2000:
            raise ValueError("Choose at most 2,000 characters.")
        payload = {"kind": kind, "text": text}
    elif kind in ("recording", "sources"):
        term, reading = request.get("term"), request.get("reading", "")
        source = request.get("source")
        if not all(isinstance(value, str) and len(value) <= 256 for value in (term, reading)):
            raise ValueError("Invalid pronunciation entry.")
        if source is not None and (not isinstance(source, str) or len(source) > 256):
            raise ValueError("Invalid recording source.")
        payload = {"kind": kind, "term": term, "reading": reading, "source": source}
    else:
        raise ValueError("Unknown audio request.")
    return worker.request({"action": "play", "audio": payload})
