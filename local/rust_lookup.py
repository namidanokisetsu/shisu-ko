"""Adapt Wordcel's local Rust lookup and render output for the Chrome companion."""
from html.parser import HTMLParser


class PopupDocument(HTMLParser):
    VOID = {"br", "hr", "img", "wbr"}

    def __init__(self, html):
        super().__init__()
        self.content = []
        self.stack = [("", self.content)]
        self.feed(html)
        self.close()

    def handle_starttag(self, tag, attrs):
        children = []
        self.stack[-1][1].append([tag, dict(attrs), children])
        if tag not in self.VOID:
            self.stack.append((tag, children))

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        if tag not in self.VOID:
            self.handle_endtag(tag)

    def handle_endtag(self, tag):
        if self.stack[-1][0] == tag:
            self.stack.pop()

    def handle_data(self, text):
        self.stack[-1][1].append(text)


def lookup(worker, line, start, end):
    result = worker.request({
        "kind": "search", "text": line[start:end], "foreign": "tr", "partner": "en",
        "source": "tr", "exact_only": False, "romaji": False, "max_length": 64,
        "morphology": True, "context": [line, start, end], "render": True,
    })
    if not isinstance(result.get("html"), str):
        raise OSError("This wordcel-lookup build does not support rendered search.")
    content = PopupDocument(result["html"]).content
    if result["entries"]:
        content = [
            node for node in content
            if isinstance(node, str) or "suggestions" not in node[1].get("class", "").split()
        ]
    return {
        "ok": True, "entries": result["entries"], "message": result["message"],
        "content": content,
    }
