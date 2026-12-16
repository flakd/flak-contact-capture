// Activated only on sites explicitly approved in the popup.
function sendMessage(message) {
  try {
    if (!chrome?.runtime?.id) return;
    chrome.runtime.sendMessage(message).catch(() => {});
  } catch {
    // Ignore events queued by a page after this extension context was reloaded.
  }
}
document.addEventListener(
  "contextmenu",
  (event) => {
    if (!event.isTrusted) return;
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
  },
  true,
);
document.addEventListener(
  "copy",
  (event) => {
    if (
      !event.isTrusted ||
      event.target.closest?.("input,textarea,[contenteditable]")
    )
      return;
    const text = window.getSelection()?.toString();
    if (text && text.length <= 4096) sendMessage({ type: "copy", text });
  },
  true,
);
