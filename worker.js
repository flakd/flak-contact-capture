import { signature, merge } from "./parse.js";
import { index, create, message, fillMissing } from "./google.js";
const store = chrome.storage.session;
const popup = chrome.runtime.getURL("panel.html");
chrome.runtime.onInstalled.addListener(() =>
  chrome.contextMenus.create({
    id: "collect",
    title: "Review in Contact Capture",
    contexts: ["selection"],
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
    if (m.type === "rescan") {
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
      state.rows = [];
      state.status = "Queue cleared";
    } else if (m.type === "save") {
      state.rows = m.rows;
      targets = [...state.rows];
    } else throw Error("Unknown action");
    if (
      ["selection", "gmail", "copy", "highlight", "rescan"].includes(m.type)
    ) {
      const pending = new Set(state.rows.map((x) => x.email));
      const before = state.rows.length;
      state.rows = merge(state.rows, added);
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
      const token = await tokenFor(state);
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
        if (await create(token, row, cache.keys)) saved++;
        else if (
          m.type === "save" &&
          m.fill &&
          row.email &&
          (await fillMissing(token, row, cache.keys))
        )
          updated++;
        else skipped++;
        state.rows = state.rows.filter((x) =>
          row.email ? x.email !== row.email : x !== row,
        );
        state.status =
          "Created " +
          saved +
          " · Updated " +
          updated +
          " · Skipped " +
          skipped;
        await persist(state);
      }
    }
  } catch (e) {
    state.error = true;
    state.auto = false;
    state.status = e.message.slice(0, 180);
    cache = null;
  }
  await persist(state);
  return state;
}
async function tokenFor(state) {
  const profile = await auth();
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
chrome.contextMenus.onClicked.addListener((info) => {
  if (info.menuItemId === "collect")
    enqueue({ type: "selection", text: info.selectionText });
});
chrome.runtime.onMessage.addListener((m, s, reply) => {
  if (
    s.id !== chrome.runtime.id ||
    (s.url !== popup && !["gmail", "copy", "highlight"].includes(m.type))
  )
    return;
  enqueue(m, s).then(reply, () =>
    reply({ error: true, status: "Storage unavailable" }),
  );
  return true;
});
