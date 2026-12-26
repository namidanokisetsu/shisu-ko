"""Start the Turkish Shisu-ko server with subtitle text for Wordcel mines."""

from difflib import SequenceMatcher
from glob import escape as escape_glob
import os
from pathlib import Path
import sys


class WordcelFields(dict):
    """Fields from a note tagged by the Turkish Wordcel profile."""


class BrowserFields(dict):
    """Media and context already prepared for the exact browser cue."""


def nearby_cues(cues, cue):
    ordered = sorted(cues, key=lambda item: item["start"])
    index = ordered.index(cue) if cue in ordered else -1
    if index == -1:
        return [cue]
    context = [cue]
    if index and cue["start"] - ordered[index - 1]["end"] <= 1.5:
        context.insert(0, ordered[index - 1])
    if index + 1 < len(ordered) and ordered[index + 1]["start"] - cue["end"] <= 1.5:
        context.append(ordered[index + 1])
    return context


def install_miner(server):
    class SubtitleMiner(server.Miner):
        def note_info(self, note_id):
            info = super().note_info(note_id)
            tags = info.get("tags") or () if info else ()
            if "shisuko-wordcel" in tags:
                return dict(info, fields=BrowserFields(info["fields"]))
            if all(tag in tags for tag in ("wordcel", "turkish_mined")):
                return dict(info, fields=WordcelFields(info["fields"]))
            return info

        def attach(self, session, settings, cue, note_id, fields, auto, nonce=None):
            if auto and isinstance(fields, BrowserFields):
                return None
            return super().attach(session, settings, cue, note_id, fields, auto, nonce)

        def subtitle_match(self, fields, settings, cue):
            key = server.field_key(fields, settings["sentence"] or "Sentence")
            current = server.field_value(fields, key)
            subtitle = str(cue.get("text") or "")
            if not current or not subtitle:
                return key, False
            original = server.match_normalize(current).casefold()
            spoken = server.match_normalize(subtitle).casefold()
            return key, SequenceMatcher(None, original, spoken, autojunk=False).ratio() >= 0.8

        def sentence_update(self, fields, settings, cue):
            if not isinstance(fields, WordcelFields):
                return super().sentence_update(fields, settings, cue)
            key, matches = self.subtitle_match(fields, settings, cue)
            current = server.field_value(fields, key)
            if not current or not cue.get("text"):
                return super().sentence_update(fields, settings, cue)
            if not matches:
                return key, None
            rendered = server.escape_html(cue["text"].strip())
            return key, rendered if rendered != current else None

        def mining_context(self, session, settings, cue, fields, key, sentence):
            if not isinstance(fields, WordcelFields):
                return super().mining_context(session, settings, cue, fields, key, sentence)
            if not self.subtitle_match(fields, settings, cue)[1]:
                return None
            with session.lock:
                context = nearby_cues(session.cues, cue)
            span = dict(start=min(item["start"] for item in context), end=max(item["end"] for item in context))
            start, end = server.clip_span(span, settings["pad_ms"])
            if len(context) < 2 or end - start > server.MAX_CLIP_SECONDS:
                return None
            sentence = server.escape_html(" ".join(item["text"].strip() for item in context))
            return span, sentence, f"-context-{round(start * 1000)}-{round(end * 1000)}"

    server.Miner = SubtitleMiner


def install_frames(server, library):
    class VideoFrameGrabber(server.FrameGrabber):
        def resolve_stream(self, video_id, hls=False):
            if library is not None and not hls:
                filename = escape_glob(f"[{video_id}]")
                recordings = [path for path in library.rglob(f"*{filename}.*")
                              if path.suffix.lower() in {".mkv", ".mp4", ".webm", ".mov", ".m4v"}
                              and path.is_file()]
                if len(recordings) == 1:
                    return str(recordings[0])
            return super().resolve_stream(video_id, hls=hls)

    server.FrameGrabber = VideoFrameGrabber


def main():
    home = Path(os.environ.get("SHISUKO_HOME") or Path.home() / ".shisu-ko")
    server_dir = Path(__file__).resolve().parents[1] / "server" if sys.platform == "darwin" else home / "app" / "server"
    sys.path.insert(0, str(server_dir))
    import server
    from wordcel_bridge import ORIGIN, install

    if server.VERSION in ("0.30.0", "0.30.1", "0.30.2", "0.31.0"):
        install_miner(server)
        library_file = home / "video-library.txt"
        library = library_file.read_text(encoding="utf-8-sig").strip() if library_file.is_file() else ""
        install_frames(server, Path(library).expanduser() if library else None)
    else:
        print(f"Shisu-ko {server.VERSION}: using stock mining. Subtitle replacement was tested through 0.31.0.",
              file=sys.stderr)
    if "--check" not in sys.argv:
        install(server, os.environ.get("SHISUKO_WORDCEL_LOOKUP", "wordcel-lookup"),
                Path(os.environ.get("SHISUKO_WORDCEL_DICTIONARIES", str(home / "dictionaries"))),
                Path(os.environ.get("SHISUKO_WORDCEL_RESOURCES", str(home / "resources"))),
                os.environ.get("SHISUKO_WORDCEL_PROFILE", "tr"), home / "wordcel-anki.json",
                extension_origin=os.environ.get("SHISUKO_WORDCEL_ORIGIN", ORIGIN))
    server.entry_point()


if __name__ == "__main__":
    main()
