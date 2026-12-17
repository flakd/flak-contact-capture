import { entry } from "./dedupe.js";
import { participants, valid } from "./parse.js";
const people = "https://people.googleapis.com/v1/people";
export async function request(token, url, body, method = "POST") {
  const res = await fetch(url, {
    method: body ? method : "GET",
    redirect: "error",
    credentials: "omit",
    signal: AbortSignal.timeout(20000),
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    body: body && JSON.stringify(body),
  });
  if (!res.ok) {
    if (res.status === 401)
      await chrome.identity.removeCachedAuthToken({ token });
    const operation = url.includes(":createContact")
      ? "Create contact"
      : url.includes(":updateContact")
        ? "Update contact"
        : url.includes("gmail.googleapis.com")
          ? "Read Gmail"
          : "Read contacts";
    const reason =
      {
        400: "Check the submitted fields.",
        401: "Reconnect Google.",
        403: "Check Contacts and Gmail permissions.",
        429: "Quota reached. Try later.",
      }[res.status] || "Check your connection and Google account.";
    throw Error(
      operation + " failed (Google HTTP " + res.status + "). " + reason,
    );
  }
  return res.json();
}
export async function message(token, id) {
  if (!/^[0-9a-f]{10,20}$/i.test(id)) throw Error("Invalid message ID");
  const query =
    "?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Cc&metadataHeaders=Bcc";
  const data = await request(
    token,
    "https://gmail.googleapis.com/gmail/v1/users/me/messages/" + id + query,
  );
  if (data.labelIds?.some((x) => ["SPAM", "TRASH", "DRAFT"].includes(x)))
    return [];
  return participants(data.payload.headers);
}
// Enumerate once per short session window. Prefix search can miss existing contacts.
export async function index(token) {
  const keys = new Map();
  keys.contacts = [];
  let page = "";
  do {
    const data = await request(
      token,
      people +
        "/me/connections?personFields=emailAddresses,phoneNumbers,names,addresses&pageSize=1000&pageToken=" +
        encodeURIComponent(page),
    );
    for (const row of data.connections || []) {
      keys.contacts.push(entry(row));
      for (const e of row.emailAddresses || [])
        if (e.value) remember(keys, e.value.toLowerCase(), row.resourceName);
      for (const p of row.phoneNumbers || [])
        remember(keys, p.canonicalForm || p.value, row.resourceName);
    }
    page = data.nextPageToken;
  } while (page);
  return keys;
}
function numbers(row) {
  return [
    ["work", row.phone],
    ["mobile", row.mobile],
    ["workFax", row.fax],
  ]
    .filter(([, value]) => value)
    .map(([type, value]) => ({ type, value }));
}
export function person(row) {
  const {
    email,
    firstName,
    lastName,
    address,
    url,
    website2,
    company,
    title,
    department,
  } = row;
  const phones = numbers(row);
  if (
    (email && !valid(email)) ||
    (!email && !phones.length) ||
    phones.some((p) => !/^\+[1-9]\d{6,14}$/.test(p.value))
  )
    throw Error("Check email or international phone");
  if (url && !/^https?:\/\/[^\s]+$/i.test(url)) throw Error("Check website");
  if (website2 && !/^https?:\/\/[^\s]+$/i.test(website2))
    throw Error("Check second website");
  return {
    emailAddresses: email ? [{ value: email }] : undefined,
    names:
      firstName || lastName
        ? [
            {
              givenName: firstName || undefined,
              familyName: lastName || undefined,
            },
          ]
        : undefined,
    addresses: address
      ? [{ formattedValue: address, type: "work" }]
      : undefined,
    phoneNumbers: phones.length ? phones : undefined,
    urls: [url, website2].filter(Boolean).length
      ? [url, website2].filter(Boolean).map((value) => ({ value }))
      : undefined,
    organizations:
      company || title || department
        ? [
            {
              name: company || undefined,
              title: title || undefined,
              department: department || undefined,
            },
          ]
        : undefined,
  };
}
// force: the user chose "Save as new" after seeing a possible duplicate.
export async function create(token, row, keys, force = false) {
  if (
    !force &&
    (keys.has(row.email) ||
      (!row.email && numbers(row).some((n) => keys.has(n.value))))
  )
    return false;
  const result = await request(
    token,
    people +
      ":createContact?personFields=metadata,emailAddresses,names,addresses,phoneNumbers,urls,organizations&sources=READ_SOURCE_TYPE_CONTACT",
    person(row),
  );
  // A successful HTTP status alone does not identify a saved contact.
  const matches = row.email
    ? result.emailAddresses?.some((e) => e.value?.toLowerCase() === row.email)
    : result.phoneNumbers?.some((p) =>
        numbers(row).some((n) => n.value === (p.canonicalForm || p.value)),
      );
  if (!/^people\/[\w-]+$/.test(result.resourceName) || !matches)
    throw Error(
      "Google did not confirm the new contact. Check Google Contacts before retrying.",
    );
  if (row.email) remember(keys, row.email, result.resourceName);
  for (const n of numbers(row)) remember(keys, n.value, result.resourceName);
  keys.contacts?.push({ ...entry(result), resourceName: result.resourceName });
  return true;
}

function remember(keys, key, resource) {
  keys.set(key, keys.has(key) && keys.get(key) !== resource ? null : resource);
}

// Find one exact email match and add only absent fields without replacing saved data.
export async function findContactByEmail(token, email) {
  if (!valid(email)) throw Error("Check email before looking up a contact.");
  let pageToken = "";
  const matches = [];
  do {
    const query = new URLSearchParams({
      query: email,
      readMask:
        "metadata,emailAddresses,names,addresses,phoneNumbers,urls,organizations",
      pageSize: "30",
    });
    if (pageToken) query.set("pageToken", pageToken);
    const data = await request(
      token,
      "https://people.googleapis.com/v1/people:searchContacts?" + query,
    );
    for (const item of data.results || [])
      if (
        item.person?.emailAddresses?.some(
          (e) => e.value?.trim().toLowerCase() === email.trim().toLowerCase(),
        )
      )
        matches.push(item.person);
    pageToken = data.nextPageToken || "";
  } while (pageToken && matches.length < 2);
  if (matches.length > 1)
    throw Error("Multiple contacts match this email. No update was made.");
  return matches[0] || null;
}
export async function updateMissing(token, row, current, byEmail = true) {
  if (!current?.resourceName || !/^people\/[\w-]+$/.test(current.resourceName))
    throw Error("Contact lookup did not return a personal contact.");
  // byEmail: the contact was found by this email, so it must still carry it.
  const has = (current.emailAddresses || []).some(
    (e) => e.value?.trim().toLowerCase() === (row.email || "").toLowerCase(),
  );
  if (byEmail && !has)
    throw Error("Contact email changed. No update was made.");
  const candidate = person(row),
    patch = {};
  if (row.email && !has)
    patch.emailAddresses = [
      ...(current.emailAddresses || []).map(({ value, type }) => ({
        value,
        type,
      })),
      { value: row.email },
    ];
  for (const field of ["names", "addresses"])
    if (candidate[field] && !current[field]?.length)
      patch[field] = candidate[field];
  const existingUrls = current.urls || [];
  const additionalUrls = (candidate.urls || []).filter(
    (url) => !existingUrls.some((existing) => existing.value === url.value),
  );
  if (additionalUrls.length)
    patch.urls = [
      ...existingUrls.map(({ value, type, formattedType }) => ({
        value,
        type,
        formattedType,
      })),
      ...additionalUrls,
    ];
  const incomingOrganization = candidate.organizations?.[0];
  if (incomingOrganization) {
    const existingOrganizations = current.organizations || [];
    if (!existingOrganizations.length)
      patch.organizations = candidate.organizations;
    else {
      const [first, ...rest] = existingOrganizations;
      const fill = Object.fromEntries(
        Object.entries(incomingOrganization).filter(
          ([key, value]) => value && !first[key],
        ),
      );
      if (Object.keys(fill).length)
        patch.organizations = [{ ...first, ...fill }, ...rest];
    }
  }
  const existing = current.phoneNumbers || [],
    incoming = candidate.phoneNumbers || [];
  if (incoming.length) {
    const extra = incoming.filter(
      (n) => !existing.some((p) => (p.canonicalForm || p.value) === n.value),
    );
    if (extra.length) {
      if (
        existing.some(
          (p) =>
            p.metadata?.source?.type && p.metadata.source.type !== "CONTACT",
        )
      )
        throw Error(
          "Contact has managed phone values. No phone update was made.",
        );
      patch.phoneNumbers = [
        ...existing.map(({ value, type }) => ({ value, type })),
        ...extra,
      ];
    }
  }
  const fields = Object.keys(patch);
  if (!fields.length) return false;
  const source = current.metadata?.sources?.find((x) => x.type === "CONTACT");
  if (!source?.etag)
    throw Error("Missing contact version. No update was made.");
  patch.metadata = { sources: [source] };
  const result = await request(
    token,
    "https://people.googleapis.com/v1/" +
      current.resourceName +
      ":updateContact?updatePersonFields=" +
      fields.join(","),
    patch,
    "PATCH",
  );
  if (result.resourceName !== current.resourceName)
    throw Error(
      "Google did not confirm the contact update. Check Google Contacts before retrying.",
    );
  return true;
}
export async function fillMissing(token, row, keys) {
  const resource = keys.get(row.email);
  if (!resource) return false;
  return updateContact(token, row, resource);
}
// Fill empty fields of a contact chosen by resource name (phone match or the user's choice).
export async function updateContact(token, row, resource, byEmail = true) {
  if (!/^people\/[\w-]+$/.test(resource)) throw Error("Invalid contact.");
  const fields = [
    "metadata",
    "emailAddresses",
    "names",
    "addresses",
    "phoneNumbers",
    "urls",
    "organizations",
  ];
  const current = await request(
    token,
    "https://people.googleapis.com/v1/" +
      resource +
      "?personFields=" +
      fields.join(","),
  );
  current.resourceName ||= resource;
  return updateMissing(token, row, current, byEmail);
}
