"""Mine a Rust Wordcel entry into the user's configured Anki note type."""
import base64
from hashlib import sha256
from html import escape
import json
from pathlib import Path


def configuration(path):
    try:
        settings = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return None
    if not isinstance(settings, dict):
        raise ValueError("Invalid Wordcel Anki configuration.")
    fields = settings.get("fields")
    if not (settings.get("deck") and settings.get("model") and isinstance(fields, dict)
            and "word" in fields.values()):
        raise ValueError("Configure the Anki deck, note type and Word field in wordcel-anki.json.")
    return settings


def descendants(nodes, class_name):
    for node in nodes:
        if isinstance(node, str):
            continue
        _, attributes, children = node
        if class_name in attributes.get("class", "").split():
            yield node
        yield from descendants(children, class_name)


def text(nodes):
    return "".join(node if isinstance(node, str) else text(node[2]) for node in nodes)


def glossary_html(nodes):
    for node in nodes:
        if isinstance(node, str):
            yield escape(node)
            continue
        tag, attrs, children = node
        if tag in {"br", "hr"}:
            yield f"<{tag}>"
            continue
        if tag not in {"b", "div", "em", "i", "li", "ol", "p", "span", "strong", "sub", "sup", "ul"}:
            tag = "span"
        classes = attrs.get("class", "").split()
        if "example-card" in classes:
            yield f'<{tag} style="margin:.3em 0;padding-left:.4em;border-left:2px solid">'
        elif "example-translation" in classes:
            yield f'<{tag} style="opacity:.75">'
        else:
            yield f"<{tag}>"
        yield from glossary_html(children)
        yield f"</{tag}>"


class Exporter:
    def __init__(self, server, settings):
        self.settings = settings
        self.connect = server.anki_connect

    def call(self, action, **params):
        return self.connect("http://127.0.0.1:8765", action, params)

    def note(self, result, term, reading, sentence, selection):
        for entry, group in zip(result["entries"], descendants(result["content"], "word-group")):
            if (entry["term"], entry["reading"]) == (term, reading):
                break
        else:
            raise ValueError("Look up this word again before adding it.")
        dictionaries = list(descendants(group[2], "dictionary"))
        definitions = []
        glosses = []
        for dictionary in dictionaries:
            headings = list(descendants(dictionary[2], "entry-senses"))
            definitions.extend(headings)
            for _, attrs, children in descendants(headings, "gloss"):
                if attrs.get("lang") == "en":
                    glosses.append(text(children).strip())
        values = {
            "word": escape(term), "reading": escape(reading), "sentence": escape(sentence),
            "glossary": "".join(glossary_html(definitions)),
            "english": escape("; ".join(dict.fromkeys(glosses))),
            "selection": escape(selection),
            "source": escape(", ".join(dict.fromkeys(node[1]["data-dictionary"] for node in dictionaries))),
        }
        return {
            "deckName": self.settings["deck"], "modelName": self.settings["model"],
            "fields": {name: values.get(source, "") for name, source in self.settings["fields"].items()},
            "tags": self.settings.get("tags", ["wordcel", "turkish_mined", "shisuko-wordcel"]),
            "options": {"allowDuplicate": False, "duplicateScope": "deck"},
        }

    def add(self, note, media):
        if self.call("canAddNotes", notes=[note]) != [True]:
            raise ValueError("Anki rejected the card. Check for a duplicate and verify the deck and note type.")
        attached = set()
        for field, role in self.settings["fields"].items():
            if role not in media:
                continue
            path = Path(media[role]["path"])
            data = path.read_bytes()
            name = self.call("storeMediaFile", filename=f"shisuko-{sha256(data).hexdigest()}{path.suffix}",
                             data=base64.b64encode(data).decode("ascii"))
            if not isinstance(name, str) or not name:
                raise ValueError("Anki did not confirm the media upload.")
            note["fields"][field] = (f'<img src="{escape(name, quote=True)}">' if role == "picture"
                                     else f"[sound:{name}]")
            attached.add(role)
        note_id = self.call("addNote", note=note)
        if type(note_id) is not int or note_id <= 0:
            raise ValueError("Anki did not confirm the save. Check Anki before retrying.")
        return {"ok": True, "note": note_id, "sentence_audio": "sentence_audio" in attached}
