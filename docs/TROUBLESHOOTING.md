# Troubleshooting

Start here. The most common fix: reload the extension at `chrome://extensions`, then refresh every Gmail tab.

## Loading

**"Manifest file is missing or unreadable"** - you chose the project folder. Choose its **`dist`** folder.

**The extension ID is not akcmmoiilandlkgnjbnfodloopdihpbg** - `public.key` was changed or a different folder was
loaded. Google sign-in only works with that ID.

**"Preview only. Configure client.txt and rebuild."** - follow [Set up Google access](../README.md#set-up-google-access).

## Capturing

**"Uncaught Error: Extension context invalidated" in an old build** - the Gmail tab was open before the extension
was reloaded. Refresh the tab. Version 0.3.5 and later stay silent, but still need the refresh to work.

**Only name and company are filled, from the sender line** - the signature was not used. Refresh Gmail and try
again. If it still fails, highlight the signature from the name down through the address, then right-click.

**"Right-click inside an expanded Gmail message."** - open the message so its body shows, then right-click inside it.

**Gmail shows its own menu** - right-click a blank part of the message body.

**A website or email is missing or wrong** - only links inside the signature block are used. Edit the field before
saving.

## Review window

**It opens in a corner instead of beside the pointer** - on sites without copy capture the click position is not
available, so it opens on the Chrome window's screen. On Gmail, refresh the tab.

**A capture did not appear** - the window refreshes after each capture; scroll down or check the status line.

## Saving

**"Account changed. Connect again."** - Chrome is signed in to a different Google account than before. Use a
separate Chrome profile per account.

**Already present** - a matching contact exists and had no empty fields to fill.

**Possible duplicate** - only the name or street address matched, or several contacts matched. Open the linked
contact, then pick **Save as new** or **Add to this contact** and save again. **Skip for now** leaves it in review.

**Can't find a saved contact that has no name or email** - search Google Contacts for the phone number (digits
only, for example `5165362800`). Contacts with no name are listed under their phone number.

**"Google did not confirm..."** - check Google Contacts before retrying, to avoid a duplicate.

**Google HTTP 403 or 404** - check the OAuth client, test users and enabled APIs in Google Cloud, and that Gmail is
signed in to the same account as Chrome.

## Still stuck?

Note the extension version, Chrome version, the steps and the status message, remove personal details, and report it
as described in [CONTRIBUTING.md](../CONTRIBUTING.md).
