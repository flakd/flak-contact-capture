# Security policy

Flak Contact Capture reads Gmail headers and page text you select, and writes to Google Contacts, so security
problems matter. Thank you for reporting them responsibly.

## Report a vulnerability

**Do not open a public issue.** Use GitHub's private reporting:
[Report a vulnerability](https://github.com/flakd/flak-contact-capture/security/advisories/new).

Include: what an attacker can do, the steps, the Chrome version, and the extension version (shown at
`chrome://extensions`).

## Supported versions

Only the latest build gets security fixes.

## How it is built to be safe

| Risk | What the extension does |
|---|---|
| Unwanted contact writes | Manual captures are only queued. Auto-save is off by default, creates new contacts only, and resets on browser restart or extension reload. |
| Duplicate contacts | Every row is checked by phone, email, name and street address. Shared phones and company mailboxes need a matching name; name-only or address-only matches wait for your choice. |
| Overwriting good data | Matching contacts only gain empty fields. Google's contact version is checked before each update; several matches are left alone. |
| A misleading signature or sender | Fields are shown as text for review. Unmarked signatures are used only when the name matches the sender. Footer and quoted content is skipped. |
| Messages from web pages | The worker checks the sending extension, page origin, approved copy registration and message ID. Click positions are checked for range, age and tab. |
| Broad Gmail access | Gmail access is metadata only, and only From, To, Cc and Bcc are requested. |
| Reading pages | Page text is read only after your right-click, or on sites you approved for copy capture. The clipboard itself is never read. |
| Token exposure | Only the background worker uses the Google token; Chrome stores and refreshes it. |
| Outside services | No analytics, remote code or backend. Third-party libraries are bundled and listed in `dist/NOTICE.txt`. |
| Stale page scripts after a reload | They stop sending messages and fail silently until the tab is refreshed. |

## Known limits

- The Google Contacts permission also allows deleting contacts. This extension has no delete operation.
- Gmail page structure is undocumented and can change, which may stop message detection.
- Concurrent edits elsewhere or slow Google sync can still produce a duplicate contact.
