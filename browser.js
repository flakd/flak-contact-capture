import { chromium } from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { popupBounds } from "./window-position.js";
const ext = fs.mkdtempSync(path.join(os.tmpdir(), "capture-test-"));
fs.cpSync("dist", ext, { recursive: true });
const file = path.join(ext, "manifest.json");
const manifest = JSON.parse(fs.readFileSync(file));
manifest.host_permissions.push("https://mail.google.com/*");
fs.writeFileSync(file, JSON.stringify(manifest));
// Expose the real menu callback in the isolated test copy only.
const workerFile = path.join(ext, "worker.js");
fs.writeFileSync(
  workerFile,
  "const register=chrome.contextMenus.onClicked.addListener.bind(chrome.contextMenus.onClicked);chrome.contextMenus.onClicked.addListener=fn=>{globalThis.testMenu=fn;register(fn)};\n" +
    fs.readFileSync(workerFile, "utf8"),
);
const browser = await chromium.launchPersistentContext("", {
  executablePath: process.env.CHROME_BIN,
  channel: "chromium",
  headless: true,
  // Report the real display to pages, as normal Chrome does.
  viewport: null,
  args: ["--disable-extensions-except=" + ext, "--load-extension=" + ext],
});
try {
  const worker =
    browser.serviceWorkers()[0] ||
    (await browser.waitForEvent("serviceworker", { timeout: 8000 }));
  const page = await browser.newPage();
  page.setDefaultTimeout(4000);
  page.on("pageerror", console.error);
  await page.goto(new URL("panel.html", worker.url()).href);
  await page.waitForSelector("#status:not(:empty)");
  const example =
    "Jonathan Smith\nDirector of Strategic Partnerships\nAcme Corporation\njonathan.smith@example.com\n+1 (212) 555-0147\nhttps://www.example.com";
  await page.fill("#clip", example);
  for (const [round, expected] of [
    [1, "new in review"],
    [2, "already in review"],
    [3, "already in review"],
    [4, "new in review"],
  ]) {
    if (round === 4) {
      await page.click("#clear");
      await page.waitForSelector("fieldset", { state: "detached" });
    }
    await page.click("#parse");
    await page
      .getByText(new RegExp("Capture " + round + ".*" + expected))
      .waitFor();
    assert.equal(await page.locator("fieldset").count(), 1);
    assert.equal(
      await page.inputValue("[name=email]"),
      "jonathan.smith@example.com",
    );
  }
  await page.click("#clear");
  await page.waitForSelector("fieldset", { state: "detached" });
  console.log(
    "Repeated extraction, duplicate feedback and re-extraction after clear passed",
  );
  await page.fill("#clip", "Jane Doe\njane@example.org\n+1 212 555 0100");
  await page.click("#parse");
  await page.waitForSelector("fieldset");
  assert.equal(await page.inputValue("[name=email]"), "jane@example.org");
  assert.equal(await page.inputValue("[name=firstName]"), "Jane");
  assert.equal(await page.inputValue("[name=lastName]"), "Doe");
  await page.reload();
  await page.waitForSelector("fieldset");
  await page.click("#clear");
  await page.waitForSelector("fieldset", { state: "detached" });
  assert.equal(await page.locator("#save").isDisabled(), true);
  console.log("Chromium extension preview, storage and clear passed");
  // Use an isolated browser profile and fake Google transport. No mail leaves the test.
  await worker.evaluate(async () => {
    const manifest = chrome.runtime.getManifest();
    chrome.runtime.getManifest = () => ({ ...manifest, oauth2: {} });
    chrome.identity.getProfileUserInfo = async () => ({
      email: "test@example.org",
      id: "1",
    });
    chrome.identity.getAuthToken = async () => ({ token: "test" });
    globalThis.writes = [];
    globalThis.fetch = async (url, opts) => {
      if (url.includes("/messages/"))
        return Response.json({
          payload: {
            headers: ["From", "To", "Cc", "Bcc"].map((name) => ({
              name,
              value:
                name +
                (globalThis.secondBatch ? "@example.net" : "@example.org"),
            })),
          },
        });
      if (url.includes("/connections"))
        return Response.json({
          connections: writes.map((w, i) => ({
            ...w,
            resourceName: "people/c" + (i + 1),
          })),
        });
      if (url.includes("createContact")) {
        if (globalThis.rejectNext) {
          globalThis.rejectNext = false;
          await new Promise((resolve) => {
            globalThis.releaseFailure = resolve;
          });
          return new Response(null, { status: 403 });
        }
        writes.push(JSON.parse(opts.body));
        if (!new URL(url).searchParams.has("personFields"))
          return new Response(null, { status: 400 });
        return Response.json({
          ...writes.at(-1),
          resourceName: "people/c" + writes.length,
        });
      }
      throw Error("Unexpected request");
    };
  });
  await page.click("#connect");
  await page.waitForSelector("#auto:enabled");
  await page.check("#auto");
  await page.getByText("Settings saved").waitFor();
  await browser.route("https://mail.google.com/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<div data-legacy-message-id="abcdef012345"><div class="a3s">Jane Doe +1 212 555 0100</div></div>',
    }),
  );
  const mail = await browser.newPage();
  await mail.goto("https://mail.google.com/mail/u/0/");
  const until = async (check) => {
    for (let i = 0; i < 50; i++) {
      if (await worker.evaluate(check)) return;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw Error(
      JSON.stringify(await worker.evaluate(() => chrome.storage.session.get())),
    );
  };
  await until(() => writes.length === 4);
  await page
    .evaluate(() => chrome.runtime.sendMessage({ type: "clear", revision: 0 }))
    .then((r) => assert.match(r.status, /Queue changed/));
  await until(async () => !(await chrome.storage.session.get()).rows.length);
  await mail.bringToFront();
  await page.evaluate(() => document.querySelector("#rescan").click());
  await page.getByText("Review · 4").waitFor();
  assert.equal(await worker.evaluate(() => writes.length), 4);
  await page.click("#clear");
  await page.getByText("Queue cleared").waitFor();
  await mail.evaluate(() => {
    location.hash = "inbox";
    location.hash = "inbox/thread";
  });
  await until(async () =>
    (await chrome.storage.session.get()).status.includes("Already present 4"),
  );
  console.log("Manual review-only rescan and rapid Gmail reopen passed");
  const countBefore = await worker.evaluate(
    async () => (await chrome.storage.session.get()).captures,
  );
  await mail.evaluate(() => {
    document.querySelector("[data-legacy-message-id]").dataset.legacyMessageId =
      "abcdef012346";
  });
  await until(
    async () =>
      (await chrome.storage.session.get()).captures > 0 &&
      (await chrome.storage.session.get()).status.includes("Already present 4"),
  );
  await page.waitForFunction(
    async (n) => (await chrome.storage.session.get()).captures > n,
    countBefore,
  );
  console.log("Switching message IDs in a reused Gmail container passed");
  await mail.locator(".a3s").click({ clickCount: 3 });
  await until(
    async () =>
      (await chrome.storage.session.get()).rows?.[0]?.email ===
      "from@example.org",
  );
  assert.equal(await worker.evaluate(() => writes.length), 4);
  await worker.evaluate(async () => {
    const origin = "https://mail.google.com/*";
    await chrome.scripting.registerContentScripts([
      {
        id: "copy-" + encodeURIComponent(origin),
        matches: [origin],
        js: ["copy.js"],
      },
    ]);
  });
  await mail.reload();
  await mail.evaluate(() => {
    document.addEventListener("copy", (e) => e.preventDefault());
    document.querySelector(".a3s").textContent = "copied@example.org";
    window.getSelection().selectAllChildren(document.querySelector(".a3s"));
  });
  await mail.keyboard.press("Control+c");
  await until(() => writes.length === 5);
  assert.equal(
    await worker.evaluate(() => writes.at(-1).emailAddresses[0].value),
    "copied@example.org",
  );
  console.log(
    "Gmail fixture, highlight, trusted copy, automatic writes and deduplication passed",
  );
  await worker.evaluate(async () => {
    await chrome.storage.session.clear();
    await chrome.storage.session.set({
      rows: [{ email: "unrelated@example.org" }],
    });
  });
  await mail.evaluate(() => {
    const body = document.querySelector(".a3s");
    body.innerText =
      "Jane Smith\n123 Main Street\nNew York, NY 10001\nTel: 212-555-0100\nMobile: 212-555-0101\nFax: 212-555-0102\nfrom@example.org\nwww.example.org";
    window.getSelection().selectAllChildren(body);
  });
  const opened = browser.waitForEvent("page", { timeout: 5000 });
  await worker.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ url: "https://mail.google.com/*" });
    testMenu(
      {
        menuItemId: "collect",
        pageUrl: tab.url,
        selectionText: "from@example.org",
      },
      tab,
    );
  });
  const review = await opened;
  review.setDefaultTimeout(4000);
  await review.getByText("Review · 4").waitFor();
  const first = review.locator("fieldset").first();
  for (const [name, value] of Object.entries({
    firstName: "Jane",
    lastName: "Smith",
    email: "from@example.org",
    phone: "+12125550100",
    mobile: "+12125550101",
    fax: "+12125550102",
    address: "123 Main Street, New York, NY 10001",
    url: "https://www.example.org",
  }))
    assert.equal(
      await first.locator("[name=" + name + "]").inputValue(),
      value,
    );
  assert.equal(await worker.evaluate(() => writes.length), 5);
  console.log(
    "Menu callback opened review window, connected, captured 4 headers and all signature fields with no writes",
  );
  await review.click("#clear");
  await review.getByText("Capture cleared").waitFor();
  assert.deepEqual(
    await worker.evaluate(
      async () => (await chrome.storage.session.get()).rows,
    ),
    [{ email: "unrelated@example.org" }],
  );
  await mail.evaluate(() => {
    const body = document.querySelector(".a3s");
    window.getSelection().removeAllRanges();
    body.innerHTML =
      '<div class="gmail_signature">Alex Harper<br>Mobile: 212-555-0188<br><a href="https://www.linkedin.com/in/alex-harper">LinkedIn</a></div><blockquote><div class="gmail_signature">Wrong Name<br>Fax: 212-555-0102</div></blockquote>';
  });
  await worker.evaluate(() => {
    globalThis.secondBatch = true;
  });
  const captureScreen = await mail.evaluate(() => ({
    x: Math.round(screen.availLeft + screen.availWidth / 2),
    y: Math.round(screen.availTop + screen.availHeight / 2),
    screen: {
      left: screen.availLeft,
      top: screen.availTop,
      width: screen.availWidth,
      height: screen.availHeight,
    },
  }));
  const existingWindow = await worker.evaluate(async (point) => {
    const [tab] = await chrome.tabs.query({ url: "https://mail.google.com/*" });
    const window = await chrome.windows.get(tab.windowId);
    const { reviewWindowId } =
      await chrome.storage.session.get("reviewWindowId");
    await chrome.storage.session.set({
      capturePosition: { ...point, tabId: tab.id, time: Date.now() },
    });
    testMenu({ menuItemId: "collect", pageUrl: tab.url }, tab);
    return { id: reviewWindowId, source: window };
  }, captureScreen);
  const plain = review;
  plain.setDefaultTimeout(4000);
  await plain.getByText("Review \u00b7 4").waitFor();
  assert.equal(
    browser.pages().filter((candidate) => candidate.url().includes("#capture"))
      .length,
    1,
  );
  const expectedBounds = popupBounds(existingWindow.source, captureScreen);
  // Repositioning runs alongside the queue refresh, so wait for it to settle.
  let reusedWindow;
  for (let attempt = 0; attempt < 40; attempt++) {
    reusedWindow = await worker.evaluate(
      (id) => chrome.windows.get(id),
      existingWindow.id,
    );
    if (
      reusedWindow.left === expectedBounds.left &&
      reusedWindow.top === expectedBounds.top
    )
      break;
    await new Promise((done) => setTimeout(done, 100));
  }
  assert.equal(reusedWindow.id, existingWindow.id);
  assert.equal(reusedWindow.focused, true);
  assert.equal(reusedWindow.left, expectedBounds.left);
  assert.equal(reusedWindow.top, expectedBounds.top);
  console.log(
    "Repeated context capture reused one review window and repositioned it on the clicked display",
  );
  assert.equal(
    await plain.locator("[name=mobile]").first().inputValue(),
    "+12125550188",
  );
  assert.equal(await plain.locator("[name=fax]").first().inputValue(), "");
  // The link text says only "LinkedIn"; its hidden address must be kept.
  assert.equal(
    await plain.locator("[name=url]").first().inputValue(),
    "https://www.linkedin.com/in/alex-harper",
  );
  assert.equal(
    await plain.locator("[name=firstName]").first().inputValue(),
    "Alex",
  );
  assert.equal(await worker.evaluate(() => writes.length), 5);
  console.log(
    "No selection, marked signature, quote exclusion and queue isolation passed",
  );
  await worker.evaluate(() => {
    globalThis.rejectNext = true;
  });
  await plain.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await plain.click("#save");
  await plain.getByText("Saving...", { exact: true }).waitFor();
  assert.equal(await plain.locator("#save").isDisabled(), true);
  await until(() => !!globalThis.releaseFailure);
  await worker.evaluate(() => globalThis.releaseFailure());
  await plain.getByText(/Google HTTP 403/).waitFor();
  assert.ok(
    await plain
      .locator("#status")
      .evaluate((e) => e.getBoundingClientRect().bottom <= innerHeight),
  );
  assert.equal(await plain.locator("fieldset").count(), 4);
  assert.equal(await worker.evaluate(() => writes.length), 5);
  console.log("Visible progress, failed save, retained rows and retry passed");
  await plain.click("#save");
  await plain.getByText(/Created 4/).waitFor();
  // Several contacts saved: the link stays on the Google Contacts home page.
  assert.equal(
    await plain.locator("#contacts").getAttribute("href"),
    "https://contacts.google.com/",
  );
  const saved = await worker.evaluate(() => writes.slice(5));
  assert.equal(saved.length, 4);
  assert.deepEqual(saved[0].names, [
    { givenName: "Alex", familyName: "Harper" },
  ]);
  assert.deepEqual(saved[0].phoneNumbers, [
    { type: "mobile", value: "+12125550188" },
  ]);
  assert.ok(
    saved.every((x) => x.emailAddresses[0].value !== "unrelated@example.org"),
  );
  console.log(
    "Explicit popup save sent structured fields only for the reviewed capture",
  );
  // Same name, different phone and no email: a possible duplicate the user decides on.
  const popup = await browser.newPage();
  await popup.goto(new URL("panel.html", worker.url()).href);
  await popup.click("#clear");
  await popup.fill("#clip", "Alex Harper\n+1 646 555 0123");
  await popup.click("#parse");
  await popup.locator("fieldset").first().waitFor();
  await popup.click("#save");
  const note = popup.locator(".duplicate").first();
  await note.waitFor();
  assert.match(await note.innerText(), /same name/);
  assert.match(
    await note.locator("a").getAttribute("href"),
    /^https:\/\/contacts\.google\.com\/person\/c\d+$/,
  );
  const before = await worker.evaluate(() => writes.length);
  await note.getByText("Save as new").click();
  await popup.click("#save");
  await popup.getByText(/Created 1/).waitFor();
  assert.equal(await worker.evaluate(() => writes.length), before + 1);
  assert.deepEqual(await worker.evaluate(() => writes.at(-1).phoneNumbers), [
    { type: "work", value: "+16465550123" },
  ]);
  console.log(
    "Possible duplicate by name waits for the user, then saves as new",
  );
} finally {
  await browser.close();
  fs.rmSync(ext, { recursive: true });
}
