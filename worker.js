import { signature, merge, contactKey } from "./parse.js";
import {
  index,
  create,
  message,
  fillMissing,
  findContactByEmail,
  updateMissing,
} from "./google.js";
const store = chrome.storage.session;
const popup = chrome.runtime.getURL("panel.html");
chrome.runtime.onInstalled.addListener(() =>
  chrome.contextMenus.create({
    id: "collect",
    title: "Capture contact",
    contexts: ["page", "selection", "link", "image"],
    documentUrlPatterns: ["https://*/*", "http://*/*"],
  }),
);
let cache;
async function auth(interactive = false) {
  if (!chrome.runtime.getManifest().oauth2)
    throw Error("Preview only. Configure client.txt and rebuild.");
  const profile = await chrome.identity.getProfileUserInfo({
    accountStatus: "ANY",
  });
  if (!profile.id || !profile.email) throw Error("Sign into Chrome first");
  const { token } = await chrome.identity.getAuthToken({
    interactive,
    account: { id: profile.id },
  });
  if (!token) throw Error("Reconnect Google");
  return { token, email: profile.email.toLowerCase() };
}
async function persist(state) {
  state.revision = (state.revision || 0) + 1;
  await store.set(state);
  await chrome.action.setBadgeText({
    text: state.error ? "!" : String(state.rows.length || ""),
  });
}
async function handle(m, sender) {
  const state = await store.get({
    revision: 0,
    captures: 0,
    focus: [],
    rows: [],
    auto: false,
    watch: false,
    email: "",
    status: "Ready",
    error: false,
  });
  if (m.type === "read") return state;
  try {
    if (["save", "clear"].includes(m.type) && m.revision !== state.revision)
      return { ...state, error: true, status: "Queue changed. Review again." };
    state.error = false;
    let added = [],
      targets = [];
    if (m.type === "context") {
      state.focus = [];
      const { info, tabId } = m;
      const gmail = info.pageUrl?.startsWith("https://mail.google.com/");
      let target;
      if (gmail)
        target = await chrome.tabs
          .sendMessage(tabId, { type: "captureTarget" })
          .catch(() => null);
      // An already open tab can lack the updated content script. activeTab grants
      // a one-time read of just the selection and expanded IDs on the clicked page.
      if (!target && (gmail || info.selectionText)) {
        const results = await chrome.scripting
          .executeScript({
            target: { tabId, frameIds: [info.frameId || 0] },
            func: () => ({
              text: window.getSelection()?.toString().slice(0, 4097),
              ids: [...document.querySelectorAll("[data-legacy-message-id]")]
                .filter((e) => e.querySelector(".a3s")?.getClientRects().length)
                .map((e) => e.dataset.legacyMessageId),
            }),
          })
          .catch(() => []);
        target = results[0]?.result;
      }
      const text = info.selectionText ? target?.text || info.selectionText : "";
      let details = text ? signature(text) : [];
      const ids = gmail ? target?.ids || [] : [];
      if (ids.length) {
        const { token, email } = await auth(true);
        if (state.email && email !== state.email)
          throw Error("Account changed. Connect again.");
        state.email = email;
        state.watch = true;
        for (const id of ids) added.push(...(await message(token, id)));
        const senders = added.filter((x) => x.source === "from");
        if (text && !details.length && senders.length === 1)
          details = signature(text, senders[0].email);
        if (!text && target?.marked && senders.length === 1) {
          const parsed = signature(target.marked, senders[0].email);
          if (
            parsed.length === 1 &&
            (!parsed[0].email || parsed[0].email === senders[0].email)
          )
            details = parsed;
        }
        if (senders.length === 1 && details.length === 1 && !details[0].email)
          details[0].email = senders[0].email;
      } else if (!text && /^mailto:/i.test(info.linkUrl || "")) {
        added = signature(
          decodeURIComponent(info.linkUrl.slice(7).split("?")[0]),
        );
      } else if (!text)
        throw Error(
          gmail
            ? "Right-click inside an expanded Gmail message."
            : "Highlight the contact details first, then right-click Capture contact.",
        );
      added = merge(added, details);
    } else if (m.type === "rescan") {
      if (!state.watch)
        throw Error("Click Connect Google to resume Gmail capture.");
      const ids = await chrome.tabs
        .sendMessage(m.tabId, { type: "expanded" })
        .catch(() => {
          throw Error("Refresh Gmail, then try Rescan Gmail again.");
        });
      if (!ids?.length)
        throw Error(
          "No expanded Gmail message found. Open the message and expand its body.",
        );
      const token = await tokenFor(state);
      for (const id of ids) added.push(...(await message(token, id)));
      added = merge([], added);
    } else if (m.type === "gmail") {
      if (
        !state.watch ||
        new URL(sender.url).origin !== "https://mail.google.com"
      )
        return;
      added = await message(await tokenFor(state), m.id);
    } else if (m.type === "highlight") {
      if (
        !state.watch ||
        new URL(sender.url).origin !== "https://mail.google.com"
      )
        return;
      added = signature(m.text);
      if (!added.length) return;
      if (added.length === 1 && !added[0].email) {
        const from = (await message(await tokenFor(state), m.id)).filter(
          (x) => x.source === "from",
        );
        if (from.length === 1) added[0].email = from[0].email;
      }
    } else if (m.type === "copy") {
      const origin = new URL(sender.url).origin + "/*";
      if (
        !(
          await chrome.scripting.getRegisteredContentScripts({
            ids: ["copy-" + encodeURIComponent(origin)],
          })
        ).length
      )
        return;
      if (!(await chrome.permissions.contains({ origins: [origin] }))) return;
      added = signature(m.text);
      if (!added.length) return;
    } else if (m.type === "selection") added = signature(m.text);
    else if (m.type === "connect") {
      const { email } = await auth(true);
      Object.assign(state, {
        email,
        watch: true,
        auto: false,
        status: "Connected. Open a message or use Rescan Gmail.",
      });
    } else if (m.type === "pause") {
      state.auto = state.watch = false;
      state.status = "Automatic saving and Gmail paused";
    } else if (m.type === "auto") {
      if (!state.email) throw Error("Connect first");
      state.auto = m.enabled;
      state.status = "Settings saved";
    } else if (m.type === "clear") {
      state.rows = m.review
        ? state.rows.filter((x) => !state.focus.includes(contactKey(x)))
        : [];
      state.status = m.review ? "Capture cleared" : "Queue cleared";
    } else if (m.type === "save") {
      state.status = "Saving contacts...";
      if (!state.email) {
        const profile = await auth(true);
        state.email = profile.email;
      }
      const pending = m.review
        ? state.rows.filter((x) => !state.focus.includes(contactKey(x)))
        : [];
      targets = m.rows;
      state.rows = [...targets, ...pending];
      if (m.review) state.focus = targets.map(contactKey);
    } else throw Error("Unknown action");
    if (
      ["selection", "gmail", "copy", "highlight", "rescan", "context"].includes(
        m.type,
      )
    ) {
      const pending = new Set(state.rows.map((x) => x.email));
      const before = state.rows.length;
      state.rows = merge(state.rows, added);
      if (m.type === "context") {
        const focus = new Set(added.map(contactKey));
        state.focus = [...focus];
        state.rows.sort(
          (a, b) =>
            Number(focus.has(contactKey(b))) - Number(focus.has(contactKey(a))),
        );
      }
      const fresh = state.rows.length - before;
      const matched = added.length - fresh;
      state.status = added.length
        ? [
            fresh && fresh + " new in review",
            matched && matched + " already in review (merged)",
          ]
            .filter(Boolean)
            .join(" · ")
        : "No contacts found. Include an email address or phone number.";
      state.status = "Capture " + ++state.captures + " · " + state.status;
      // Never silently save data from a previous review or ambiguous phone-only text.
      if (state.auto && ["copy", "gmail"].includes(m.type))
        targets = added.filter((x) => x.email && !pending.has(x.email));
    }
    if (targets.length) {
      await persist(state);
      const token = await tokenFor(state, m.type === "save");
      if (cache?.email !== state.email || Date.now() > cache.until)
        cache = {
          email: state.email,
          keys: await index(token),
          until: Date.now() + 60000,
        };
      let saved = 0,
        skipped = 0,
        updated = 0;
      for (const row of targets) {
        let outcome = "skipped";
        if (await create(token, row, cache.keys)) {
          saved++;
          outcome = "created";
        } else if (m.type === "save" && row.email) {
          const contact = await findContactByEmail(token, row.email);
          if (contact) {
            if (await updateMissing(token, row, contact)) {
              updated++;
              outcome = "updated";
            } else skipped++;
          } else skipped++;
        } else skipped++;
        if (outcome === "created" || outcome === "updated")
          state.rows = state.rows.filter(
            (x) => contactKey(x) !== contactKey(row),
          );
        state.status =
          "Created " +
          saved +
          " · Updated " +
          updated +
          " · Already present " +
          skipped +
          " / " +
          state.email;
        await persist(state);
      }
    }
  } catch (e) {
    state.error = true;
    state.auto = false;
    const partial =
      state.status.startsWith("Created ") && m.type === "save"
        ? state.status + " / "
        : "";
    state.status = partial + e.message.slice(0, 180);
    cache = null;
  }
  await persist(state);
  return state;
}
async function tokenFor(state, interactive = false) {
  const profile = await auth(interactive);
  if (profile.email !== state.email)
    throw Error("Account changed. Connect again.");
  return profile.token;
}
// Serialize every queue edit and People mutation, including events across tabs.
let tail = Promise.resolve();
function enqueue(m, s) {
  const task = tail.then(() => handle(m, s));
  tail = task.catch(() => {});
  return task;
}
chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== "collect") return;
  // Queue first so the new window's initial read waits for the capture to finish.
  enqueue({ type: "context", info, tabId: tab.id });
  chrome.windows.create({
    url: popup + "#capture",
    type: "popup",
    width: 550,
    height: 760,
    focused: true,
  });
});
chrome.runtime.onMessage.addListener((m, s, reply) => {
  if (
    s.id !== chrome.runtime.id ||
    (s.url !== popup &&
      s.url !== popup + "#capture" &&
      !["gmail", "copy", "highlight"].includes(m.type))
  )
    return;
  const review =
    s.url === popup + "#capture" || (s.url === popup && m.review === true);
  enqueue({ ...m, review }, s).then(
    (state) => {
      if (review && state?.rows)
        reply({
          ...state,
          rows: state.rows.filter((row) =>
            state.focus.includes(contactKey(row)),
          ),
        });
      else reply(state);
    },
    () => reply({ error: true, status: "Storage unavailable" }),
  );
  return true;
});
