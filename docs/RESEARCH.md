# Implementation research · 2026-12-15

Searched GitHub, Chrome Web Store, Google Workspace Marketplace, npm, and vendor references for Gmail sender contacts, recipient extraction including Cc/Bcc, message identifiers, signature parsing and save-to-contacts extensions. This is a bounded public search. Private projects, unindexed repositories and paid product internals were outside review.

| Candidate | Decision |
| --- | --- |
| [Save to Google Contact](https://github.com/fxnoob/save-to-google-contact) | Similar web capture. No application code copied. |
| [Gmail Sender Contact Manager](https://github.com/vinay-google/gmail-sender-contact-manager) | Sender-oriented Workspace add-on. Different deployment model. |
| [Gmail.js](https://github.com/KartikTalwar/gmail.js) and [InboxSDK](https://github.com/InboxSDK/InboxSDK) | Broad Gmail integration frameworks. A small DOM observer and official metadata endpoint cover the required path. |
| [Gmail message link](https://github.com/yohei-washizaki/gmail-message-link) | Message ID reference. Gmail DOM attributes remain undocumented and may change. |
| [Email signature parser](https://github.com/yardrail/email-signature-parser) | Search candidate. Compatibility and licensing unverified. |
| [Contact Clipper](https://chromewebstore.google.com/detail/aoakbhhjpeapnmddjongmlihdindnnio), [Contact Scout](https://chromewebstore.google.com/detail/lchiinknigmjngohddiebbbcppfambfn), [Email Signature Parser](https://chromewebstore.google.com/detail/ppfaojnpnmfpdmhiefkljpbceaplogkn) | Product comparisons only. No proprietary code bundled. |
| [email-addresses](https://www.npmjs.com/package/email-addresses) | Reused 5.0.0 for header lists, groups and quoted display names. |
| [libphonenumber-js](https://www.npmjs.com/package/libphonenumber-js) | Reused 1.13.18 with min metadata for international phone extraction. |

API references include [Chrome identity](https://developer.chrome.com/docs/extensions/reference/api/identity), [Gmail messages.get](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/get), [People connections](https://developers.google.com/people/api/rest/v1/people.connections/list), [createContact](https://developers.google.com/people/api/rest/v1/people/createContact) and [updateContact](https://developers.google.com/people/api/rest/v1/people/updateContact).

