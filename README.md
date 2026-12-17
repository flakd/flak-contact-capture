# Flak Contact Capture (FCC)

A private Chrome extension that turns Gmail senders, recipients and email signatures into Google Contacts:
right-click a message, check the details in a small review window, and save.

Nothing is saved until you click **Save to Google Contacts** (unless you switch on auto-save). Existing contacts are
never overwritten: only empty fields are filled in.

Version 0.3.8 is a private test build.

**📖 Read the full guide: [flakd.github.io/flak-contact-capture](https://flakd.github.io/flak-contact-capture/)** —
the same chapters as below, with a left-hand chapter menu.

---

## Contents
- [Quick start](#quick-start)
- [Feature outline](#feature-outline)
- [Right-click capture](#right-click-capture)
- [Review window](#review-window)
- [What gets parsed](#what-gets-parsed)
- [Saving to Google Contacts](#saving-to-google-contacts)
- [Other ways to capture](#other-ways-to-capture)
- [Set up Google access](#set-up-google-access)
- [Updating](#updating)
- [Requirements](#requirements)
- [Safety and security](#safety-and-security)
- [Troubleshooting](#troubleshooting)
- [Testing](#testing)
- [Project layout](#project-layout)
- [License](#license)

---

## Quick start

1. Build it (see [Testing](#testing) for the tools):
   ```powershell
   npm.cmd ci --ignore-scripts
   npm.cmd run build
   ```
2. Open `chrome://extensions`, turn on **Developer mode** and click **Load unpacked**.
3. Choose the **`dist`** folder inside this project (not the project folder itself).
4. Check the extension ID is **akcmmoiilandlkgnjbnfodloopdihpbg**. Pin Flak Contact Capture.
5. To try it without Google: open the toolbar popup, paste the sample below, and click **Extract contacts**.

   Jane Example  
   jane@example.org  
   +1 212 555 0100  
   https://example.org

To save to Google Contacts, finish [Set up Google access](#set-up-google-access) first.

---

## Feature outline

| Feature | What it does |
|---|---|
| Right-click capture | **Capture contact** on a Gmail message collects From, To, Cc and Bcc plus the sender's signature. |
| Signature parsing | Name, job title, department, company, address, phone, mobile, fax, email and two websites. |
| Hidden links | A link that says "LinkedIn" or "our website" is saved by its real address. |
| Review window | Opens next to your click, is reused for every capture, and lets you edit or drop rows. |
| Safe saving | New contacts are created; matching contacts only get their empty fields filled. |
| Open saved contact | After saving exactly one contact, the link opens that contact in Google Contacts. |
| Copy capture | Optional, per site: email addresses you copy on a site you approve are queued. |
| Auto-save | Optional: new Gmail participants are created without review. Off by default. |

---

## Right-click capture

1. Open a message in Gmail so its body is expanded.
2. Right-click inside the message and choose **Capture contact**. If Gmail shows its own menu, right-click a blank
   part of the message.
3. The review window opens. Google asks for permission the first time.

The extension finds the signature in this order:
- **Your highlight.** Select the signature (extra lines above it, like `--` or message text, are fine).
- **A signature Gmail has marked**, outside quoted replies.
- **The end of the message**, for signatures written in other mail programs. This is kept only when the name in it
  matches the sender's name, so a stranger's details in a forwarded message are not picked up.

A signature without an email address uses the sender's address. A successful capture also turns on automatic header
collection for the rest of the browser session.

---

## Review window

- Opens beside the pointer on Gmail and on sites where copy capture is on. Elsewhere it opens on the same screen as
  the Chrome window.
- Every new capture **reuses the same window**: it moves to the new click, comes to the front and refreshes. No extra
  windows open, and the first one is never closed. Close it any time; the next capture opens a fresh one.
- Rows with the same email are merged. Edit any field before saving. Edits are kept only until you save or clear.
- **Clear capture** empties the queue. It never deletes anything in Google Contacts.

---

## What gets parsed

| Field | Notes |
|---|---|
| First and last name | From the signature or the sender's display name. "Marko Pantic \| Ivy Exec" gives Marko, Pantic and company Ivy Exec. |
| Job title, department, company | "Name \| Title \| Department \| Company" lines are split in order. Otherwise the line next to the name is tried. |
| Address | Labelled addresses, street lines, and "This email was sent by" footers. No geocoding. |
| Telephone, mobile, fax | Labels such as p:, t:, m:, c:, cell and fax pick the type. Unlabelled numbers are telephone. US is the default country. |
| Website, Website 2 | Only links inside the signature. Survey, referral, map and unsubscribe links are skipped. |
| Email | Addresses in the mailing footer are ignored. When several remain and one is the sender's, the sender's is used. |

Names and addresses are best guesses. Check them before saving, particularly compound names and international
addresses.

---

## Saving to Google Contacts

- Click **Save to Google Contacts**. The account shown at the top of the window is the one written to.
- Each row is checked against **all** your saved contacts by phone, email, name and street address:

  | Match | What happens |
  |---|---|
  | **Personal email** matches one contact | Same person: only empty fields are filled. |
  | **Phone** matches one contact, with no different name or personal email | Same person: only empty fields are filled, and a new email is added. |
  | **Company mailbox** (info@, sales@, support@, no-reply@ and similar) with the **same name** | Same person. |
  | Same phone or company mailbox but a **different name or personal email** | A colleague: a new contact is created. |
  | Only the **name** or **street address** matches, or several contacts match | Nothing is saved yet. The row shows **Possible duplicate** with a link to that contact; pick **Save as new** or **Add to this contact** and save again. |
  | Nothing matches | A new contact is created and Google's reply is checked before it counts as saved. |

- Nothing already saved is ever replaced: extra phone numbers, emails and websites are added beside the old ones.
- Phone numbers match whatever their format; names ignore case and accents; addresses compare the street number and
  name, so "Drive" and "Dr" are the same.
- **Auto-save** only creates new contacts; it never edits or merges.
- The result appears above the button: Created, Updated and Already present, with the account.
- **Open saved contact:** when exactly one contact was created or updated, the link at the top opens that contact.
  Otherwise it opens Google Contacts.

---

## Other ways to capture

- **Any webpage:** select the contact text, right-click and choose **Capture contact**. Or right-click an email link.
- **Copy capture:** open the popup on a site you trust and choose **Enable copy on this site**. Email addresses you
  copy there are queued. It reads only your own copy actions in the top frame, never the clipboard itself. Turn it off
  from the same button.
- **Paste:** paste text into the popup and click **Extract contacts**.
- **Rescan Gmail:** re-reads the headers of the open message, for example after clearing the queue.

---

## Set up Google access

1. Use a dedicated project in [Google Cloud](https://console.cloud.google.com/). Enable **Gmail API** and
   **People API**. Set up branding, audience and test users, and keep the project in testing.
2. Under Data Access, add `https://www.googleapis.com/auth/gmail.metadata` and
   `https://www.googleapis.com/auth/contacts`. Gmail metadata is a restricted scope: check Google's verification rules
   before sharing the extension with anyone.
3. Create a **Chrome Extension** OAuth client for item ID **akcmmoiilandlkgnjbnfodloopdihpbg**. The ID comes from
   `public.key`, so keep that file unchanged. No client secret or private signing key is needed.
4. Put only the client ID (ending in `.apps.googleusercontent.com`) in `client.txt` beside `package.json`, then run
   `npm.cmd run build` and reload the extension.
5. Sign in to Chrome with the same Google account as Gmail. Use a separate Chrome profile for each account.

---

## Updating

1. Run `npm.cmd run build` (or unzip a release zip over `dist`).
2. In `chrome://extensions`, click reload on Flak Contact Capture.
3. **Refresh every open Gmail tab.** Tabs opened before the reload keep a disconnected copy of the old page script:
   it stays silent, but pointer placement, unmarked signatures and automatic collection only work after a refresh.

Reloading the extension also clears the review queue and turns auto-save off.

---

## Requirements

- Google Chrome 116 or newer, on a desktop computer.
- A Google account with Gmail and Google Contacts, and your own Google Cloud project (see above).
- To build: Node.js 24 and npm.

---

## Safety and security

- **Review first.** Manual captures are only queued. Auto-save is off by default and resets when the browser restarts.
- **No overwrites.** Existing contacts only gain empty fields; Google's contact version is checked before each update.
- **Minimal access.** Gmail access is metadata only (headers), and only From, To, Cc and Bcc are requested. Page text
  is read only after your right-click, or on sites you approved for copy capture.
- **No outside servers.** No analytics, remote code or backend. Data stays in the browser session and Google.
- **Untrusted input.** A sender can put anything in a signature. Treat parsed details as claims, not verified identity.
- To report a vulnerability privately, see [SECURITY.md](SECURITY.md).

---

## Troubleshooting

See [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md). The most common fix: reload the extension, then refresh Gmail.

---

## Testing

Install the browser for the integration tests once with `npx.cmd playwright install chromium` (or set `CHROME_BIN`
to a compatible Chromium). Then:

```powershell
npm.cmd run check
npm.cmd audit
npm.cmd audit signatures
```

`check` runs formatting, the unit tests, the build and the isolated Chromium tests. Tests never write to a real Google
account. Results by version are in [docs/TESTING.md](docs/TESTING.md).

---

## Project layout

| Path | Purpose |
|---|---|
| `worker.js` | Background worker: menu, queue, Google calls, review window. |
| `gmail.js` | Gmail page script: expanded messages, selection, signatures, click position. |
| `copy.js` | Optional copy-capture script for sites you approve. |
| `parse.js` | Header and signature parsing. |
| `dedupe.js` | Duplicate checks by phone, email, name and street address. |
| `google.js` | Gmail and People API requests. |
| `window-position.js` | Review window placement. |
| `panel.html`, `panel.js`, `panel.css` | Popup and review window. |
| `build.js` | Builds `dist` and the manifest. |
| `core.test.js`, `browser.js` | Unit and browser tests. |
| `docs/` | HTML guide (`index.html`, `chapters/`, published as GitHub Pages), [architecture](docs/ARCHITECTURE.md), [troubleshooting](docs/TROUBLESHOOTING.md), [testing](docs/TESTING.md), [research](docs/RESEARCH.md). |
| `tools/build-docs.mjs` | Builds the HTML guide from the Markdown files: `npm run docs`. |
| [CHANGELOG.md](CHANGELOG.md), [SECURITY.md](SECURITY.md), [CONTRIBUTING.md](CONTRIBUTING.md) | Project records. |
| [LICENSE](LICENSE), [CLA.md](CLA.md) | GPL-3.0 license and contributor agreement. |
| `.github/` | Issue and pull request templates. |

---

## License

Copyright (C) 2026 Flak (flakd).

FCC is free software: you can redistribute it and/or modify it under the terms of the
[GNU General Public License v3.0](LICENSE) as published by the Free Software Foundation. It comes with **no warranty**.
See [LICENSE](LICENSE) for the full terms.

Contributions are accepted under the Harmony [Contributor License Agreement](CLA.md), signed by ticking a box in the pull request. Contributors keep their copyright and grant
the maintainer the rights needed to keep maintaining FCC, including releasing future versions under other terms.
Releases already published under GPL-3.0 stay GPL-3.0.

Bundled third-party code keeps its own licenses, shipped in `dist/NOTICE.txt`: email-addresses (MIT) and
libphonenumber-js (MIT, with Apache-2.0 metadata from Google's libphonenumber).
