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
        name: clean(x.name),
        source: name.toLowerCase(),
      });
    }
  }
  return merge([], found);
}
export function signature(text) {
  if (typeof text !== "string" || text.length > 4096)
    throw Error("Select up to 4096 characters");
  const emails = [
    ...new Set(
      (text.match(pattern) || []).filter(valid).map((x) => x.toLowerCase()),
    ),
  ];
  if (emails.length > 1)
    return emails.map((email) => ({ email, source: "selection" }));
  const phone = findPhoneNumbersInText(text, "US")[0]?.number.number;
  if (!emails.length && !phone) return [];
  const lines = text
    .split(/\r?\n|\s+\|\s+/)
    .map(clean)
    .filter(Boolean);
  const first = lines.find(
    (x) =>
      !/^(regards|best( regards)?|thanks|sincerely|cheers|thank you),?$/i.test(
        x,
      ),
  );
  const name =
    first && /^\p{L}[\p{L} .’'-]{1,60}\s\p{L}[\p{L} .’'-]*$/u.test(first)
      ? first
      : "";
  const url = text.match(/https?:\/\/[^\s<>"]{1,300}/i)?.[0];
  return [{ email: emails[0] || "", phone, name, url, source: "selection" }];
}
export function merge(old, items) {
  const rows = new Map();
  for (const item of [...old, ...items]) {
    const key = item.email || item.phone;
    const prev = rows.get(key) || {};
    rows.set(key, {
      ...prev,
      ...Object.fromEntries(Object.entries(item).filter(([, v]) => v)),
      name: item.name || prev.name || "",
    });
  }
  if (rows.size > 500) throw Error("Review or clear queue first (500 limit)");
  return [...rows.values()];
}
