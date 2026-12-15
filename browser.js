import { chromium } from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const ext = fs.mkdtempSync(path.join(os.tmpdir(), "capture-test-"));
fs.cpSync("dist", ext, { recursive: true });
const file = path.join(ext, "manifest.json");
const manifest = JSON.parse(fs.readFileSync(file));
manifest.host_permissions.push("https://mail.google.com/*");
fs.writeFileSync(file, JSON.stringify(manifest));
const browser = await chromium.launchPersistentContext("", {
  executablePath: process.env.CHROME_BIN,
  channel: "chromium",
  headless: true,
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
  await page.fill("#clip", "Jane Doe\njane@example.org\n+1 212 555 0100");
  await page.click("#parse");
  await page.waitForSelector("fieldset");
  assert.equal(await page.inputValue("[name=email]"), "jane@example.org");
  assert.equal(await page.inputValue("[name=name]"), "Jane Doe");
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
              value: name + "@example.org",
            })),
          },
        });
      if (url.includes("/connections")) return Response.json({});
      if (url.includes("createContact")) {
        writes.push(JSON.parse(opts.body));
        return Response.json({ resourceName: "people/c" + writes.length });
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
} finally {
  await browser.close();
  fs.rmSync(ext, { recursive: true });
}
