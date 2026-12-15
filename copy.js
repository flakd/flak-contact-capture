// Activated only on sites explicitly approved in the popup.
document.addEventListener(
  "copy",
  (event) => {
    if (
      !event.isTrusted ||
      event.target.closest?.("input,textarea,[contenteditable]")
    )
      return;
    const text = window.getSelection()?.toString();
    if (text && text.length <= 4096)
      chrome.runtime.sendMessage({ type: "copy", text }).catch(() => {});
  },
  true,
);
