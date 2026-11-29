"use strict";

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id || !sender.url?.startsWith("https://www.youtube.com/")
      || message?.type !== "wordcel") return false;

  fetch("http://127.0.0.1:8790/wordcel", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Shisuko-Wordcel": "1" },
    body: JSON.stringify(message.payload),
    signal: AbortSignal.timeout(message.payload.action === "mine" ? 90000 : 18000),
  }).then(response => response.json()).then(reply, () => {
    reply({ ok: false, error: "Wordcel lookup is temporarily unavailable." });
  });
  return true;
});
