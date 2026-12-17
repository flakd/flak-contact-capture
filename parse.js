import { isGeneric, nameKey } from "./dedupe.js";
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
      // Display names like "Marko Pantic | Ivy Exec" carry the company too.
      const [person, ...rest] = clean(x.name)
        .split(/\s+\|\s+/)
        .map((part) => part.trim());
      found.push({
        email: x.address.toLowerCase(),
        ...splitName(person || ""),
        ...(rest.length === 1 && rest[0] ? { company: rest[0] } : {}),
        source: name.toLowerCase(),
      });
    }
  }
  return merge([], found);
}
export function signature(text, fallbackEmail = "", hrefs = []) {
  // Links may be plain hrefs or { href, label } from the visible link text.
  const linkItems = (Array.isArray(hrefs) ? hrefs : [])
    .map((x) => (typeof x === "string" ? { href: x, label: "" } : x))
    .filter(
      (x) =>
        typeof x?.href === "string" &&
        /^https?:\/\//i.test(x.href) &&
        !/unsubscribe|google\.[^/]+\/maps\//i.test(x.href) &&
        !/unsubscribe|^here$/i.test((x.label || "").trim()),
    )
    .slice(0, 20)
    .map((x) => ({ href: x.href.slice(0, 300), label: String(x.label || "") }));
  if (typeof text !== "string" || text.length > 4096)
    throw Error("Select up to 4096 characters");
  const rawText = text;
  const signatureLinks = rawText.split(
    /this email was sent by|unsubscribe/i,
  )[0];
  const links = extractLinks(signatureLinks).filter(
    (x) => !/google\.[^/]+\/maps\//i.test(x.value),
  );
  text = normalizeSignature(rawText);
  // When a "Name | Title" line exists, emails in the message above it (such as
  // "sent exclusively to you@...") are not the signer's and must not split rows.
  const pipeStart = rawText.search(
    /^[\s*_]*\p{Lu}[\p{L}'.-]+(?:\s+\p{Lu}[\p{L}'.-]+){1,3}\s*\|/mu,
  );
  // Mailing footers ("This email was sent by", unsubscribe, support links)
  // are not the signer's contact details.
  const emailRaw = (pipeStart > 0 ? rawText.slice(pipeStart) : rawText).split(
    /this email was sent by|unsubscribe/i,
  )[0];
  const emailText = pipeStart > 0 ? normalizeSignature(emailRaw) : text;
  const emails = [
    ...new Set(
      [...(emailRaw.match(pattern) || []), ...(emailText.match(pattern) || [])]
        .filter(valid)
        .map((x) => x.toLowerCase()),
    ),
  ];
  // Several addresses but one is the known sender: that one is the signer.
  if (emails.length > 1 && fallbackEmail && emails.includes(fallbackEmail))
    emails.splice(0, emails.length, fallbackEmail);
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
  const lines = text
    .split(/\r?\n/)
    .map((line) => clean(line.replace(/^\s*\|+|\|+\s*$/g, "")))
    .filter((line) => !/^[-|\s]+$/.test(line))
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
    // "Woodbury, NY" is a city line, not a name.
    if (/,./.test(value.replace(/,$/, ""))) return false;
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
  // Gmail innerText and selections can place "--" or message text above the
  // signature, so look for the first "Name | Title | ..." line anywhere.
  const pipeLine =
    rawText
      .split(/\r?\n/)
      .map((line) =>
        line
          .replace(/<[^>]*>/g, " ")
          .replace(/&nbsp;|&#160;/gi, " ")
          .replace(/&amp;/gi, "&")
          .replace(/\*+/g, "")
          .replace(/\\+$/, "")
          .trim(),
      )
      .find((line) => {
        const parts = line.split("|").map((x) => x.trim());
        return (
          parts.length >= 2 &&
          !/(?:https?:|www\.)|@/i.test(parts[0]) &&
          looksLikeName(parts[0])
        );
      }) || "";
  // Text above "Name | Title" belongs to the message, not the signature.
  const region = pipeLine
    ? rawText.slice(Math.max(0, rawText.indexOf(pipeLine.split("|")[0].trim())))
    : rawText;
  const regionText = normalizeSignature(
    region.split(/this email was sent by|unsubscribe/i)[0],
  );
  const extraLinks = linkItems
    .filter(
      (x) =>
        !pipeLine ||
        !x.label.trim() ||
        regionText.includes(x.label.trim()) ||
        regionText.includes(x.href),
    )
    .map((x) => x.href);
  const pipeParts = pipeLine
    ? pipeLine.split("|").map((x) => x.replace(/\*+/g, "").trim())
    : [];
  const candidateNameIndex = lines.findIndex(
    (line) =>
      !/(?:^|\s)(?:https?:|www\.)|@/.test(line) &&
      looksLikeName(
        line.replace(/^(?:name\s*:\s*|(?:Dr|Mr|Mrs|Ms)\.?\s+)/i, ""),
      ),
  );
  const name =
    pipeParts.length >= 2
      ? pipeParts[0]
      : candidateNameIndex >= 0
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
    !postal([line]) &&
    !findPhoneNumbersInText(line, "US").length;
  const beforeName =
    candidateNameIndex > 0 ? lines[candidateNameIndex - 1] : "";
  const title =
    pipeParts.length >= 2
      ? pipeParts[1]
      : nextLine && titleCandidate(nextLine)
        ? nextLine
        : beforeName && titleCandidate(beforeName)
          ? beforeName
          : lines.find((line) => commonTitle(line) && line.length < 120) || "";
  const department = pipeParts.length >= 4 ? pipeParts[2] : "";
  const company = pipeParts.length >= 4 ? pipeParts[3].replace(/\*$/, "") : "";
  // Plain-text URLs matter because Gmail innerText and selections drop markup.
  const plainUrls = (
    regionText.replace(pattern, " ").match(/https?:\/\/[^\s<>"|]{1,300}/gi) ||
    []
  )
    .map((x) => x.replace(/[.,;)]+$/, ""))
    .filter((x) => !/google\.[^/]+\/maps\//i.test(x));
  const urls = [
    ...new Set([
      ...links
        .filter((x) => x.type === "url")
        .filter(
          (x) =>
            !pipeLine ||
            regionText.includes(x.label) ||
            regionText.includes(x.value),
        )
        .map((x) => x.value.replace(/&amp;/gi, "&")),
      ...plainUrls,
      ...extraLinks.filter((x) => !/google\.[^/]+\/maps\//i.test(x)),
    ]),
  ];
  const website =
    urls[0] ||
    text
      .replace(pattern, " ")
      .match(
        /(?:https?:\/\/|www\.)[^\s<>"]{1,300}|(?<![@\w.-])(?:[a-z0-9-]+\.)+[a-z]{2,24}(?:\/[^\s<>"]*)?/i,
      )?.[0]
      ?.replace(/[.,;)]+$/, "");
  const url =
    website && !/^https?:/i.test(website) ? "https://" + website : website;
  const website2 = urls.find((x) => x !== url) || "";
  const disclosure = lines.findIndex((x) => /this email was sent by/i.test(x));
  const address = postal(disclosure >= 0 ? lines.slice(disclosure) : lines);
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
      department,
      company,
      address,
      url,
      website2,
      source: "selection",
    },
  ];
}

// Prefer explicit labels. Preserve postal lines together without sending text to a geocoder.
function postal(lines) {
  const start = lines.findIndex((x) =>
    /^(?:(?:office |mailing |business )?address\s*:|p\.?\s*o\.?\s+box\s+\d+|\d+[\w-]*\s+.+\b(?:st(?:reet)?|ave(?:nue)?|rd|road|blvd|boulevard|ln|lane|dr(?:ive)?|pl(?:ace)?|way|pkwy|parkway|hwy|highway|ct|court|square|plaza|terrace|broadway)\b|\d+[\w-]*\s+[\p{L}][\p{L} .'-]{2,},)/iu.test(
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
    if (findPhoneNumbersInText(line, "US").length) break;
    if (
      !parts[0] ||
      /^(?:suite|ste\.?|floor|fl\.?|unit|apt|#|USA$|United States|Canada$|UK$)|^\d+(?:st|nd|rd|th) floor|^\d+[a-z]?\b|^[\p{L} .'-]+,\s*[\p{L} .'-]+(?:\s+\d{4,6})?|^[\p{L} .'-]+,\s*[A-Z]{2}\s+\d{5}/iu.test(
        line,
      )
    ) {
      if (!parts[0]) parts[0] = line;
      else parts.push(line);
    } else break;
  }
  return parts.join(", ");
}
export function extractLinks(input) {
  const found = [];
  const re = /\[([^\]]+)\]\((https?:[^)]+)\)/gi;
  for (const match of input.matchAll(re))
    found.push({
      label: match[1],
      value: match[2].replace(/&amp;/gi, "&"),
      type: "url",
    });
  const html = /<a\b[^>]*href=["'](https?:[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  for (const match of input.matchAll(html))
    found.push({
      label: match[2].replace(/<[^>]+>/g, "").trim(),
      value: match[1].replace(/&amp;/gi, "&"),
      type: "url",
    });
  return [...new Map(found.map((x) => [x.value, x])).values()];
}
export function normalizeSignature(input) {
  if (typeof input !== "string")
    throw Error("Signature text must be a string.");
  let text = input.slice(0, 12000);
  // Convert Gmail link/image HTML into visible text, retaining addresses hidden in hrefs.
  text = text.replace(
    /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi,
    (_, href, label) => {
      const visible = label
        .replace(/<[^>]*>/g, " ")
        .replace(/&(?:nbsp|#160);/gi, " ")
        .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
        .replace(/&amp;/gi, "&")
        .replace(/&lt;/gi, "<")
        .replace(/&gt;/gi, ">")
        .trim();
      const mail = href.match(/^mailto:([^?]+)/i)?.[1];
      return [visible, mail ? decodeURIComponent(mail) : ""]
        .filter(Boolean)
        .join(" ");
    },
  );
  text = text
    .replace(/<br\s*\/?\s*>/gi, "\n")
    .replace(/<\/(?:div|p|tr|td|li|h[1-6])\s*>/gi, "\n")
    .replace(/<[^>]*>/g, " ");
  text = text
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
  text = text.replace(
    /\[([^\]]+)\]\(mailto:([^)?]+)(?:\?[^)]*)?\)/gi,
    (_, label, address) => label + " " + decodeURIComponent(address),
  );
  text = text.replace(/\[([^\]]+)\]\((https?:[^)]+)\)/gi, "$1");
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .filter(Boolean)
    .join("\n")
    .slice(0, 4096);
}
function splitName(name) {
  const comma = name.match(/^([^,]+),\s*(.+)$/);
  const tokens = name.split(/\s+/);
  const lastName = comma ? comma[1] : tokens.length > 1 ? tokens.pop() : "";
  return { firstName: comma ? comma[2] : tokens.join(" "), lastName };
}
// Shared phones and company mailboxes can belong to several people, so the name
// is part of the key unless the email is personal.
export function contactKey(row) {
  if (row.email && !isGeneric(row.email)) return row.email;
  const base = row.email || row.phone || row.mobile || row.fax;
  const name = nameKey(row.firstName, row.lastName);
  return name ? base + "|" + name : base;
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
