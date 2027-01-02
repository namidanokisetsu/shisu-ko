"use strict";

(() => {
  const subtitle = ".shisuko-subtext";
  const panelClass = "shisuko-wordcel";
  const wordPattern = /[\p{L}\p{M}]+(?:['’ʼ][\p{L}\p{M}]+)*/gu;
  const documentTags = new Set("b br dd details div dl dt em h2 header hr i li ol p ruby rt s section small span strong sub summary sup table tbody td th thead tr u ul".split(" "));
  const icons = {
    anki: [["circle", { cx: 12, cy: 12, r: 10 }], ["path", { d: "M7 12h10M12 7v10" }]],
    saved: [["circle", { cx: 12, cy: 12, r: 10 }], ["path", { d: "m7 12 3 3 7-7" }]],
    copy: [["rect", { x: 8, y: 8, width: 12, height: 12, rx: 1.5 }], ["path", { d: "M16 8V4H4v12h4" }]],
    close: [["path", { d: "m6 6 12 12M18 6 6 18" }]],
  };
  let active, panel, hoverTimer, frame, observer, pointer, buttons = 0;
  let replayShortcut = "KeyR";
  const audioHost = element("div", "shisuko-wordcel-audio-host");
  const readMenu = element("div", "shisuko-wordcel-read-menu");
  const read = element("button");
  const readCopy = element("button", "", "Copy");
  const readLookup = element("button");
  const choices = element("div");
  for (const control of [read, readCopy, readLookup]) control.type = "button";
  readMenu.hidden = true;
  readMenu.append(read, readLookup, readCopy, choices);
  readMenu.addEventListener("click", event => {
    if (!event.isTrusted) event.stopImmediatePropagation();
  }, true);
  const audioElements = new Map([
    ["pages", audioHost], ["read-menu", readMenu], ["read-play", read],
    ["read-copy", readCopy], ["read-lookup", readLookup], ["read-recordings", choices],
  ]);
  const audio = localAudio(id => audioElements.get(id), sendAudio, () => active?.audioPage, {
    set textContent(value) {
      if (active?.status) active.status.textContent = value;
    },
  }, null, { embedded: true });

  async function sendAudio(action, payload) {
    if (action === "copy") {
      await navigator.clipboard.writeText(payload.text);
      return;
    }
    if (action !== "play") return;
    const target = active;
    const data = await call({ action: "audio", audio: payload.audio });
    if (target !== active) return;
    audio.receive({
      type: payload.audio.kind === "sources" ? "audioChoices" : "clip",
      request: payload.request,
      data: data || { error: "Wordcel audio is unavailable." },
    });
  }

  async function configureAudio(target) {
    const settings = await call({ action: "audio_settings" });
    if (target !== active || !settings?.audio) return;
    audio.configure(settings.audio);
    replayShortcut = settings.replay ?? "KeyR";
  }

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
    audio.stop();
    audio.closeMenu();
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
    if (!active || buttons || active.pinned) return;
    const margin = 60;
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
    const top = active.pinned ? 0 : Math.max(0, bounds?.top ?? 0);
    const bottom = active.pinned ? innerHeight : Math.min(innerHeight, bounds?.bottom ?? innerHeight);
    const gap = 4;
    const above = Math.max(0, word.top - top - 8);
    const below = Math.max(0, bottom - word.bottom - 8);
    panel.style.maxInlineSize = Math.max(0, Math.min(480, right - left - 16)) + "px";
    const body = panel.querySelector(".shisuko-wordcel-body");
    const chromeHeight = panel.offsetHeight - body.offsetHeight;
    const desired = chromeHeight + body.scrollHeight + 2;
    const placeAbove = above >= desired || above >= below;
    const room = active.pinned ? bottom - top - 8 : placeAbove ? above : below;
    body.style.maxHeight = Math.max(0, room - chromeHeight) + "px";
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
    if (!panel) return;
    if (!pinned && !valid(target)) return hide();
    panel.toggleAttribute("data-pinned", pinned);
    target.audioPage.preview = !pinned;
    audio.display();
    if (pinned) {
      if (!target.audioConfigured) {
        target.audioConfigured = true;
        configureAudio(target);
      }
      audioHost.focus({ preventScroll: true });
    }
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
    status.textContent = result.sentence_audio === false ? "Added to Anki. Sentence audio unavailable." : "Added to Anki";
    setIcon(node, "saved", "Show in Anki");
    node.dataset.note = result.note;
  }

  function markPreviewMeanings(block) {
      let index = 0;
      for (const item of block.querySelectorAll("li,.sense")) {
          if (item.closest(".related,.example,.grammar,details:not(.dictionary > details)")) continue;
          if (item.parentElement.closest("li,.sense") || item.matches(":has(> details:only-child, > .meaning > details:only-child)")) continue;
          const group = item.closest(".entry-senses");
          const order = String(++index);
          if (group && !group.dataset.previewGroup) group.dataset.previewGroup = order;
          item.dataset.previewMeaning = order;
      }
  }
  function enhancedEntries(block) {
      block.classList.add("turkdict");
      block.classList.toggle("numbered", Boolean(block.querySelector(".sense-number")));
      for (const gloss of block.querySelectorAll(".gloss")) {
          for (const node of gloss.childNodes) {
              if (node.nodeType === Node.TEXT_NODE && node.data.includes(" · "))
                  node.data = node.data.replaceAll(" · ", ", ");
          }
      }
      for (const row of block.querySelectorAll(".entry-senses")) {
          const sense = row.querySelector(":scope > .sense");
          if (!sense) continue;
          if (sense.querySelector(".overview")) sense.classList.remove("sense");
          if (sense.querySelector(".inline-pos")) row.querySelector(":scope > .part-of-speech")?.remove();
          if (sense.querySelector(".usage")) sense.querySelector(":scope > .grammar-label")?.remove();
          if (sense.querySelector(":scope > .sense.continued")) {
              const previous = row.previousElementSibling;
              if (previous?.matches(".entry-senses")) {
                  previous.querySelector(":scope > .sense > .sense:has(> .sense-number)")?.append(row);
              }
          }
      }
  }

  function turkdictPreview(block) {
      const senses = block.querySelectorAll(".entry-senses [data-preview-meaning]");
      const meanings = document.createElement("ol");
      meanings.className = "turkdict-preview-glosses";
      meanings.lang = "en";
      for (const sense of senses) {
          const entry = document.createElement("li");
          entry.dataset.previewMeaning = sense.dataset.previewMeaning;
          for (const heading of sense.querySelectorAll(".reading-heading:not(.continued .reading-heading)")) {
              const glosses = [...heading.querySelectorAll(".gloss:lang(en)")]
                  .filter(gloss => gloss.textContent.trim());
              if (!glosses.length) continue;
              const line = heading.cloneNode(false);
              for (const gloss of glosses) {
                  if (line.hasChildNodes() && !gloss.textContent.trimStart().startsWith(",")) line.append(", ");
                  line.append(gloss.cloneNode(true));
              }
              if (entry.hasChildNodes()) entry.append(", ");
              entry.append(line);
          }
          if (!entry.hasChildNodes()) continue;
          meanings.append(entry);
      }
      if (!meanings.childElementCount) return;
      block.querySelector(".entry-senses").before(meanings);
  }

  function groupExamples(block) {
      if (block.dataset.dictionary?.startsWith("wty-tr-")) {
          for (const section of block.querySelectorAll(".entry-senses details.examples-section")) {
              if (!section.firstElementChild?.matches("summary")) continue;
              const pairs = [...section.children].slice(1).map(item => {
                  if (item.matches(".example-pair")) return item;
                  const pair = item.firstElementChild;
                  return item.childNodes.length === 1 && pair?.matches(".example-pair") ? pair : null;
              });
              if (!pairs.length || pairs.some(pair => !pair)) continue;
              for (const pair of pairs) {
                  pair.classList.add("example", "example-card");
                  pair.querySelector(":scope > .example-original")?.style.removeProperty("font-style");
              }
              section.replaceWith(...pairs);
          }
      }
      for (const examples of block.querySelectorAll(".entry-senses details.example")) {
          examples.classList.add("examples-section");
      }
      for (const section of block.querySelectorAll("details.examples-section")) {
          section.open = true;
          for (const item of section.children)
              if (!item.matches("summary")) item.classList.add("example-item");
      }
      for (const item of block.querySelectorAll(".example-card,.example-pair"))
          if (!item.closest(".example-item")) item.classList.add("example-item");
  }

  function inlineRelatedWords(block) {
      for (const list of block.querySelectorAll(".related > ul")) {
          const items = [...list.children];
          if (!items.length || items.some(item =>
              !item.matches("li") || item.querySelector("ul,ol,div,p,details,table,br"))) continue;
          const heading = list.previousElementSibling;
          const line = document.createElement("span");
          line.className = "inline-related";
          if (heading?.matches(".source")) {
              const label = document.createElement("span");
              label.className = heading.className;
              label.append(...heading.childNodes);
              if (!label.textContent.trimEnd().endsWith(":")) label.append(":");
              line.append(label, " ");
              heading.remove();
          }
          items.forEach((item,index) => {
              if (index) line.append(", ");
              line.append(...item.childNodes);
          });
          list.replaceWith(line);
      }
  }

  function renderNode(fragment) {
    if (typeof fragment === "string") return document.createTextNode(fragment);
    const [tag, attrs, children] = fragment;
    if (tag === "img") return document.createTextNode(attrs.alt || "");
    const node = element(documentTags.has(tag) ? tag : "span", attrs.class);
    if (["rtl", "ltr", "auto"].includes(attrs.dir)) node.dir = attrs.dir;
    if (/^[a-z0-9-]{1,35}$/i.test(attrs.lang || "")) node.lang = attrs.lang;
    if (attrs.title) node.title = attrs.title;
    if (node.classList.contains("freq-dots")) {
      node.setAttribute("role", "img");
      node.setAttribute("aria-label", attrs["aria-label"] || "");
    }
    if (tag === "section" && Object.hasOwn(attrs, "data-group")) node.dataset.group = "";
    if (tag === "section" && attrs["data-dictionary"]) node.dataset.dictionary = attrs["data-dictionary"];
    if (tag === "details") node.open = Object.hasOwn(attrs, "open");
    if (tag === "ol" && /^-?\d{1,6}$/.test(attrs.start || "")) node.start = Number(attrs.start);
    for (const style of (attrs.style || "").split(";")) {
      const [property, value] = style.split(":");
      if (/^(?:font-weight|font-style|font-size|margin-top|padding-(?:top|right|bottom|left)|border-radius|border-color)$/.test(property)
          && /^(?:600|bold|italic|#[a-f0-9]{6}|\d+(?:\.\d+)?em)$/i.test(value || "")) {
        node.style.setProperty(property, value);
      }
    }
    for (const child of children) node.append(renderNode(child));
    return node;
  }

  function entryActions(target, entry, result) {
    if (!result.anki || result.cue == null) return null;
    const controls = element("span", "shisuko-wordcel-entry-actions");
    controls.append(button("anki", "Add to Anki", async control => {
      if (!control.dataset.note) return mine(target, entry, control, target.status);
      const answer = await call({ action: "browse", note: Number(control.dataset.note) });
      if (!answer?.ok) target.status.textContent = answer?.error || "Could not open Anki.";
    }));
    return controls;
  }

  function renderBody(target, result) {
    const article = element("article", "shisuko-wordcel-entries");
    article.lang = "tr";
    if (!result.entries?.length) {
      article.textContent = result.message || "No entry found.";
      return article;
    }
    for (const fragment of result.content) article.append(renderNode(fragment));
    for (const dictionary of article.querySelectorAll("[data-dictionary]")) {
      const enhanced = /^turkdict(?:$| (?:Modern|Enhanced) - )/i.test(dictionary.dataset.dictionary)
        && dictionary.querySelector(".reading-heading, .overview, .gloss, .example-card");
      if (enhanced) enhancedEntries(dictionary);
      groupExamples(dictionary);
      markPreviewMeanings(dictionary);
      if (enhanced) turkdictPreview(dictionary);
      inlineRelatedWords(dictionary);
    }
    article.querySelectorAll(".word-group > .headword").forEach((heading, index) => {
      const entry = result.entries[index];
      const controls = entry && entryActions(target, entry, result);
      if (!controls) return;
      const title = heading.querySelector("h2");
      const bars = title.querySelector(".freq-dots");
      if (bars) bars.before(controls);
      else title.after(controls);
    });
    article.addEventListener("toggle", schedulePosition, true);
    return article;
  }

  function show(target, result) {
    target.result = result;
    const node = element("section", panelClass);
    node.setAttribute("aria-label", "Wordcel lookup");
    node.toggleAttribute("data-pinned", Boolean(target.pinned));
    const context = element("div", "shisuko-wordcel-context context");
    context.lang = "tr";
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
    body.append(renderBody(target, result));
    const actions = element("div", "shisuko-wordcel-actions");
    const copy = button("copy", "Copy sentence (Ctrl+C)", () => copyContext(target));
    actions.append(status, copy, button("close", "Close lookup", hide));
    audioHost.tabIndex = -1;
    audioHost.replaceChildren(context, body, readMenu);
    target.audioPage = {
      article: audioHost, preview: !target.pinned,
      data: { source: "tr", target: "en", recordings: (result.entries || []).map(entry => [entry.term, entry.reading]) },
    };
    node.append(audioHost, actions);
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
    if (target.pinned) setPinned(target, true);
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
    if (active.pinned && !event.repeat && !event.isComposing && event.code
        && !event.target.closest?.("input,textarea,select,[contenteditable]")) {
      const shortcut = [...["Control", "Alt", "Shift", "Meta"].filter(key => event.getModifierState(key)), event.code].join("+");
      if (shortcut === replayShortcut && audio.replay(active.audioPage)) {
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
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
