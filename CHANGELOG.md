# Changelog

All notable changes. Versions follow [Semantic Versioning](https://semver.org).

## [0.3.8] - 2026-12-17

### Added
- **Duplicate check on every field:** captures are matched to saved contacts by phone, email, name and street
  address, not only email. Contacts found by phone are now updated too.
- **Colleagues stay separate:** the same company phone or a company mailbox (info@, sales@, support@, no-reply@ and
  many more) with a different name or personal email creates a new contact.
- **Possible duplicate choice:** a name-only or address-only match, or several matches, stays in review with a link to
  the contact and the choice **Save as new** or **Add to this contact**.

## [0.3.7] - 2026-12-17

### Fixed
- A highlighted address such as "45 Crossways Park Drive / Woodbury, NY / phone" fills Address and Telephone only. City lines are no longer read as a name, street lines as a job title, and phone numbers are kept out of the address.

## [0.3.6] - 2026-12-16

### Added
- **Open saved contact**: after saving exactly one contact, the link in the window opens that contact in Google Contacts.
- Signatures from other mail programs are read from the end of the clicked message when nothing is highlighted, and kept only when the name matches the sender.

### Fixed
- Sender display names such as "Marko Pantic | Ivy Exec" give the right first name, last name and company.
- Email addresses in mailing footers (support, unsubscribe) no longer stop a signature from being used.
- Survey, referral and other links above the signature are no longer saved as websites.

### Changed
- Documentation reorganized: README, changelog, security policy, contributing notes, architecture and troubleshooting guides. Test and research notes moved to `docs/`.

## [0.3.5] - 2026-12-16

### Added
- The review window opens beside the click on Gmail and approved sites, otherwise on the Chrome window's screen.
- Repeated captures reuse, move and refresh one review window instead of opening new ones.
- Links whose text hides the address (for example "LinkedIn") are saved by their real address.

### Fixed
- Signature title, department and company are found when a `--` line or message text sits above the signature.
- Plain-text second websites, such as a LinkedIn address, are kept.
- Gmail tabs left open after an extension reload no longer log "Extension context invalidated" errors.

### Changed
- Renamed to Flak Contact Capture.

## [0.3.4] - 2026-12-16

### Added
- Department and a second website in the review form and in Google Contacts.
- "Name | Title | Department | Company" signature lines, linked websites and "This email was sent by" addresses.

## [0.3.3] - 2026-12-16

### Added
- Saving a contact that already exists fills only its empty fields and adds new phone numbers and websites.
- Contacts matching one email more than once are left unchanged and reported.

## [0.3.2] - 2026-12-16

### Fixed
- The p: label means telephone. International numbers and linked email addresses are recognized.

## [0.3.1] - 2026-12-16

### Added
- Job titles are found on the line above or below the name, even without a role keyword.

## [0.3.0] - 2026-12-16

### Fixed
- Contact field masks for Google saves; common job titles are recognized and Google's save reply is checked.

## [0.2.1] - 2026-12-16

### Added
- Save progress and errors appear beside the button; rows stay queued after a failed save.

## [0.2.0] - 2026-12-15

### Added
- **Capture contact** opens a review window and maps structured fields to Google Contacts.

## [0.1.1] - 2026-12-15

### Fixed
- Gmail messages can be captured again, including when Gmail reuses a message container.

## [0.1.0] - 2026-12-15

First private build.

### Added
- Gmail header collection, selected-text and copy capture, review queue and Google Contacts saving.
