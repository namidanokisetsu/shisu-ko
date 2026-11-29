"use strict";

(() => {
  const subtitle = ".shisuko-subtext";
  const panelClass = "shisuko-wordcel";
  const wordPattern = /[\p{L}\p{M}]+(?:['’ʼ][\p{L}\p{M}]+)*/gu;
  const icons = {
    anki: [["circle", { cx: 12, cy: 12, r: 10 }], ["path", { d: "M7 12h10M12 7v10" }]],
    saved: [["circle", { cx: 12, cy: 12, r: 10 }], ["path", { d: "m7 12 3 3 7-7" }]],
    copy: [["rect", { x: 8, y: 8, width: 12, height: 12, rx: 1.5 }], ["path", { d: "M16 8V4H4v12h4" }]],
    pin: [["path", { d: "m8 3 8 0-1 7 3 3v2H6v-2l3-3-1-7ZM12 15v7" }]],
    close: [["path", { d: "m6 6 12 12M18 6 6 18" }]],
  };
  let active, panel, hoverTimer, leaveTimer, frame, observer;

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function setIcon(button, name, label) {
    const namespace = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(namespace, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.6");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    for (const [tag, attributes] of icons[name]) {
      const shape = document.createElementNS(namespace, tag);
      for (const [key, value] of Object.entries(attributes)) shape.setAttribute(key, value);
      svg.append(shape);
    }
    button.replaceChildren(svg);
    button.title = label;
    button.setAttribute("aria-label", label);
  }

  function button(name, label, action) {
    const node = element("button");
    node.type = "button";
    setIcon(node, name, label);
    node.addEventListener("click", event => {
      if (!event.isTrusted) return;
      event.preventDefault();
      action(node);
    });
    return node;
  }

  function rangeFor(node, start, end) {
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    let offset = 0;
    let started = false;
    for (let text = walker.nextNode(); text; text = walker.nextNode()) {
      const next = offset + text.length;
      if (!started && start < next) {
        range.setStart(text, start - offset);
        started = true;
      }
      if (started && end <= next) {
        range.setEnd(text, end - offset);
        return range;
      }
      offset = next;
    }
    return null;
  }

  function wordAt(node, x, y) {
    const line = node.textContent;
    const caret = document.caretRangeFromPoint(x, y);
    if (!caret || !node.contains(caret.startContainer)) return null;
    const prefix = document.createRange();
    prefix.selectNodeContents(node);
    prefix.setEnd(caret.startContainer, caret.startOffset);
    const offset = prefix.toString().length;
    let nearest = null;
    for (const match of line.matchAll(wordPattern)) {
      const start = match.index;
      const end = start + match[0].length;
      if (offset < start || offset > end) continue;
      const rects = rangeFor(node, start, end)?.getClientRects() || [];
      if ([...rects].some(rect => x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom)) {
        nearest = { node, line, start, end, video: videoId(), x, y };
        break;
      }
    }
    return nearest?.video ? nearest : null;
  }

  function videoId() {
    const url = new URL(location.href);
    return url.searchParams.get("v") || url.pathname.match(/^\/(?:live|shorts)\/([^/]+)/)?.[1] || "";
  }

  function valid(target) {
    return target.node.isConnected && target.node.textContent === target.line
      && !target.node.closest(".shisuko-hidden") && videoId() === target.video;
  }

  function hide() {
    clearTimeout(hoverTimer);
    clearTimeout(leaveTimer);
    observer?.disconnect();
    CSS.highlights?.delete("shisuko-wordcel-word");
    panel?.remove();
    panel = active = null;
  }

  function laterHide() {
    if (active?.pinned || !active) return;
    clearTimeout(leaveTimer);
    leaveTimer = setTimeout(hide, 190);
  }

  function call(payload) {
    return chrome.runtime.sendMessage({ type: "wordcel", payload }).catch(() => null);
  }

  function lookupRequest(target) {
    return {
      line: target.line, video: target.video,
      start: [...target.line.slice(0, target.start)].length,
      end: [...target.line.slice(0, target.end)].length,
      time: document.querySelector("#movie_player video")?.currentTime,
    };
  }

  function hover(target) {
    hide();
    active = target;
    hoverTimer = setTimeout(async () => {
      if (active !== target || !valid(target)) return;
      target.request = lookupRequest(target);
      const result = await call({ action: "lookup", ...target.request });
      if (active !== target || !valid(target)) return;
      if (!result?.ok) {
        if (result?.error !== "Wordcel lookup is temporarily unavailable.") return;
        show(target, { message: result.error, entries: [], context: target.line });
        return;
      }
      show(target, result);
    }, 75);
  }

  function applyAppearance(node, appearance = {}) {
    for (const [key, css] of Object.entries({ background: "bg", text: "text", word: "word", muted: "muted" })) {
      if (/^#[0-9a-f]{6}$/i.test(appearance[key])) node.style.setProperty("--wc-" + css, appearance[key]);
    }
    if (typeof appearance.opacity === "number") {
      node.style.setProperty("--wc-opacity", Math.min(100, Math.max(0, appearance.opacity / 2.55)) + "%");
    }
    if (/^[\p{L}\p{N} ()._-]{1,80}$/u.test(appearance.family)) {
      node.style.setProperty("--wc-font", '"' + appearance.family + '"');
    }
    for (const [key, name, min, max] of [["headingSize", "heading", 16, 36], ["definitionSize", "definition", 12, 24]]) {
      if (typeof appearance[key] === "number") {
        node.style.setProperty("--wc-" + name + "-size", Math.min(max, Math.max(min, appearance[key])) + "px");
      }
    }
  }

  function position() {
    if (!panel || !active) return;
    const visible = valid(active);
    if ((!visible && !active.pinned) || !active.node.isConnected) return hide();
    const range = visible ? rangeFor(active.node, active.start, active.end) : null;
    const rects = range?.getClientRects();
    if (rects?.length) active.anchor = [...rects].find(rect => active.y >= rect.top && active.y <= rect.bottom) || rects[0];
    const word = active.anchor;
    if (!word) return hide();
    const parent = active.node.closest(visible ? ".shisuko-sub" : ".shisuko-root, .shisuko-outside");
    if (!parent) return hide();
    if (panel.parentNode !== parent) parent.append(panel);
    const bounds = parent.closest(".html5-video-player")?.getBoundingClientRect();
    const left = Math.max(0, bounds?.left ?? 0);
    const right = Math.min(innerWidth, bounds?.right ?? innerWidth);
    const top = Math.max(0, bounds?.top ?? 0);
    const bottom = Math.min(innerHeight, bounds?.bottom ?? innerHeight);
    const gap = 4;
    const above = Math.max(0, word.top - top - 8);
    const below = Math.max(0, bottom - word.bottom - 8);
    panel.style.inlineSize = Math.max(0, Math.min(360, right - left - 16)) + "px";
    const body = panel.querySelector(".shisuko-wordcel-body");
    const chromeHeight = panel.offsetHeight - body.offsetHeight;
    const desired = chromeHeight + body.scrollHeight + 2;
    const placeAbove = above >= desired || above >= below;
    const room = placeAbove ? above : below;
    body.style.maxHeight = Math.max(50, Math.min(320, room - chromeHeight)) + "px";
    const x = Math.max(left + 8, Math.min(word.left - 8, right - panel.offsetWidth - 8));
    const y = placeAbove ? word.top - panel.offsetHeight - gap : word.bottom + gap;
    panel.style.left = x + "px";
    panel.style.top = Math.max(top + 4, Math.min(y, bottom - panel.offsetHeight - 4)) + "px";
    if (range) CSS.highlights?.set("shisuko-wordcel-word", new Highlight(range));
    else CSS.highlights?.delete("shisuko-wordcel-word");
  }

  function schedulePosition() {
    if (!panel || frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      position();
    });
  }

  function setPinned(target, pinned) {
    target.pinned = pinned;
    clearTimeout(leaveTimer);
    target.pinButton?.setAttribute("aria-pressed", String(pinned));
    if (!pinned && !valid(target)) return hide();
    if (!pinned && panel && !panel.matches(":hover") && !target.node.matches(":hover")) laterHide();
  }

  function selectedDefinition() {
    const selection = window.getSelection();
    return selection?.anchorNode && selection.focusNode
      && panel?.querySelector(".shisuko-wordcel-body").contains(selection.anchorNode)
      && panel.querySelector(".shisuko-wordcel-body").contains(selection.focusNode)
      ? selection.toString().slice(0, 1000) : "";
  }

  function copyContext(target) {
    navigator.clipboard.writeText(target.result.context).then(
      () => { target.status.textContent = "Copied"; },
      () => { target.status.textContent = "Could not copy the sentence."; }
    );
  }

  async function mine(target, entry, node, status) {
    const selection = selectedDefinition();
    setPinned(target, true);
    node.disabled = true;
    status.textContent = "Adding to Anki…";
    const result = await call({
      ...target.request, action: "mine", session: target.result.session, cue: target.result.cue,
      term: entry.term, reading: entry.reading, selection,
    });
    node.disabled = false;
    if (!result?.ok) {
      status.textContent = result?.error || "Could not reach Wordcel.";
      return;
    }
    status.textContent = "Added to Anki";
    setIcon(node, "saved", "Show in Anki");
    node.dataset.note = result.note;
  }

  function show(target, result) {
    target.result = result;
    const node = element("section", panelClass);
    node.setAttribute("aria-label", "Wordcel lookup");
    applyAppearance(node, result.appearance);
    const context = element("div", "shisuko-wordcel-context");
    if (result.before) context.append(document.createTextNode(result.before + "\n"));
    context.append(
      document.createTextNode(target.line.slice(0, target.start)),
      element("strong", "", target.line.slice(target.start, target.end)),
      document.createTextNode(target.line.slice(target.end)),
    );
    if (result.after) context.append(document.createTextNode("\n" + result.after));
    const body = element("div", "shisuko-wordcel-body");
    const status = element("span", "shisuko-wordcel-status");
    status.setAttribute("role", "status");
    for (const entry of result.entries) {
      const item = element("div", "shisuko-wordcel-entry");
      const header = element("div", "shisuko-wordcel-header");
      header.append(element("strong", "shisuko-wordcel-heading", entry.term));
      if (result.anki && result.cue != null) {
        header.append(button("anki", "Add to Anki", async control => {
          if (!control.dataset.note) return mine(target, entry, control, status);
          const answer = await call({ action: "browse", note: Number(control.dataset.note) });
          if (!answer?.ok) status.textContent = answer?.error || "Could not open Anki.";
        }));
      }
      item.append(header);
      if (entry.reading && entry.reading !== entry.term) item.append(element("div", "shisuko-wordcel-source", entry.reading));
      entry.definitions.forEach(({ source, lines }, index) => {
        const details = element("details");
        details.open = index === 0;
        details.addEventListener("toggle", schedulePosition);
        const list = element("ul");
        for (const line of lines) list.append(element("li", "", line));
        details.append(element("summary", "shisuko-wordcel-source", source), list);
        item.append(details);
      });
      body.append(item);
    }
    if (!result.entries.length) body.append(element("div", "", result.message || "No entry found."));
    const actions = element("div", "shisuko-wordcel-actions");
    const copy = button("copy", "Copy sentence (Ctrl+C)", () => copyContext(target));
    target.pinButton = button("pin", "Pin lookup", () => setPinned(target, !target.pinned));
    target.pinButton.setAttribute("aria-pressed", String(Boolean(target.pinned)));
    actions.append(status, copy, target.pinButton, button("close", "Close lookup", hide));
    node.append(context, body, actions);
    for (const event of ["mousedown", "mouseup", "click", "dblclick", "wheel", "keydown"]) {
      node.addEventListener(event, e => e.stopPropagation());
    }
    node.addEventListener("focusout", () => {
      if (!node.matches(":hover") && !target.node.matches(":hover")) laterHide();
    });
    target.node.closest(".shisuko-sub").append(node);
    observer = new MutationObserver(schedulePosition);
    observer.observe(target.node, { subtree: true, childList: true, characterData: true });
    observer.observe(target.node.closest(".shisuko-sub"), { attributes: true, attributeFilter: ["class"] });
    target.status = status;
    panel = node;
    position();
  }

  document.addEventListener("pointermove", event => {
    if (!event.isTrusted || event.pointerType === "touch") return;
    if (panel?.contains(event.target)) return clearTimeout(leaveTimer);
    if (active?.pinned || panel?.contains(document.activeElement)) return;
    const node = event.target.closest?.(subtitle);
    const hit = node && wordAt(node, event.clientX, event.clientY);
    if (!hit) return laterHide();
    clearTimeout(leaveTimer);
    if (active?.node === hit.node && active.line === hit.line && active.start === hit.start && active.video === hit.video) return;
    hover(hit);
  }, true);

  document.addEventListener("pointerout", event => {
    if (event.isTrusted && !event.relatedTarget) laterHide();
  });

  document.addEventListener("click", event => {
    if (!event.isTrusted || event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey
        || !window.getSelection()?.isCollapsed || panel?.contains(event.target)) return;
    const node = event.target.closest?.(subtitle);
    const hit = node && wordAt(node, event.clientX, event.clientY);
    if (!hit) {
      if (active?.pinned) hide();
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (active?.node === node && active.start === hit.start && active.line === hit.line) setPinned(active, !active.pinned);
    else {
      hover(hit);
      setPinned(hit, true);
    }
  }, true);

  document.addEventListener("keydown", event => {
    if (!event.isTrusted || !active) return;
    if (event.key === "Escape") {
      event.stopPropagation();
      hide();
    }
    if (event.code !== "KeyC" || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey
        || !panel || !active.result.context || !window.getSelection()?.isCollapsed
        || event.target.closest?.("input, textarea, [contenteditable]")) return;
    event.preventDefault();
    event.stopPropagation();
    copyContext(active);
  }, true);
  window.addEventListener("resize", schedulePosition);
  document.addEventListener("scroll", schedulePosition, { capture: true, passive: true });
  document.addEventListener("fullscreenchange", hide);
  document.addEventListener("yt-navigate-start", hide);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) hide();
  });
})();
