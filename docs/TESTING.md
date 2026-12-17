# Verification and security notes

## Automated checks

Run npm.cmd run check with the browser configured as described in the [README](../README.md#testing). The 2026-12-15 Windows run used Node 24.22.3 and a locally installed Playwright Chromium build 1223 in an isolated profile.

- 35 Node tests exercise quoted and folded lists, groups, all four headers, international phone parsing, casing, ambiguous text, size bounds, malformed addresses, 10,000 repeated records, paging, duplicates, versioned updates, expired tokens and throttling.
- node --test --experimental-test-coverage measured 100% line and 92.56% branch coverage for parse.js and google.js together. This excludes the browser scripts and UI.
- browser.js loads a temporary copy, grants the Gmail fixture origin, replaces Google identity and HTTP calls in the test worker, and serves synthetic Gmail HTML. It verifies popup extraction, session retention, clearing, stale edits, four automatic creations, mouse selection, copy and duplicate suppression. The fixture grant bypasses the real Chrome permission dialog.
- npm.cmd audit reported zero known vulnerabilities. npm.cmd audit signatures verified seven registry signatures and five attestations. Neither check certifies the absence of vulnerabilities.

## Risk review

- Only the worker uses the OAuth token. Chrome manages token caching. Google Contacts write permission also confers deletion rights. This build has no contact deletion operation. Gmail metadata permission can expose headers beyond those requested. The worker requests four headers only.
- No external analytics, remote scripts, clipboard polling, service backend or embedded credentials. The public OAuth client ID is visible in the built manifest. Review rows live in session storage and the contact index lives in worker memory for up to 60 seconds. Page copies and headers can contain personal data. Do not enable copy on sensitive sites.
- Input is untrusted. The worker checks extension sender, source origin, registered copy script and message ID. Fields render as text. Do not trust signatures or display names as verified identity. Only use auto-save where unsolicited records are acceptable.
- Reads are paginated. Mutations are sequential. A network failure disables auto-save. Check Google before retrying after an ambiguous timeout. Concurrent external edits and delayed synchronization can still cause duplicates. Large batches may hit quota or service worker lifetime limits. The queue is capped at 500 contacts.
- First release limits include common ASCII email addresses, US local phone defaults, a 4,096-character selection and a 32,000-character header. DOM changes can break expansion detection. Highlighting without a phone or email is ignored. Other Contacts and directory profiles are outside the deduplication index.

## Live acceptance checklist — pending

1. Load the unpacked build into the tester profile. Check the extension ID and consent scopes. Keep auto-save off. Confirm the account shown in the popup.
2. Open a controlled Gmail thread. Compare expanded and collapsed messages, sent Bcc and received messages, plus reload and account switching. Confirm no contact changes in review mode.
3. Verify context menu, permission grant, copy, permission removal and restart behavior on an ordinary test webpage.
4. Only with authorization for live writes, create one disposable contact. Check the result directly in Google Contacts, repeat for duplicates, then test filling an empty field without changing populated fields.
5. Check consent revocation, quota recovery and large address books before considering wider use. Keep publishing disabled.

## Version 0.2.0

25 Node tests plus Chromium integration scenarios. The harness registers the production context-menu listener with an extra test-only reference in a temporary build, invokes it with synthetic menu arguments and checks the real extension window. It exercises a fresh session, selection with all requested fields, a Gmail-marked signature without selection, ignored quoted content, unrelated queue entries and explicit save payloads. The actual Chrome menu gesture, Google consent, real mailbox markup and live writes require separate verification. No test hooks ship in dist.

## Version 0.2.1

26 Node tests. The create fixture requires personFields and echoes the contact. Missing or mismatched confirmation fails. The browser test delays a simulated 403, checks visible progress and retained rows, and retries successfully. Actual Google writes are still unverified.

## Version 0.3.0

27 unit tests, isolated Chromium integration and npm audit passed. Tests now assert the createContact field mask requests names, addresses, phone numbers, URLs and organization title. Title extraction is tested against a common-role signature. Live account verification of the save path remains incomplete.

## Version 0.3.1

29 tests passed. Name-adjacent title tests cover keyword-free titles above or below the name.

## Version 0.3.2

31 tests passed. Added the user's Pooja Kumbhani signature as a regression fixture. Verified UAE +971 number normalization and linked mailto address extraction. Exclusion filters apply only to title inference.

## Version 0.3.3

33 unit tests and isolated Chromium tests passed. Exact email lookup, ambiguous-match rejection, Google contact version checks and adding a new phone while preserving the old phone and populated fields are tested. Live account recapture remains for user verification.

## Version 0.3.4

35 unit tests and isolated Chromium integration cover the Marko Pantic / Ivy Exec signature format, including pipe-separated name, job title, department and company, two linked websites, disclosure-table postal address, and missing-field updates that preserve existing data. The extension now exposes department and a second website in the review form and Google Contacts payload. Live account testing still requires verification in the connected Google account.

## Version 0.3.5

Parsing was checked against the exact strings Chromium returns for a Gmail-marked signature (innerText) and a highlighted message (getSelection), with and without a `--` line and message text above the signature. Both now give name, title, department, company, both websites and the postal address, and the sender email fallback is kept. Link addresses behind short link text are passed from Gmail. Unit tests cover these strings, display clamping and stale extension-context messaging. Isolated Chromium tests confirm a repeated right-click capture reuses, focuses and repositions the single review window. Live Gmail and Google account checks remain for the user.

## Version 0.3.8

Unit tests cover the duplicate rules: phone-only captures, colleagues behind one company phone, personal versus
company mailboxes, name-only and street-only matches, mailbox detection, and filling a contact found by phone with a
new email. A browser test checks that a same-name capture waits as a possible duplicate, links to the contact, and is
created after **Save as new**. Live Google checks remain for the user.

## Version 0.3.7

44 unit tests and isolated Chromium integration passed. A new test covers a highlighted address-only selection from a web page: it gives the street and city as the address, the phone as Telephone, and no name or title. Live check on the original web page remains for the user.

## Version 0.3.6

43 unit tests and isolated Chromium integration passed. A right-click without a selection now reads the end of the clicked message when Gmail has not marked a signature, and keeps it only when the parsed name matches the sender. Tests cover "Name | Company" sender display names, a long message with survey and referral links above the signature, and support or unsubscribe addresses in a mailing footer. The browser test checks that saving several contacts keeps the general Google Contacts link. Verified by the user in live Gmail on the Ivy Exec message: right-click without a selection filled every field. Opening the single saved contact directly still needs a live save to confirm.
