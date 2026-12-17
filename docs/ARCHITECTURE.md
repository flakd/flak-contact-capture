# Architecture

## Parts

| Part | Runs in | Job |
|---|---|---|
| [worker.js](../worker.js) | Background service worker | Context menu, review queue, Google calls, review window placement and reuse. All state changes and writes are serialized through one queue. |
| [gmail.js](../gmail.js) | Gmail tabs | Detects expanded messages, reports highlights, the right-click position, and on request the selection, marked signature or message ending with link addresses. |
| [copy.js](../copy.js) | Sites you approve | Reports trusted copy events and the right-click position. |
| [parse.js](../parse.js) | Worker | Parses address headers and signature text. |
| [dedupe.js](../dedupe.js) | Worker and popup | Matches captures to saved contacts by phone, email, name and street address. |
| [google.js](../google.js) | Worker | Gmail metadata, People API search, create and update. |
| [window-position.js](../window-position.js) | Worker | Keeps the review window beside the pointer and inside one screen. |
| [panel.js](../panel.js) | Popup and review window | Shows and edits the queue; renders all text through DOM properties. |

## Right-click capture flow

```
Right-click in Gmail
 ├─ gmail.js  contextmenu (trusted) ── capturePosition {x, y, screen} ──► worker stores it for this tab (30 s)
 └─ Chrome menu "Capture contact" ──► worker.onClicked
      ├─ queue: context capture
      │    ├─ ask gmail.js for captureTarget (falls back to a one-time activeTab script)
      │    │     returns: message IDs, selection + links, marked signature + links,
      │    │              or the message ending + link labels (no selection, no marked signature)
      │    ├─ Gmail API: From / To / Cc / Bcc for those IDs
      │    ├─ parse.signature(text, sender email, links)
      │    │     unmarked ending is kept only when the parsed name matches the sender
      │    └─ merge rows by email, save session state, notify the review window
      └─ review window: waits briefly for the click position, then
           reuse the stored window (move + focus) or create one; on refusal fall back to the
           Chrome window's screen, then to focus only
```

## Signature parsing

1. Find the first "Name | Title | ..." line anywhere in the text. Text above it is treated as message, not signature.
2. Emails: only from the signature block, excluding "This email was sent by" and unsubscribe footers. If several
   remain and one is the sender's, use the sender's.
3. Websites: links in the signature block, plain-text URLs in it, and link addresses whose visible text appears in
   it. Map and unsubscribe links are dropped.
4. Phones by label, address from labels, street lines or the mailing footer.
5. Without a pipe line, the name is the first name-like line; the title is the line below or above it.

## Saving

Before a batch, the worker loads every saved contact's emails, phones, name and addresses into a 60-second index
([dedupe.js](../dedupe.js)). For each reviewed row, `findMatch` returns:

- **same:** one contact with the same personal email, or the same phone or company mailbox with no conflicting name
  or personal email. The contact is fetched with its version and only empty fields are patched.
- **several / possible:** several strong matches, or only the name or street address matches. The row stays in review
  with the match attached; the user picks **Save as new** (create without the check) or **Add to this contact**.
- **none:** a new contact is created and Google's reply is checked.

Company mailboxes (info@, sales@, support@, no-reply@ and about 150 others) are treated like shared phones: a
different name means a different person. New and updated contacts are added to the index, so one batch cannot create
the same person twice. When exactly one contact was created or updated, the review window links straight to it.
