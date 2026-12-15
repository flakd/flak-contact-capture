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
    throw Error(
      "Google HTTP " + res.status + ". Check account, consent and quotas.",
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
  let page = "";
  do {
    const data = await request(
      token,
      people +
        "/me/connections?personFields=emailAddresses,phoneNumbers&pageSize=1000&pageToken=" +
        encodeURIComponent(page),
    );
    for (const row of data.connections || []) {
      for (const e of row.emailAddresses || [])
        if (e.value) remember(keys, e.value.toLowerCase(), row.resourceName);
      for (const p of row.phoneNumbers || [])
        remember(keys, p.canonicalForm || p.value, row.resourceName);
    }
    page = data.nextPageToken;
  } while (page);
  return keys;
}
export function person({ email, name, phone, url, company, title }) {
  if (
    (email && !valid(email)) ||
    (!email && !phone) ||
    (phone && !/^\+[1-9]\d{6,14}$/.test(phone))
  )
    throw Error("Check email or international phone");
  if (url && !/^https?:\/\/[^\s]+$/i.test(url)) throw Error("Check website");
  return {
    emailAddresses: email ? [{ value: email }] : undefined,
    names: name ? [{ unstructuredName: name }] : undefined,
    phoneNumbers: phone ? [{ value: phone }] : undefined,
    urls: url ? [{ value: url }] : undefined,
    organizations: company || title ? [{ name: company, title }] : undefined,
  };
}
export async function create(token, row, keys) {
  if (keys.has(row.email) || (!row.email && keys.has(row.phone))) return false;
  const result = await request(token, people + ":createContact", person(row));
  if (row.email) remember(keys, row.email, result.resourceName);
  if (row.phone) remember(keys, row.phone, result.resourceName);
  return true;
}

function remember(keys, key, resource) {
  keys.set(key, keys.has(key) && keys.get(key) !== resource ? null : resource);
}

// Only explicit review can fill empty fields. A fresh source etag protects concurrent changes.
export async function fillMissing(token, row, keys) {
  const resource = keys.get(row.email);
  if (!resource || !/^people\/[\w-]+$/.test(resource)) return false;
  const path = "https://people.googleapis.com/v1/" + resource;
  const fields = ["names", "phoneNumbers", "urls", "organizations"];
  const current = await request(
    token,
    path + "?personFields=metadata,emailAddresses," + fields.join(","),
  );
  if (
    !current.emailAddresses?.some((x) => x.value?.toLowerCase() === row.email)
  )
    throw Error("Contact changed. Review again.");
  const candidate = person(row);
  const missing = fields.filter(
    (key) => candidate[key] && !current[key]?.length,
  );
  if (!missing.length) return false;
  const source = current.metadata?.sources?.find((x) => x.type === "CONTACT");
  if (!source?.etag) throw Error("Missing contact version");
  const patch = { metadata: { sources: [source] } };
  for (const key of missing) patch[key] = candidate[key];
  await request(
    token,
    path + ":updateContact?updatePersonFields=" + missing.join(","),
    patch,
    "PATCH",
  );
  return true;
}
