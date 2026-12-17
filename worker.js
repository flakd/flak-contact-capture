import { signature, merge, contactKey } from "./parse.js";
import { index, create, message, updateContact } from "./google.js";
import { findMatch, rowEntry } from "./dedupe.js";
import { popupBounds } from "./window-position.js";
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
let reviewWindowQueue = Promise.resolve();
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
              links: [...document.querySelectorAll("a[href]")]
                .filter((a) => window.getSelection()?.containsNode(a, true))
                .map((a) => a.href)
                .filter((href) => /^https?:/i.test(href))
                .slice(0, 10),
              ids: [...document.querySelectorAll("[data-legacy-message-id]")]
                .filter((e) => e.querySelector(".a3s")?.getClientRects().length)
                .map((e) => e.dataset.legacyMessageId),
            }),
          })
          .catch(() => []);
        target = results[0]?.result;
      }
      const text = info.selectionText ? target?.text || info.selectionText : "";
      const links = text ? target?.links || [] : [];
      let details = text ? signature(text, "", links) : [];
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
          details = signature(text, senders[0].email, links);
        if (!text && target?.marked && senders.length === 1) {
          const parsed = signature(
            target.marked,
            senders[0].email,
            target.markedLinks || [],
          );
          if (
            parsed.length === 1 &&
            (!parsed[0].email || parsed[0].email === senders[0].email)
          )
            details = parsed;
        }
        if (
          !text &&
          !details.length &&
          target?.bodyText &&
          senders.length === 1
        ) {
          const parsed = signature(
            target.bodyText,
            senders[0].email,
            target.bodyLinks || [],
          );
          if (
            parsed.length === 1 &&
            (!parsed[0].email || parsed[0].email === senders[0].email) &&
            sameName(parsed[0], senders[0])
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
      added = signature(m.text, "", m.links);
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
      const touched = [];
      state.contactLink = "";
      let waiting = 0;
      for (const row of targets) {
        let outcome = "skipped";
        const choice = row.choice === "skip" ? "" : row.choice || "";
        delete row.choice;
        delete row.duplicate;
        const match = choice ? null : findMatch(row, cache.keys.contacts);
        const target = choice.startsWith("merge:")
          ? choice.slice(6)
          : match?.kind === "same"
            ? match.resourceName
            : "";
        if (choice === "new" || match?.kind === "none") {
          if (await create(token, row, cache.keys, choice === "new")) {
            saved++;
            outcome = "created";
            touched.push(cache.keys.contacts.at(-1)?.resourceName);
          } else skipped++;
        } else if (target && (m.type === "save" || match?.reason === "email")) {
          // Auto-save never edits an existing contact found by phone alone.
          if (m.type !== "save") skipped++;
          else if (
            await updateContact(
              token,
              row,
              target,
              match?.reason === "email" && !!row.email,
            )
          ) {
            updated++;
            outcome = "updated";
            touched.push(target);
            const known = cache.keys.contacts.find(
              (c) => c.resourceName === target,
            );
            if (known)
              for (const [k, v] of Object.entries(rowEntry(row)))
                if (Array.isArray(v))
                  known[k] = [...new Set([...known[k], ...v])];
                else known[k] ||= v;
          } else skipped++;
        } else if (match?.kind === "possible" || match?.kind === "several") {
          // Keep it in review: the user picks "Save as new" or "Add to this contact".
          waiting++;
          outcome = "waiting";
          state.rows = state.rows.map((x) =>
            contactKey(x) === contactKey(row) ? { ...x, duplicate: match } : x,
          );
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
          (waiting ? " · Check " + waiting + " possible duplicate(s)" : "") +
          " / " +
          state.email;
        await persist(state);
      }
      // One saved contact: "Open Google Contacts" goes straight to it.
      const one = [...new Set(touched)];
      state.contactLink =
        one.length === 1 && /^people\/[\w-]+$/.test(one[0] || "")
          ? "https://contacts.google.com/person/" + one[0].slice(7)
          : "";
      await persist(state);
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
  enqueue({ type: "context", info, tabId: tab.id }).then((state) => {
    if (state?.rows)
      chrome.runtime
        .sendMessage({ type: "captureReviewUpdated" })
        .catch(() => {});
  });
  showReviewWindow(tab).catch(() => {});
});

async function freshPointer(tabId) {
  // The page's contextmenu message can arrive just after the menu click.
  for (let attempt = 0; attempt < 6; attempt++) {
    const { capturePosition } = await store.get("capturePosition");
    if (
      capturePosition?.tabId === tabId &&
      Date.now() - capturePosition.time < 30000
    )
      return capturePosition;
    await new Promise((done) => setTimeout(done, 50));
  }
  return null;
}

async function displayReviewWindow(tab) {
  const pointer = await freshPointer(tab.id);
  const { reviewWindowId } = await store.get("reviewWindowId");
  await store.remove("capturePosition");
  let source;
  try {
    source = await chrome.windows.get(tab.windowId);
  } catch {
    source = await chrome.windows.getLastFocused();
  }
  const bounds = popupBounds(source, pointer);
  let existing;
  if (Number.isInteger(reviewWindowId)) {
    try {
      existing = await chrome.windows.get(reviewWindowId);
    } catch {
      await store.remove("reviewWindowId");
    }
  }
  // Chrome rejects bounds mostly off-screen. Fall back to the source window's
  // display, then to plain focus, so a capture still shows its review window.
  const fallback = popupBounds(source, null);
  const attempts = [bounds, fallback, {}];
  if (existing) {
    for (const place of attempts) {
      try {
        await chrome.windows.update(existing.id, { ...place, focused: true });
        return;
      } catch {}
    }
    return;
  }
  for (const place of attempts) {
    try {
      const created = await chrome.windows.create({
        url: popup + "#capture",
        type: "popup",
        width: 550,
        height: 760,
        ...place,
        focused: true,
      });
      await store.set({ reviewWindowId: created.id });
      return;
    } catch {}
  }
}

function showReviewWindow(tab) {
  const task = reviewWindowQueue.then(() => displayReviewWindow(tab));
  reviewWindowQueue = task.catch(() => {});
  return task;
}

chrome.windows.onRemoved.addListener((windowId) => {
  store.get("reviewWindowId").then(({ reviewWindowId }) => {
    if (reviewWindowId === windowId) store.remove("reviewWindowId");
  });
});

chrome.runtime.onMessage.addListener((m, s, reply) => {
  if (s.id === chrome.runtime.id && m.type === "captureReviewUpdated") return;
  if (s.id === chrome.runtime.id && m.type === "capturePosition") {
    const url = s.url || "";
    const gmail = url.startsWith("https://mail.google.com/");
    const acceptPosition = async () => {
      if (!s.tab?.id || (!gmail && !(await isApprovedCopyOrigin(url)))) return;
      const validCoordinate = (value) =>
        Number.isFinite(value) && Math.abs(value) <= 100000;
      const screen = m.screen || {};
      const validScreen =
        Number.isFinite(screen.left) &&
        Number.isFinite(screen.top) &&
        Number.isFinite(screen.width) &&
        Number.isFinite(screen.height) &&
        screen.width > 0 &&
        screen.width <= 20000 &&
        screen.height > 0 &&
        screen.height <= 20000;
      if (!validCoordinate(m.x) || !validCoordinate(m.y) || !validScreen)
        return;
      await store.set({
        capturePosition: {
          tabId: s.tab.id,
          x: m.x,
          y: m.y,
          screen,
          time: Date.now(),
        },
      });
    };
    acceptPosition().then(
      () => reply({ ok: true }),
      () => reply({ ok: false }),
    );
    return true;
  }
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

// Accept an unmarked signature only when its name matches the sender's name.
function sameName(found, sender) {
  const words = (row) =>
    [row.firstName, row.lastName]
      .join(" ")
      .toLocaleLowerCase()
      .split(/\s+/)
      .filter((x) => x.length > 1);
  const a = words(found);
  const b = words(sender);
  return a.length >= 2 && b.length >= 2 && a.every((x) => b.includes(x));
}

async function isApprovedCopyOrigin(url) {
  try {
    const origin = new URL(url).origin + "/*";
    const id = "copy-" + encodeURIComponent(origin);
    return (
      (await chrome.scripting.getRegisteredContentScripts({ ids: [id] }))
        .length > 0 &&
      (await chrome.permissions.contains({ origins: [origin] }))
    );
  } catch {
    return false;
  }
}
