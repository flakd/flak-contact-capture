# Contact Capture

A local Chrome Manifest V3 extension for capturing Gmail participants and selected contact details. Version 0.1.1 is a private test build.

## Try without connecting

1. Open chrome://extensions in Chrome. Turn on Developer mode and select Load unpacked.
2. Choose C:\dev\proj\gmail-contact-capture\dist. Pin Contact Capture. Check the extension ID is akcmmoiilandlkgnjbnfodloopdihpbg.
3. Paste the sample below in the popup and click Extract contacts. Review the name, phone, website and email. Clear the queue after testing.

    Jane Example  
    jane@example.org  
    +1 212 555 0100  
    https://example.org

You can also select text on an ordinary webpage and right-click Review in Contact Capture. The badge shows pending rows. Open the popup to inspect them. For passive copy capture, open the popup on a trusted site, choose Enable copy, grant that site and reload. Disable it from the same site. Copy capture reads selected text during trusted copy events in the top frame. It skips editable controls and does not poll the system clipboard. Restricted pages, embedded frames, images and programmatic clipboard writes may not work.

## Enable private Google access

1. Use a dedicated project in [Google Cloud](https://console.cloud.google.com/). Enable Gmail API and People API. Configure Google Auth Platform branding, audience and test users for your account. Keep the project in testing.
2. Declare https://www.googleapis.com/auth/gmail.metadata and https://www.googleapis.com/auth/contacts in Data Access. Gmail metadata is a restricted scope. Check verification requirements before any distribution.
3. Create a **Chrome Extension** OAuth client using item ID **akcmmoiilandlkgnjbnfodloopdihpbg**. This ID is derived from public.key. Keep that file stable. No private signing key or OAuth client secret is required.
4. Put only the public OAuth client ID ending in .apps.googleusercontent.com in client.txt beside package.json. Run npm.cmd run build. Reload the extension and Gmail.
5. Sign into Chrome with the same Google account as Gmail. Click Connect Google, review consent and check the displayed email. Start with auto-save off. Use a separate profile for each account. A Gmail tab signed into another mailbox can produce a 404 or mismatched data.

## Repeat a Gmail capture

Open the extension from the Gmail tab. If Gmail shows off, click Connect Google. Keep auto-save unchecked for testing. Expand a message and click Rescan Gmail to request the headers again, including after clearing the queue. Manual rescans only queue results for review. Matching emails merge into existing rows. The capture counter advances even when the row count stays the same. After an extension update, reload Gmail to replace the old content script.

## Daily use

- Expand a Gmail message after connecting. The extension requests From, To, Cc and Bcc from Google for the message ID. Collapsed messages and mailbox history are outside the scan. Spam, trash and drafts are skipped. Only Bcc values returned to your account are available. Your own address, mailing lists and automated senders can be included.
- Highlight a signature with the mouse inside Gmail to queue details for review. Include an email or phone. For a phone-only signature the extension tries the single From address. Check quoted or forwarded messages carefully. Multiple emails produce separate rows without assigning a shared name or phone. Parsing uses the first likely name, phone and HTTP(S) URL. Local numbers default to US. Edit company and job title manually.
- Exclude unwanted rows and edit fields before saving. Edits are temporary until Save. Closing the popup or changing settings can discard unsaved edits. Reopen it if capture occurs while it is open.
- Existing email matches are skipped by default. To enrich an existing contact, review the signature, check Fill empty fields and save. This fills only absent name, phone, website or organization groups for one matching contact. It does not replace an existing group.
- Auto-save creates **real** new contacts for subsequent Gmail participants and copied emails. Existing pending rows, highlights, paste and context menu captures remain for review. Disable copy on sensitive sites. A malicious page or sender can supply misleading contact details. Review mode is recommended.
- Pause stops Gmail and automatic writes. Per-site copy registrations stay active for review until disabled. Clearing the queue leaves Google contacts untouched. Session data and auto-save reset on browser restart or extension reload. Remove the extension and revoke its access in Google Account settings to disconnect completely.

## Development

Use Node 24 and npm. Run npm.cmd ci --ignore-scripts then npm.cmd run build. Load dist only. For browser tests install Chromium with npx.cmd playwright install chromium or set CHROME_BIN to a compatible Chromium executable. Run npm.cmd run check, npm.cmd audit and npm.cmd audit signatures. See [test notes](TESTING.md) and [research](RESEARCH.md).

The worker serializes state changes and Google writes. Gmail and optional copy scripts send events. The popup renders text through DOM properties. parse.js handles normalization and google.js owns the HTTP boundary. Third-party licenses ship in dist/NOTICE.txt.


