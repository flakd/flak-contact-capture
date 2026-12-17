const el = (id) => document.getElementById(id);
const review = location.hash === "#capture";
if (review) {
  document.body.classList.add("review");
  status("Capturing contacts...");
  el("save").disabled = true;
  el("clear").textContent = "Clear capture";
  el("connect").hidden = true;
}
let revision, origin, scriptId, enabled;
function status(text, error = false) {
  el("status").textContent = text;
  el("status").className = error ? "error" : "";
}
async function run(type, data = {}) {
  try {
    const state = await chrome.runtime.sendMessage({ type, ...data, review });
    status(state.status, state.error);
    el("contacts").href = state.contactLink || "https://contacts.google.com/";
    el("contacts").textContent = state.contactLink
      ? "Open saved contact"
      : "Open Google Contacts";
    if (!state.rows) return;
    revision = state.revision;
    el("profile").textContent =
      (state.email || "Preview only") +
      " · Gmail " +
      (state.watch ? "on" : "off");
    el("auto").checked = state.auto;
    el("auto").disabled = !state.email;
    el("count").textContent = "Review · " + state.rows.length;
    el("save").disabled = !state.rows.length;
    el("rows").replaceChildren(...state.rows.map(card));
  } catch (e) {
    status(e.message, true);
  }
}
function card(row) {
  const box = document.createElement("fieldset");
  const title = document.createElement("legend");
  title.textContent = row.source || "Contact";
  box.append(title);
  for (const [name, label] of Object.entries({
    email: "Email",
    firstName: "First name",
    lastName: "Last name",
    address: "Address",
    phone: "Telephone",
    mobile: "Mobile",
    fax: "Fax",
    company: "Company",
    department: "Department",
    title: "Job title",
    url: "Website",
    website2: "Website 2",
  })) {
    const input = document.createElement("input");
    input.name = name;
    input.placeholder = label;
    input.setAttribute("aria-label", label);
    input.value = row[name] || "";
    const field = document.createElement("label");
    field.textContent = label;
    field.append(input);
    box.append(field);
  }
  if (row.duplicate) box.append(duplicateChoice(row.duplicate));
  const remove = document.createElement("button");
  remove.type = "button";
  remove.textContent = "Exclude";
  remove.onclick = () => box.remove();
  box.append(remove);
  return box;
}
// A name or street match, or several phone/email matches: the user decides.
function duplicateChoice(match) {
  const note = document.createElement("div");
  note.className = "duplicate";
  const text = document.createElement("p");
  text.append(
    match.kind === "several"
      ? match.count + " contacts share this " + match.reason + ", e.g. "
      : "Possible duplicate (same " + match.reason + "): ",
  );
  const link = document.createElement("a");
  link.target = "_blank";
  link.rel = "noopener";
  link.textContent = match.label || "saved contact";
  if (/^people\/[\w-]+$/.test(match.resourceName || ""))
    link.href =
      "https://contacts.google.com/person/" + match.resourceName.slice(7);
  text.append(link);
  note.append(text);
  for (const [value, label] of [
    ["", "Skip for now"],
    ["new", "Save as new"],
    ["merge:" + match.resourceName, "Add to this contact"],
  ]) {
    const option = document.createElement("label");
    const radio = document.createElement("input");
    radio.type = "radio";
    radio.dataset.choice = value;
    radio.checked = !value;
    option.append(radio, " " + label);
    note.append(option);
  }
  const group = "choice-" + Math.random().toString(36).slice(2);
  for (const radio of note.querySelectorAll("input")) radio.name = group;
  return note;
}
for (const type of ["connect", "pause", "clear"])
  el(type).onclick = () => run(type, { revision });
el("auto").onchange = () => run("auto", { enabled: el("auto").checked });
el("parse").onclick = () => run("selection", { text: el("clip").value });
el("save").onclick = async () => {
  const rows = Array.from(document.querySelectorAll("fieldset"), (box) => {
    const fields = Array.from(
      box.querySelectorAll("input:not([type=radio])"),
      (x) => [x.name, x.value.trim()],
    );
    const row = Object.fromEntries(fields);
    row.email = row.email.toLowerCase();
    const picked = box.querySelector("input[type=radio]:checked");
    if (picked) row.choice = picked.dataset.choice || "skip";
    return row;
  });
  if (!rows.length) {
    status("No contacts selected.", true);
    return;
  }
  el("save").disabled = true;
  el("clear").disabled = true;
  el("save").textContent = "Saving...";
  status(
    "Checking Google Contacts and saving " + rows.length + " contact(s)...",
  );

  try {
    await run("save", { rows, revision, fill: el("fill").checked });
  } finally {
    el("save").textContent = "Save to Google Contacts";
    el("clear").disabled = false;
    el("save").disabled = !document.querySelector("fieldset");
  }
};
async function siteState() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!/^https?:/.test(tab.url)) {
    el("site").disabled = true;
    return;
  }
  origin = new URL(tab.url).origin + "/*";
  scriptId = "copy-" + encodeURIComponent(origin);
  enabled =
    (await chrome.scripting.getRegisteredContentScripts({ ids: [scriptId] }))
      .length > 0;
  el("site").textContent =
    (enabled ? "Disable" : "Enable") + " copy on " + new URL(tab.url).hostname;
}
el("site").onclick = async () => {
  try {
    if (enabled) {
      await chrome.scripting.unregisterContentScripts({ ids: [scriptId] });
      await chrome.permissions.remove({ origins: [origin] });
    } else if (await chrome.permissions.request({ origins: [origin] })) {
      await chrome.scripting.registerContentScripts([
        { id: scriptId, matches: [origin], js: ["copy.js"] },
      ]);
    } else return;
    await siteState();
    status("Reload this page to apply.");
  } catch (e) {
    status(e.message, true);
  }
};
if (!review) siteState();
run("read");

chrome.runtime.onMessage.addListener((message) => {
  if (review && message.type === "captureReviewUpdated") run("read");
});

el("rescan").onclick = async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.url?.startsWith("https://mail.google.com/")) {
    status("Open Flak Contact Capture from a Gmail tab.", true);
    return;
  }
  el("rescan").disabled = true;
  status("Reading expanded Gmail messages…");
  try {
    await run("rescan", { tabId: tab.id });
  } finally {
    el("rescan").disabled = false;
  }
};
