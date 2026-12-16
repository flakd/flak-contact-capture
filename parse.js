import addresses from "email-addresses";
import { findPhoneNumbersInText } from "libphonenumber-js/min";
const pattern =
  /(?<![\p{L}\p{N}._%+@-])[\w.!#$%&'*+/=?^`{|}~-]{1,64}@(?:[\w-]+\.)+[a-z]{2,63}(?![\p{L}\p{N}_@-]|\.[\w-])/giu;
export function valid(email) {
  return (
    typeof email === "string" &&
    email.length <= 254 &&
    email.match(pattern)?.[0] === email &&
    !email.includes("..") &&
    !email.startsWith(".") &&
    !email.includes(".@") &&
    email
      .split("@")[1]
      .split(".")
      .every((x) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(x))
  );
}
const clean = (s) =>
  (s || "")
    .replace(/[\u0000-\u001f\u202a-\u202e]/g, " ")
    .trim()
    .slice(0, 120);
export function participants(headers) {
  const found = [];
  for (const { name, value } of headers) {
    if (!/^(from|to|cc|bcc)$/i.test(name)) continue;
    if (value.length > 32000) throw Error("Oversized header");
    const list = addresses.parseAddressList({
      input: value,
      rfc6532: true,
      simple: true,
    });
    const entries = list?.flatMap((x) => x.addresses || [x]) || [];
    if (!list && value.includes("@"))
      throw Error("Unrecognized address header");
    for (const x of entries) {
      if (!valid(x.address)) throw Error("Unsupported email format");
      found.push({
        email: x.address.toLowerCase(),
        ...splitName(clean(x.name)),
        source: name.toLowerCase(),
      });
    }
  }
  return merge([], found);
}
export function signature(text, fallbackEmail = "") {
  if (typeof text !== "string" || text.length > 4096)
    throw Error("Select up to 4096 characters");
  const emails = [
    ...new Set(
      (text.match(pattern) || []).filter(valid).map((x) => x.toLowerCase()),
    ),
  ];
  if (emails.length > 1)
    return emails.map((email) => ({ email, source: "selection" }));
  const phones = {};
  for (const match of findPhoneNumbersInText(text, "US")) {
    const prefix = text.slice(Math.max(0, match.startsAt - 24), match.startsAt);
    const label =
      prefix.match(
        /\b(mobile|mob|cell(?:ular)?|m|c|fax|facsimile|f|tel(?:ephone)?|phone|office|direct|t|p)\s*[.:\-]?\s*$/i,
      )?.[1] || "";
    const key = /^f/i.test(label)
      ? "fax"
      : /^[mc]/i.test(label)
        ? "mobile"
        : "phone";
    phones[key] ??= match.number.number;
  }
  if (!emails.length && !Object.keys(phones).length && !fallbackEmail)
    return [];
  const lines = text
    .split(/\r?\n|\s+\|\s+/)
    .map(clean)
    .filter(Boolean);
  const first = lines
    .find(
      (x) =>
        !/^(regards|best( regards)?|thanks|sincerely|cheers|thank you),?$/i.test(
          x,
        ),
    )
    ?.replace(/^(?:name\s*:\s*|(?:Dr|Mr|Mrs|Ms)\.?\s+)/i, "");
  const ignored = new Set([
    "director",
    "manager",
    "president",
    "vice",
    "chief",
    "officer",
    "engineer",
    "consultant",
    "specialist",
    "coordinator",
    "founder",
    "owner",
    "partner",
    "sales",
    "marketing",
    "business",
    "development",
    "strategic",
    "account",
    "senior",
    "junior",
    "lead",
    "head",
    "global",
    "regional",
    "executive",
    "representative",
    "customer",
    "principal",
    "data",
    "science",
    "success",
    "technology",
    "product",
    "operations",
    "architect",
    "analyst",
    "principal",
    "data",
    "science",
  ]);
  const looksLikeName = (value) => {
    const parts = value.replace(/,$/, "").split(/\s+/);
    if (parts.some((word) => !/^\p{Lu}/u.test(word))) return false;
    return (
      parts.length >= 2 &&
      parts.length <= 4 &&
      parts.every((word) => {
        const normalized = word.replace(/[^\p{L}]/gu, "").toLocaleLowerCase();
        return (
          normalized.length > 1 &&
          !ignored.has(normalized) &&
          /^\p{Lu}/u.test(word)
        );
      })
    );
  };
  const candidateNameIndex = lines.findIndex(
    (line) =>
      !/(?:^|\s)(?:https?:|www\.)|@/.test(line) &&
      looksLikeName(
        line.replace(/^(?:name\s*:\s*|(?:Dr|Mr|Mrs|Ms)\.?\s+)/i, ""),
      ),
  );
  const name =
    candidateNameIndex >= 0
      ? lines[candidateNameIndex].replace(
          /^(?:name\s*:\s*|(?:Dr|Mr|Mrs|Ms)\.?\s+)/i,
          "",
        )
      : first && looksLikeName(first)
        ? first
        : "";
  const nextLine =
    candidateNameIndex >= 0 ? lines[candidateNameIndex + 1] || "" : "";
  const commonTitle = (line) =>
    /\b(director|manager|president|vice president|chief|officer|engineer|consultant|specialist|coordinator|founder|owner|partner|sales|marketing|business development|strategic|account executive|customer success|architect|analyst|operations|representative)\b/i.test(
      line,
    );
  const titleCandidate = (line) =>
    line.length < 120 &&
    !looksLikeName(line) &&
    !/^(?:email|e-mail|phone|telephone|tel|mobile|cell|fax|website|address|linkedin)\s*:/i.test(
      line,
    ) &&
    !/@|(?:https?:|www\.)/i.test(line) &&
    !findPhoneNumbersInText(line, "US").length;
  const beforeName =
    candidateNameIndex > 0 ? lines[candidateNameIndex - 1] : "";
  const title =
    nextLine && titleCandidate(nextLine)
      ? nextLine
      : beforeName && titleCandidate(beforeName)
        ? beforeName
        : lines.find((line) => commonTitle(line) && line.length < 120) || "";
  const website = text
    .replace(pattern, " ")
    .match(
      /(?:https?:\/\/|www\.)[^\s<>"]{1,300}|(?<![@\w.-])(?:[a-z0-9-]+\.)+[a-z]{2,24}(?:\/[^\s<>"]*)?/i,
    )?.[0]
    ?.replace(/[.,;)]+$/, "");
  const url =
    website && !/^https?:/i.test(website) ? "https://" + website : website;
  const address = postal(lines);
  if (
    !emails.length &&
    !Object.keys(phones).length &&
    !address &&
    !url &&
    !name
  )
    return [];
  return [
    {
      email: emails[0] || fallbackEmail,
      ...phones,
      ...splitName(name),
      title,
      address,
      url,
      source: "selection",
    },
  ];
}

// Prefer explicit labels. Preserve postal lines together without sending text to a geocoder.
function postal(lines) {
  const start = lines.findIndex((x) =>
    /^(?:(?:office |mailing |business )?address\s*:|p\.?\s*o\.?\s+box\s+\d+|\d+[\w-]*\s+.+\b(?:st(?:reet)?|ave(?:nue)?|rd|road|blvd|boulevard|ln|lane|dr(?:ive)?|pl(?:ace)?|way|pkwy|parkway|hwy|highway|ct|court|square|plaza|terrace|broadway)\b)/i.test(
      x,
    ),
  );
  if (start < 0) return "";
  const parts = [
    lines[start].replace(
      /^(?:(?:office |mailing |business )?address\s*:\s*)/i,
      "",
    ),
  ];
  for (const line of lines.slice(start + 1, start + 4)) {
    if (
      !parts[0] ||
      /^(?:suite|ste\.?|floor|fl\.?|unit|apt|#|USA$|United States|Canada$|UK$)|^\d+(?:st|nd|rd|th) floor|^[\p{L} .'-]+,\s*[\p{L} .'-]+(?:\s+\d{4,6})?|^[\p{L} .'-]+\s+[A-Z]{2}\s+\d{5}/iu.test(
        line,
      )
    ) {
      if (!parts[0]) parts[0] = line;
      else parts.push(line);
    } else break;
  }
  return parts.join(", ");
}
function splitName(name) {
  const comma = name.match(/^([^,]+),\s*(.+)$/);
  const tokens = name.split(/\s+/);
  const lastName = comma ? comma[1] : tokens.length > 1 ? tokens.pop() : "";
  return { firstName: comma ? comma[2] : tokens.join(" "), lastName };
}
export function contactKey(row) {
  return row.email || row.phone || row.mobile || row.fax;
}
export function merge(old, items) {
  const rows = new Map();
  for (const item of [...old, ...items]) {
    const key = contactKey(item);
    const prev = rows.get(key) || {};
    rows.set(key, {
      ...prev,
      ...Object.fromEntries(Object.entries(item).filter(([, v]) => v)),
    });
  }
  if (rows.size > 500) throw Error("Review or clear queue first (500 limit)");
  return [...rows.values()];
}
