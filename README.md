# Flak Contact Capture

A local Chrome Manifest V3 extension for capturing Gmail participants and selected contact details. Version 0.3.5 is a private test build.

## Right-click capture

After an update, reload Flak Contact Capture at chrome://extensions and refresh already-open Gmail tabs once. Open a Gmail message and right-click inside its expanded body. Choose **Capture contact** from Chrome's menu. If Gmail shows its own menu, try a blank part of the message body. The extension opens a separate review window immediately, next to the pointer on Gmail and copy-enabled sites, or on the same display as the Chrome window elsewhere, and requests Google authorization when required. No toolbar, manual Connect or Rescan step is normally needed. A successful Gmail capture also resumes automatic header collection for the browser session. Review the displayed destination account before saving.

Repeated right-click captures reuse that one review window. It is moved beside the new click, brought to the front and refreshed with the queue, so no extra windows open and the first one is never closed. Close it any time; the next capture opens a fresh one.

After you reload the extension, Gmail tabs that were already open keep a disconnected copy of the old page script. It now stays silent instead of logging `Extension context invalidated` errors, but pointer placement and automatic header collection only work again after you refresh those tabs.

The window shows participants for the clicked message. If the click cannot be tied to one message, it uses the expanded messages. Chrome may ask for consent on first use or when authorization expires. A manual capture queues results for review. Clicking Save writes the displayed contacts only. Existing automatic collection and auto-save settings still apply independently to message-open events.

For signature details, highlight the signature first (extra lines above it, such as `--` or message text, are fine), or let the extension recognize one visible Gmail-marked signature outside quoted replies. A signature lacking an email can use a single sender. An automatically detected signature with a conflicting address is ignored. Signatures created in other clients often lack Gmail markup. Highlight them manually. On another webpage select the relevant text before right-clicking, or right-click an email link.

Review first and last names, postal address, telephone, mobile, fax, email, job title, department, company, website and a second website such as LinkedIn. Phone labels such as p:, t:, m:, c:, cell and fax determine the type. The label p: maps to telephone. Unlabeled numbers default to telephone. Only the first number of each type is retained. Names and postal lines are heuristic, particularly for compound names and international addresses. Use international numbers with a leading plus when editing. No geocoding or remote signature parsing is used.

## Try without connecting

1. Open chrome://extensions in Chrome. Turn on Developer mode and select Load unpacked.
2. Choose the dist folder inside this project. Pin Flak Contact Capture. Check the extension ID is akcmmoiilandlkgnjbnfodloopdihpbg.
3. Paste the sample below in the popup and click Extract contacts. Review the name, phone, website and email. Clear the queue after testing.

   Jane Example  
   jane@example.org  
   +1 212 555 0100  
   https://example.org

You can also select text on an ordinary webpage and right-click Capture contact. The review window opens automatically. For passive copy capture, open the popup on a trusted site, choose Enable copy, grant that site and reload. Disable it from the same site. Copy capture reads selected text during trusted copy events in the top frame. It skips editable controls and does not poll the system clipboard. Restricted pages, embedded frames, images and programmatic clipboard writes may not work.

## Enable private Google access

1. Use a dedicated project in [Google Cloud](https://console.cloud.google.com/). Enable Gmail API and People API. Configure Google Auth Platform branding, audience and test users for your account. Keep the project in testing.
2. Declare https://www.googleapis.com/auth/gmail.metadata and https://www.googleapis.com/auth/contacts in Data Access. Gmail metadata is a restricted scope. Check verification requirements before any distribution.
3. Create a **Chrome Extension** OAuth client using item ID **akcmmoiilandlkgnjbnfodloopdihpbg**. This ID is derived from public.key. Keep that file stable. No private signing key or OAuth client secret is required.
4. Put only the public OAuth client ID ending in .apps.googleusercontent.com in client.txt beside package.json. Run npm.cmd run build. Reload the extension and Gmail.
5. Sign into Chrome with the same Google account as Gmail. Click Connect Google, review consent and check the displayed email. Start with automatic contact creation off while testing. This setting controls new Gmail contacts only and does not disable saving a contact you explicitly review. Use a separate profile for each account. A Gmail tab signed into another mailbox can produce a 404 or mismatched data.

## Repeat a Gmail capture

Open the extension from the Gmail tab. If Gmail shows off, click Connect Google. Keep auto-save unchecked for testing. Expand a message and click Rescan Gmail to request the headers again, including after clearing the queue. Manual rescans only queue results for review. Right-click capture opens a scoped review window. Saving writes the reviewed fields through Google People API and shows the account and results. Matching emails merge into existing rows. The capture counter advances even when the row count stays the same. After an extension update, reload Gmail to replace the old content script.

## Save feedback

Save shows progress and the result immediately above the button. Check the account and Created / Updated / Skipped counts. A skipped match already exists. On failure, review the remaining rows and error before retrying. If confirmation is uncertain, check Google Contacts first. Reloading the extension clears pending rows.

## Daily use

- Expand a Gmail message after connecting. The extension requests From, To, Cc and Bcc from Google for the message ID. Collapsed messages and mailbox history are outside the scan. Spam, trash and drafts are skipped. Only Bcc values returned to your account are available. Your own address, mailing lists and automated senders can be included.
- Highlight a signature with the mouse inside Gmail to queue details for review. Include an email or phone. For a phone-only signature the extension tries the single From address. Check quoted or forwarded messages carefully. Multiple emails produce separate rows without assigning a shared name or phone. Parsing uses labeled phone types and normalizes bare website domains. Local numbers default to US. For titles, exclusions for email, phone and website lines apply only to title inference. Those fields are extracted separately. The parser recognizes common titles and checks the line directly below a name, even when the title has no role keywords. When the title is above the name, it checks the preceding line. It skips email, phone, website and labeled contact lines. Verify inferred titles before saving.
- Exclude unwanted rows and edit fields before saving. Edits are temporary until Save. Closing the popup or changing settings can discard unsaved edits. Reopen it if capture occurs while it is open.
- When you click Save, an exact email match is looked up in Google Contacts. If one contact matches, only missing fields are added. Existing populated fields are preserved. Missing phone numbers are added while keeping current numbers. Additional websites are appended, and missing title, department or company details are added to the existing organization record. Google confirms the exact record and its version before the update. Multiple contacts matching one email are left unchanged and reported for review. Auto-save remains limited to creating new contacts.
- Auto-save creates **real** new contacts for subsequent Gmail participants and copied emails. Existing pending rows, highlights, paste and context menu captures remain for review. Disable copy on sensitive sites. A malicious page or sender can supply misleading contact details. Review mode is recommended.
- Pause stops Gmail and automatic writes. Per-site copy registrations stay active for review until disabled. Clearing the queue leaves Google contacts untouched. Session data and auto-save reset on browser restart or extension reload. Remove the extension and revoke its access in Google Account settings to disconnect completely.

## Development

Use Node 24 and npm. Run npm.cmd ci --ignore-scripts then npm.cmd run build. Load dist only. For browser tests install Chromium with npx.cmd playwright install chromium or set CHROME_BIN to a compatible Chromium executable. Run npm.cmd run check, npm.cmd audit and npm.cmd audit signatures. See [test notes](TESTING.md) and [research](RESEARCH.md).

The worker serializes state changes and Google writes. Gmail and optional copy scripts send events. The popup renders text through DOM properties. parse.js handles normalization and google.js owns the HTTP boundary. Third-party licenses ship in dist/NOTICE.txt.
