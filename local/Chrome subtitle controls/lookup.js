"use strict";

(() => {
  const subtitle = ".shisuko-subtext";
  const panelClass = "shisuko-wordcel";
  const wordPattern = /[\p{L}\p{M}]+(?:['’ʼ][\p{L}\p{M}]+)*/gu;
  const documentTags = new Set("b br div em h2 hr i li ol p small span strong sub sup table tbody td th thead tr u ul".split(" "));
  const icons = {
    anki: [["circle", { cx: 12, cy: 12, r: 10 }], ["path", { d: "M7 12h10M12 7v10" }]],
    audio: [["path", { d: "M2 9h4l6-4v14l-6-4H2ZM16 8c3 2 3 6 0 8M19 3c5 4.5 5 13.5 0 18" }]],
    saved: [["circle", { cx: 12, cy: 12, r: 10 }], ["path", { d: "m7 12 3 3 7-7" }]],
    copy: [["rect", { x: 8, y: 8, width: 12, height: 12, rx: 1.5 }], ["path", { d: "M16 8V4H4v12h4" }]],
    pin: [["path", { d: "m8 3 8 0-1 7 3 3v2H6v-2l3-3-1-7ZM12 15v7" }]],
    close: [["path", { d: "m6 6 12 12M18 6 6 18" }]],
  };
  let active, panel, hoverTimer, frame, observer, pointer, buttons = 0;

  for (const [style, file] of [["normal", "wordcel-noto-sans.woff2"], ["italic", "wordcel-noto-sans-italic.woff2"]]) {
    const resource = chrome.runtime.getURL(file);
    document.fonts.add(new FontFace("Wordcel Noto Sans", `url("${resource}") format("woff2")`,
                                     { style, weight: "100 900", display: "swap" }));
  }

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
      const anchor = [...rects].find(rect => contains(rect, { x, y }));
      if (anchor) {
        nearest = { node, line, start, end, video: videoId(), x, y, anchor };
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
    observer?.disconnect();
    CSS.highlights?.delete("shisuko-wordcel-word");
    panel?.remove();
    panel = active = null;
  }

  function contains(rect, point, margin = 0) {
    return point && point.x >= rect.left - margin && point.x <= rect.right + margin
      && point.y >= rect.top - margin && point.y <= rect.bottom + margin;
  }

  function onEntryPath(rect, target, point) {
    const edge = target.y < rect.top ? rect.top : rect.bottom;
    if (target.y >= rect.top && target.y <= rect.bottom) return false;
    const progress = (point.y - target.y) / (edge - target.y);
    return progress >= 0 && progress <= 1
      && point.x >= target.x + progress * (rect.left - target.x)
      && point.x <= target.x + progress * (rect.right - target.x);
  }

  function checkCursorExit() {
    if (!active || buttons || (active.pinned && active.result?.cursorExit?.enabled === false)) return;
    const margin = active.result?.cursorExit?.margin ?? 60;
    if (panel) {
      const rect = panel.getBoundingClientRect();
      if (contains(rect, pointer)) {
        active.enteredPanel = true;
        return;
      }
      if (contains(rect, pointer, margin) || (pointer && !active.enteredPanel
          && (contains(active.anchor, pointer) || onEntryPath(rect, active, pointer)))) return;
    } else if (contains(active.anchor, pointer, margin)) {
      return;
    }
    hide();
  }

  function trackCursor(event) {
    buttons = event.buttons;
    pointer = event.clientX >= 0 && event.clientX < innerWidth && event.clientY >= 0 && event.clientY < innerHeight
      ? { x: event.clientX, y: event.clientY } : null;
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
      const result = await call({ action: "lookup", view: "peek", ...target.request });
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
      const family = appearance.family === "Noto Sans" ? "Wordcel Noto Sans" : appearance.family;
      node.style.setProperty("--wc-font", '"' + family + '"');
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
    if (!active.node.isConnected) return hide();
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
    panel.style.maxInlineSize = Math.max(0, Math.min(480, right - left - 16)) + "px";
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
    target.pinButton?.setAttribute("aria-pressed", String(pinned));
    if (!panel) return;
    if (!pinned && !valid(target)) return hide();
    panel.toggleAttribute("data-pinned", pinned);
    showBody(target);
    if (!pinned) {
      target.body.scrollTop = 0;
    }
    position();
    if (!pinned) checkCursorExit();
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
    const key = node.dataset.entry;
    target.notes.set(key, null);
    setPinned(target, true);
    node.disabled = true;
    status.textContent = "Adding to Anki…";
    const result = await call({
      ...target.request, action: "mine", session: target.result.session, cue: target.result.cue,
      term: entry.term, reading: entry.reading, selection,
    });
    const controls = [...target.expanded.querySelectorAll("[data-entry]")].filter(control => control.dataset.entry === key);
    for (const control of controls) control.disabled = false;
    if (!result?.ok) {
      target.notes.delete(key);
      status.textContent = result?.error || "Could not reach Wordcel.";
      return;
    }
    status.textContent = result.sentence_audio === false ? "Added to Anki. Sentence audio unavailable." : "Added to Anki";
    target.notes.set(key, result.note);
    for (const control of controls) {
      setIcon(control, "saved", "Show in Anki");
      control.dataset.note = result.note;
    }
  }

  function renderNode(fragment, target) {
    if (typeof fragment === "string") return document.createTextNode(fragment);
    const [tag, props, children] = fragment;
    if (!documentTags.has(tag)) return document.createDocumentFragment();
    const disclosure = props.action && /^(?:details|inflections):[\d:]+$/.test(props.action);
    const node = element(disclosure ? "button" : tag, props.class ? "shisuko-wordcel-" + props.class : "");
    for (const [name, value] of Object.entries(props.style || {})) node.style.setProperty(name, value);
    if (props.title) node.title = props.title;
    if (disclosure) {
      node.type = "button";
      node.classList.add("shisuko-wordcel-disclosure");
      node.dataset.action = props.action;
      node.setAttribute("aria-expanded", String(props.open));
      node.addEventListener("click", event => {
        if (!event.isTrusted || !target.pinned) return;
        if (target.details.has(props.action)) target.details.delete(props.action);
        else target.details.add(props.action);
        loadPinned(target, props.action);
      });
    }
    for (const child of children) node.append(renderNode(child, target));
    return node;
  }

  function renderBody(target, result, expanded) {
    const root = document.createDocumentFragment();
    let section = root;
    let entryIndex = 0;
    for (const fragment of result.content || []) {
      const isNode = Array.isArray(fragment);
      const heading = isNode && fragment[0] === "h2";
      const source = isNode && fragment[0] === "p" && fragment[2].find(
        child => Array.isArray(child) && child[1].action?.startsWith("collapse:")
      );
      const node = renderNode(fragment, target);
      if (heading) {
        section = root;
        node.classList.add("shisuko-wordcel-heading");
        const header = element("div", "shisuko-wordcel-header");
        header.append(node);
        if (entryIndex) root.append(element("hr", "shisuko-wordcel-headword-separator"));
        const entry = result.entries[entryIndex++];
        if (expanded && entry) {
          header.append(button("audio", "Play pronunciation", async control => {
            control.disabled = true;
            const answer = await call({ ...target.request, action: "audio", term: entry.term, reading: entry.reading });
            control.disabled = false;
            if (!answer?.ok) target.status.textContent = answer?.error || "Could not play the pronunciation.";
          }));
        }
        if (expanded && entry && result.anki && target.result.cue != null) {
          const key = JSON.stringify([entry.term, entry.reading]);
          const known = target.notes.get(key);
          const add = button(known ? "saved" : "anki", known ? "Show in Anki" : "Add to Anki", async control => {
            if (!control.dataset.note) return mine(target, entry, control, target.status);
            const answer = await call({ action: "browse", note: Number(control.dataset.note) });
            if (!answer?.ok) target.status.textContent = answer?.error || "Could not open Anki.";
          });
          add.dataset.entry = key;
          add.disabled = known === null;
          if (known) add.dataset.note = known;
          header.append(add);
        }
        root.append(header);
      } else if (source) {
        const details = element("details", "shisuko-wordcel-dictionary");
        const key = source[1].action;
        details.open = !target.closed.has(key);
        details.append(element("summary", "shisuko-wordcel-source", node.textContent.trim()));
        details.addEventListener("toggle", () => {
          if (details.open) target.closed.delete(key);
          else target.closed.add(key);
          schedulePosition();
        });
        root.append(details);
        section = details;
      } else {
        section.append(node);
      }
    }
    if (!root.hasChildNodes()) root.append(element("div", "", result.message || "No entry found."));
    return root;
  }

  async function loadPinned(target, focusAction) {
    const detailKeys = [...target.details].sort();
    const key = detailKeys.join(",");
    if (target.loadedDetails === key || target.loadingDetails === key) return;
    const request = {};
    target.pinnedRequest = request;
    target.loadingDetails = key;
    const result = await call({ ...target.request, action: "lookup", view: "pinned", details: detailKeys });
    if (active !== target || target.pinnedRequest !== request) return;
    target.loadingDetails = undefined;
    if (!result?.ok || !result.content) {
      target.status.textContent = result?.error || "Could not load the dictionary entries.";
      return;
    }
    target.loadedDetails = key;
    const scroll = target.body.scrollTop;
    target.expanded.replaceChildren(renderBody(target, result, true));
    showBody(target);
    if (target.pinned) {
      position();
      target.body.scrollTop = scroll;
      if (focusAction) {
        target.expanded.querySelector(`[data-action="${CSS.escape(focusAction)}"]`)?.focus({ preventScroll: true });
      }
    }
  }

  function showBody(target) {
    const expanded = target.pinned && target.loadedDetails !== undefined;
    target.preview.hidden = Boolean(expanded);
    target.expanded.hidden = !expanded;
    if (target.pinned) loadPinned(target);
  }

  function show(target, result) {
    target.result = result;
    target.notes = new Map();
    target.details = new Set();
    target.closed = new Set();
    const node = element("section", panelClass);
    node.setAttribute("aria-label", "Wordcel lookup");
    node.toggleAttribute("data-pinned", Boolean(target.pinned));
    applyAppearance(node, result.appearance);
    const context = element("div", "shisuko-wordcel-context");
    if (result.before) context.append(document.createTextNode(result.before.trim() + " "));
    context.append(
      document.createTextNode(target.line.slice(0, target.start)),
      element("strong", "", target.line.slice(target.start, target.end)),
      document.createTextNode(target.line.slice(target.end)),
    );
    if (result.after) context.append(document.createTextNode(" " + result.after.trim()));
    const body = element("div", "shisuko-wordcel-body");
    const status = element("span", "shisuko-wordcel-status");
    status.setAttribute("role", "status");
    target.body = body;
    target.status = status;
    target.preview = element("div");
    target.preview.append(renderBody(target, result, false));
    target.expanded = element("div");
    body.append(target.preview, target.expanded);
    const actions = element("div", "shisuko-wordcel-actions");
    const copy = button("copy", "Copy sentence (Ctrl+C)", () => copyContext(target));
    target.pinButton = button("pin", "Pin lookup", () => setPinned(target, !target.pinned));
    target.pinButton.setAttribute("aria-pressed", String(Boolean(target.pinned)));
    actions.append(status, copy, target.pinButton, button("close", "Close lookup", hide));
    node.append(context, body, actions);
    for (const event of ["mousedown", "mouseup", "click", "dblclick", "wheel", "keydown"]) {
      node.addEventListener(event, e => e.stopPropagation());
    }
    node.addEventListener("click", event => {
      if (!event.isTrusted || target.pinned || event.target.closest("button")
          || !window.getSelection()?.isCollapsed) return;
      event.preventDefault();
      setPinned(target, true);
    });
    target.node.closest(".shisuko-sub").append(node);
    observer = new MutationObserver(schedulePosition);
    observer.observe(target.node, { subtree: true, childList: true, characterData: true });
    observer.observe(target.node.closest(".shisuko-sub"), { attributes: true, attributeFilter: ["class"] });
    panel = node;
    showBody(target);
    position();
    checkCursorExit();
  }

  document.addEventListener("pointermove", event => {
    if (!event.isTrusted || event.pointerType === "touch") return;
    trackCursor(event);
    if (buttons || active?.pinned || panel?.contains(event.target)) return checkCursorExit();
    const node = event.target.closest?.(subtitle);
    const hit = node && wordAt(node, event.clientX, event.clientY);
    if (!hit) return checkCursorExit();
    if (active?.node === hit.node && active.line === hit.line && active.start === hit.start && active.video === hit.video) return;
    hover(hit);
  }, true);

  for (const type of ["pointerdown", "pointerup"]) {
    document.addEventListener(type, event => {
      if (!event.isTrusted || event.pointerType === "touch") return;
      trackCursor(event);
      if (type === "pointerup") checkCursorExit();
    }, true);
  }

  document.addEventListener("pointerout", event => {
    if (event.isTrusted && event.pointerType !== "touch" && !event.relatedTarget) {
      pointer = null;
      buttons = event.buttons;
      checkCursorExit();
    }
  });

  window.addEventListener("blur", () => {
    pointer = null;
    buttons = 0;
    checkCursorExit();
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
        || !panel || !active.pinned || !active.result.context || !window.getSelection()?.isCollapsed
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
