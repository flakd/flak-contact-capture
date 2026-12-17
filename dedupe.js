// Duplicate checks against the user's saved contacts: phone, email, name and street address.

// Shared company mailboxes: several people can sit behind one of these, so an email
// match alone does not prove it is the same person.
const roles = new Set(
  `info information sales support help helpdesk service services customerservice customerservices
  custserv cs customer customers customercare care client clients contact contacts contactus
  hello hi hey admin administrator administration office general team mail email enquiries enquiry
  inquiries inquiry ask question questions webmaster postmaster hostmaster root noreply donotreply
  dontreply notifications notification notify alerts alert news newsletter updates mailer bounce
  billing accounts accounting accountspayable accountsreceivable ap ar invoice invoices payments
  finance orders order purchasing procurement booking bookings reservations reservation
  appointments appointment scheduling schedule frontdesk reception receptionist concierge
  careers career jobs hiring hr humanresources recruiting recruitment talent people press media pr
  marketing partners partnerships partner affiliates bd bizdev business events community shop store
  returns shipping warranty claims members membership subscriptions subscribe donations giving
  feedback legal privacy compliance security abuse it tech techsupport operations ops dispatch
  quotes quote estimates leads newbusiness rfp tenders vendors suppliers export import wholesale
  hq main team office1 frontoffice patients patient referrals intake records medicalrecords
  clinic hospital pharmacy library studio desk`.split(/\s+/),
);

export function isGeneric(email = "") {
  const local = email.toLowerCase().split("@")[0].split("+")[0];
  if (!local) return false;
  const words = local.split(/[._-]+/).filter(Boolean);
  return (
    roles.has(words.join("")) ||
    roles.has(words[0]) ||
    /^(?:no|do-?not|dont)-?reply/.test(local)
  );
}

export function phoneKey(value = "") {
  const digits = String(value).replace(/\D/g, "");
  return digits.length === 11 && digits.startsWith("1")
    ? digits.slice(1)
    : digits;
}

const plain = (value = "") =>
  value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

export function nameKey(first = "", last = "") {
  const a = plain(first),
    b = plain(last);
  return a && b ? a + "|" + b : "";
}

const street = {
  street: "st",
  avenue: "ave",
  av: "ave",
  road: "rd",
  drive: "dr",
  boulevard: "blvd",
  lane: "ln",
  parkway: "pkwy",
  place: "pl",
  court: "ct",
  highway: "hwy",
  terrace: "ter",
  circle: "cir",
  square: "sq",
  turnpike: "tpke",
  north: "n",
  south: "s",
  east: "e",
  west: "w",
};
// Street number and name only: "45 Crossways Park Drive, Woodbury" -> "45 crossways park dr".
export function streetKey(address = "") {
  const line = plain(String(address).split(/[,\n]/)[0])
    .split(" ")
    .map((w) => street[w] || w)
    .join(" ");
  return /^\d+\w* \p{L}/u.test(line) ? line : "";
}

// One searchable entry per saved contact, from People API connections.
export function entry(person) {
  const name = person.names?.[0] || {};
  return {
    resourceName: person.resourceName,
    emails: (person.emailAddresses || [])
      .map((e) => e.value?.trim().toLowerCase())
      .filter(Boolean),
    phones: (person.phoneNumbers || [])
      .map((p) => phoneKey(p.canonicalForm || p.value))
      .filter(Boolean),
    name: nameKey(name.givenName, name.familyName),
    streets: (person.addresses || [])
      .map((a) => streetKey(a.streetAddress || a.formattedValue))
      .filter(Boolean),
    label:
      name.displayName ||
      [name.givenName, name.familyName].filter(Boolean).join(" ") ||
      person.emailAddresses?.[0]?.value ||
      person.phoneNumbers?.[0]?.value ||
      person.addresses?.[0]?.formattedValue ||
      "Unnamed contact",
  };
}

export function rowEntry(row) {
  return {
    emails: row.email ? [row.email.trim().toLowerCase()] : [],
    phones: [row.phone, row.mobile, row.fax].filter(Boolean).map(phoneKey),
    name: nameKey(row.firstName, row.lastName),
    streets: [streetKey(row.address)].filter(Boolean),
  };
}

// Decide whether a capture is a saved contact:
//   same     - one contact, safe to fill its empty fields
//   several  - more than one contact matches strongly; change nothing
//   possible - only the name or street address matches; the user decides
//   none     - create a new contact
export function findMatch(row, contacts) {
  const me = rowEntry(row);
  const email = me.emails[0] || "";
  const personal = email && !isGeneric(email);
  const shares = (a, b) => a.some((x) => b.includes(x));
  const result = (kind, list, reason) => ({
    kind,
    reason,
    resourceName: list[0]?.resourceName,
    label: list[0]?.label,
    count: list.length,
  });

  // A personal email belongs to one person.
  if (personal) {
    const byEmail = contacts.filter((c) => c.emails.includes(email));
    if (byEmail.length === 1) return result("same", byEmail, "email");
    if (byEmail.length > 1) return result("several", byEmail, "email");
  }
  // Phones and company mailboxes are shared by colleagues: a different personal
  // email or a different name means a different person.
  const otherPerson = (c) =>
    (personal && c.emails.some((e) => !isGeneric(e) && e !== email)) ||
    (me.name && c.name && me.name !== c.name);
  const byPhone = contacts.filter(
    (c) => shares(me.phones, c.phones) && !otherPerson(c),
  );
  const byMailbox =
    email && !personal
      ? contacts.filter(
          (c) =>
            c.emails.includes(email) && !otherPerson(c) && me.name === c.name,
        )
      : [];
  const strong = [...new Set([...byPhone, ...byMailbox])];
  if (strong.length === 1)
    return result("same", strong, byPhone.length ? "phone" : "email");
  if (strong.length > 1)
    return result("several", strong, byPhone.length ? "phone" : "email");

  const byName = me.name ? contacts.filter((c) => c.name === me.name) : [];
  if (byName.length) return result("possible", byName, "name");
  const byStreet = contacts.filter((c) => shares(me.streets, c.streets));
  if (byStreet.length) return result("possible", byStreet, "street address");
  return result("none", []);
}
