// Gmail is a single-page app. Inspect only expanded message containers.
let previous = new Set(),
  timer;
function sendMessage(message) {
  try {
    if (!chrome?.runtime?.id) return;
    chrome.runtime.sendMessage(message).catch(() => {});
  } catch {
    // Gmail can retain this content script briefly after an extension reload.
  }
}
// Link text such as "LinkedIn" hides the address, so send the real hrefs too.
function selectedLinks(root = document) {
  const selection = window.getSelection();
  return [...(root.querySelectorAll?.("a[href]") || [])]
    .filter(
      (a) =>
        root !== document ||
        (selection?.rangeCount && selection.containsNode(a, true)),
    )
    .filter((a) => /^https?:/i.test(a.href))
    .map((a) => ({ href: a.href, label: (a.innerText || "").trim() }))
    .slice(0, 20);
}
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
    if (!previous.has(id)) sendMessage({ type: "gmail", id });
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
  sendMessage({
    type: "highlight",
    text,
    links: selectedLinks(),
    id: container.dataset.legacyMessageId,
  });
});

// Keep only the target ID. Read the selection after the explicit menu command.
let clickedId;
document.addEventListener(
  "contextmenu",
  (event) => {
    if (event.isTrusted) {
      clickedId = event.target.closest?.("[data-legacy-message-id]")?.dataset
        .legacyMessageId;
      sendMessage({
        type: "capturePosition",
        x: event.screenX,
        y: event.screenY,
        screen: {
          left: screen.availLeft,
          top: screen.availTop,
          width: screen.availWidth,
          height: screen.availHeight,
        },
      });
    }
  },
  true,
);
chrome.runtime.onMessage.addListener((m, s, reply) => {
  if (s.id !== chrome.runtime.id || m.type !== "captureTarget") return;
  const ids = expandedIds();
  const selected = ids.has(clickedId) ? [clickedId] : [...ids];
  const body =
    selected.length === 1
      ? document.querySelector(
          '[data-legacy-message-id="' + selected[0] + '"] .a3s',
        )
      : null;
  // Ignore signatures inside quoted replies and forwarded blocks.
  const signatures = [
    ...(body?.querySelectorAll(
      ".gmail_signature,[data-smartmail=gmail_signature]",
    ) || []),
  ].filter(
    (el) =>
      el.getClientRects().length &&
      !el.closest("blockquote,.gmail_quote,.gmail_extra"),
  );
  const marked = signatures.length === 1 ? signatures[0].innerText : "";
  const text = window.getSelection()?.toString().slice(0, 4097);
  // Signatures from other mail programs lack Gmail markup. Offer the end of the
  // clicked message (before any quoted reply) so the worker can match it to the sender.
  let bodyText = "";
  let bodyLinks = [];
  if (body && !text && signatures.length !== 1) {
    bodyText = body.innerText || "";
    const quotes = [
      ...body.querySelectorAll("blockquote,.gmail_quote,.gmail_extra"),
    ];
    for (const quote of quotes) {
      const start = (quote.innerText || "").trim().slice(0, 40);
      const at = start ? bodyText.indexOf(start) : -1;
      if (at >= 0) bodyText = bodyText.slice(0, at);
    }
    bodyText = bodyText.trim().slice(-2000);
    bodyLinks = [...body.querySelectorAll("a[href]")]
      .filter((a) => !a.closest("blockquote,.gmail_quote,.gmail_extra"))
      .filter((a) => /^https?:/i.test(a.href))
      .map((a) => ({ href: a.href, label: (a.innerText || "").trim() }))
      .slice(-20);
  }
  reply({
    bodyText,
    bodyLinks,
    ids: selected,
    marked: marked.length <= 4096 ? marked : "",
    markedLinks: signatures.length === 1 ? selectedLinks(signatures[0]) : [],
    text,
    links: text ? selectedLinks() : [],
  });
});
