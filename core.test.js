import test from "node:test";
import assert from "node:assert/strict";
import { signature, participants, merge, valid } from "./parse.js";
import { message, index, create, person } from "./google.js";
const headers = ["From", "To", "Cc", "Bcc", "Reply-To"].map((name) => ({
  name,
  value: '"Doe, Jane" <' + name + "@example.com>",
}));
test("all four headers, quoted comma, ignore Reply-To", () => {
  const rows = participants(headers);
  assert.deepEqual(
    rows.map((r) => r.email),
    ["from", "to", "cc", "bcc"].map((x) => x + "@example.com"),
  );
  assert.equal(rows[0].name, "Doe, Jane");
});
test("group, folded list, duplicate casing", () => {
  assert.equal(
    participants([
      { name: "cc", value: "Friends: a@b.org,\r\n B@b.org, A@b.org;" },
    ]).length,
    2,
  );
});
test("signature and international phone", () => {
  const [r] = signature(
    "Thanks,\nZoë Wells\na+b@example.org\n+44 20 7946 0018\nhttps://example.org",
  );
  assert.equal(r.name, "Zoë Wells");
  assert.equal(r.phone, "+442079460018");
  assert.equal(r.url, "https://example.org");
  assert.equal(person(r).names[0].unstructuredName, r.name);
});
test("ambiguous selection avoids cross-assignment", () => {
  const rows = signature("Bob Smith\na@b.com b@b.com +12125550100");
  assert.equal(rows.length, 2);
  assert.ok(rows.every((x) => !x.name && !x.phone));
});
test("empty, oversized and queue limits", () => {
  assert.deepEqual(signature("nothing"), []);
  assert.throws(() => signature("x".repeat(4097)));
  assert.throws(() =>
    merge(
      [],
      Array.from({ length: 501 }, (_, i) => ({ email: i + "@example.org" })),
    ),
  );
});
for (const email of [
  "a..b@example.com",
  ".a@example.com",
  "a@-example.com",
  "a@b.c",
  "a@b.com\nCc: c@d.org",
  "<a@b.com>",
  "a@b_.org",
])
  test("reject " + JSON.stringify(email), () => assert.ok(!valid(email)));
test("invalid fields never sent", () => {
  assert.throws(() => person({ email: "a@b.org", url: "javascript:alert(1)" }));
  assert.throws(() => person({ phone: "1234" }));
  assert.throws(() => person({}));
});
test("10000 repeated rows collapse", () =>
  assert.equal(merge([], Array(10000).fill({ email: "a@b.com" })).length, 1));
test("Google integration with pagination, metadata, duplicates, failed write", async (t) => {
  const calls = [];
  const responses = [
    { payload: { headers } },
    { labelIds: ["SPAM"] },
    { nextPageToken: "x+y" },
    { connections: [{ emailAddresses: [{ value: "TO@example.com" }] }] },
    {},
  ];
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    calls.push({ url, opts });
    return responses.length
      ? Response.json(responses.shift())
      : new Response(null, { status: 429 });
  });
  const rows = await message("test", "1234567890ab");
  assert.match(calls[0].url, /format=metadata.*Bcc/);
  assert.deepEqual(await message("test", "1234567890ab"), []);
  await assert.rejects(message("test", "../bad"));
  const keys = await index("test");
  assert.match(calls[3].url, /x%2By/);
  assert.equal(await create("test", rows[1], keys), false);
  assert.equal(await create("test", rows[0], keys), true);
  assert.equal(await create("test", rows[0], keys), false);
  await assert.rejects(create("test", rows[2], keys), /429/);
  assert.ok(!keys.has(rows[2].email));
  assert.equal(calls.length, 6);
  assert.ok(
    calls.every(
      (c) => c.opts.redirect === "error" && c.opts.credentials === "omit",
    ),
  );
});

test("explicit enrichment preserves populated fields and checks version", async (t) => {
  const { fillMissing } = await import("./google.js");
  const row = {
    email: "a@example.org",
    name: "Replacement",
    phone: "+12125550100",
  };
  const keys = new Map([[row.email, "people/c123"]]);
  const record = {
    emailAddresses: [{ value: row.email }],
    names: [{ givenName: "Existing" }],
    metadata: { sources: [{ type: "CONTACT", etag: "current" }] },
  };
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    calls.push({ url, opts });
    return Response.json(record);
  });
  assert.equal(await fillMissing("test", row, keys), true);
  assert.equal(calls[1].opts.method, "PATCH");
  assert.match(calls[1].url, /updatePersonFields=phoneNumbers$/);
  assert.deepEqual(JSON.parse(calls[1].opts.body), {
    metadata: record.metadata,
    phoneNumbers: [{ value: row.phone }],
  });
  record.emailAddresses = [];
  await assert.rejects(fillMissing("test", row, keys), /changed/);
  assert.equal(await fillMissing("test", row, new Map()), false);
});

test("no truncated addresses in selection", () => {
  for (const text of [
    "user@example.com_bad",
    "someone@example.org-abc",
    "éx@example.org",
    "a".repeat(65) + "@example.org",
  ])
    assert.deepEqual(signature(text), []);
  assert.equal(
    signature("Email: person@example.org.")[0].email,
    "person@example.org",
  );
});
test("header size guard and unsupported mailboxes", () => {
  assert.throws(() =>
    participants([{ name: "from", value: "a".repeat(32001) }]),
  );
  assert.throws(() =>
    participants([{ name: "from", value: "test@localhost" }]),
  );
  assert.throws(() => participants([{ name: "from", value: "x@<" }]));
});
test("duplicate resources block enrichment", async (t) => {
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      connections: ["people/a", "people/b"].map((resourceName) => ({
        resourceName,
        emailAddresses: [{ value: "a@example.org" }],
        phoneNumbers: [{ canonicalForm: "+12125550100" }],
      })),
    }),
  );
  const keys = await index("test");
  assert.equal(keys.get("a@example.org"), null);
  assert.equal(await create("test", { phone: "+12125550100" }, keys), false);
});
test("expired token is evicted without replaying writes", async (t) => {
  let removed;
  globalThis.chrome = {
    identity: {
      removeCachedAuthToken: async ({ token }) => {
        removed = token;
      },
    },
  };
  try {
    const fetch = t.mock.method(
      globalThis,
      "fetch",
      async () => new Response(null, { status: 401 }),
    );
    await assert.rejects(
      create("test", { email: "a@example.com" }, new Map()),
      /401/,
    );
    assert.equal(removed, "test");
    assert.equal(fetch.mock.callCount(), 1);
  } finally {
    delete globalThis.chrome;
  }
});
