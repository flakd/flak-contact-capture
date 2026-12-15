// Gmail is a single-page app. Inspect only expanded message containers.
let previous = new Set(),
  timer;
function expandedIds() {
  const current = new Set();
  for (const el of document.querySelectorAll("[data-legacy-message-id]")) {
    const id = el.dataset.legacyMessageId;
    if (
      !/^[a-f0-9]{10,20}$/i.test(id) ||
      !el.querySelector(".a3s")?.getClientRects().length
    )
      continue;
    current.add(id);
  }
  return current;
}
function scan() {
  timer = null;
  const current = expandedIds();
  for (const id of current) {
    if (!previous.has(id))
      chrome.runtime.sendMessage({ type: "gmail", id }).catch(() => {});
  }
  previous = current;
}
// Gmail can reuse a message element across rapid back/forward navigation.
window.addEventListener("hashchange", () => {
  previous.clear();
  clearTimeout(timer);
  timer = setTimeout(scan, 350);
});
chrome.runtime.onMessage.addListener((m, s, reply) => {
  if (s.id === chrome.runtime.id && m.type === "expanded")
    reply([...expandedIds()]);
});
new MutationObserver(() => {
  timer ??= setTimeout(scan, 350);
}).observe(document.body, {
  childList: true,
  subtree: true,
  attributes: true,
  attributeFilter: [
    "class",
    "style",
    "aria-expanded",
    "data-legacy-message-id",
  ],
});
scan();

// Highlighting a signature is review-only. Keep the original line breaks.
document.addEventListener("mouseup", (event) => {
  if (!event.isTrusted || !event.target.closest?.(".a3s")) return;
  const selection = window.getSelection();
  const text = selection?.toString().trim();
  if (!text || text.length > 4096) return;
  const container = selection.anchorNode?.parentElement?.closest(
    "[data-legacy-message-id]",
  );
  if (!container || !container.contains(selection.focusNode)) return;
  chrome.runtime
    .sendMessage({
      type: "highlight",
      text,
      id: container.dataset.legacyMessageId,
    })
    .catch(() => {});
});
