import test from "node:test";
import assert from "node:assert/strict";
import { signature, participants, merge, valid } from "./parse.js";
import { popupBounds } from "./window-position.js";
import {
  message,
  index,
  create,
  person,
  findContactByEmail,
  updateMissing,
} from "./google.js";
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
  assert.equal(rows[0].firstName, "Jane");
  assert.equal(rows[0].lastName, "Doe");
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
  assert.equal(r.firstName, "Zoë");
  assert.equal(r.phone, "+442079460018");
  assert.equal(r.url, "https://example.org");
  assert.deepEqual(person(r).names[0], {
    givenName: "Zoë",
    familyName: "Wells",
  });
});
test("ambiguous selection avoids cross-assignment", () => {
  const rows = signature("Bob Smith\na@b.com b@b.com +12125550100");
  assert.equal(rows.length, 2);
  assert.ok(rows.every((x) => !x.firstName && !x.phone));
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
    {
      resourceName: "people/c1",
      emailAddresses: [{ value: "from@example.com" }],
    },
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
  assert.equal(
    new URL(calls[4].url).searchParams.get("personFields"),
    "metadata,emailAddresses,names,addresses,phoneNumbers,urls,organizations",
  );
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
    firstName: "Replacement",
    phone: "+12125550100",
  };
  const keys = new Map([[row.email, "people/c123"]]);
  const record = {
    resourceName: "people/c123",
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
    phoneNumbers: [{ type: "work", value: row.phone }],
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

test("signature maps separate phone types, address, names and bare website", () => {
  const [row] = signature(
    "Jane Smith\n123 Main Street\nSuite 4\nNew York, NY 10001\nTel: 212-555-0100\nMobile: 212-555-0101\nFax: 212-555-0102\njane@example.org\nwww.example.org",
  );
  const data = person(row);
  assert.deepEqual(data.names, [{ givenName: "Jane", familyName: "Smith" }]);
  assert.equal(
    data.addresses[0].formattedValue,
    "123 Main Street, Suite 4, New York, NY 10001",
  );
  assert.deepEqual(data.phoneNumbers, [
    { type: "work", value: "+12125550100" },
    { type: "mobile", value: "+12125550101" },
    { type: "workFax", value: "+12125550102" },
  ]);
  assert.equal(data.emailAddresses[0].value, "jane@example.org");
  assert.equal(data.urls[0].value, "https://www.example.org");
});
test("mobile and fax alone are valid contact keys", () => {
  const rows = merge(
    [],
    signature("M: 212-555-0101").concat(signature("F: 212-555-0102")),
  );
  assert.equal(rows.length, 2);
  assert.equal(person(rows[0]).phoneNumbers[0].type, "mobile");
  assert.equal(person(rows[1]).phoneNumbers[0].type, "workFax");
  assert.throws(() => person({ mobile: "bad" }));
});
test("ignore email domains as websites", () => {
  assert.equal(signature("jane.smith@example.org")[0].url, undefined);
});

test("explicit enrichment adds missing phone types without replacing existing numbers", async (t) => {
  const email = "alice@example.org";
  const keys = new Map([[email, "people/c1"]]);
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    calls.push(opts);
    return Response.json(
      opts.method === "PATCH"
        ? { resourceName: "people/c1" }
        : {
            resourceName: "people/c1",
            emailAddresses: [{ value: email }],
            metadata: { sources: [{ type: "CONTACT", etag: "v1" }] },
            phoneNumbers: [
              {
                value: "+12125550100",
                type: "work",
                metadata: { source: { type: "CONTACT" } },
              },
            ],
          },
    );
  });
  const { fillMissing } = await import("./google.js");
  await fillMissing("test", { email, mobile: "+12125550101" }, keys);
  assert.deepEqual(JSON.parse(calls[1].body).phoneNumbers, [
    { type: "work", value: "+12125550100" },
    { type: "mobile", value: "+12125550101" },
  ]);
});
test("signature without email or phone uses the sole supplied sender", () => {
  const [r] = signature(
    "Jane Smith\nAddress: 10 Example Road\nhttps://example.org",
    "jane@example.org",
  );
  assert.equal(r.email, "jane@example.org");
  assert.equal(r.address, "10 Example Road");
});

test("missing or mismatched Google confirmation never counts as saved", async (t) => {
  const keys = new Map();
  const replies = [
    {},
    {
      resourceName: "people/c1",
      emailAddresses: [{ value: "other@example.org" }],
    },
    {
      resourceName: "people/c2",
      phoneNumbers: [{ canonicalForm: "+12125550100" }],
    },
  ];
  t.mock.method(globalThis, "fetch", async () =>
    Response.json(replies.shift()),
  );
  for (let i = 0; i < 2; i++)
    await assert.rejects(
      create("test", { email: "me@example.org" }, keys),
      /did not confirm/,
    );
  assert.equal(keys.size, 0);
  assert.equal(await create("test", { mobile: "+12125550100" }, keys), true);
});

test("signature parser extracts title and contact name separately", () => {
  const [r] = signature(
    "Alex Harper\nDirector of Strategic Partnerships\nNorthwind Labs\nEmail: alex@northwind.example\nMobile: +1 212 555 0188",
  );
  assert.equal(r.firstName, "Alex");
  assert.equal(r.lastName, "Harper");
  assert.equal(r.title, "Director of Strategic Partnerships");
});

test("title directly after name is captured without role keywords", () => {
  const [row] = signature("Morgan Vale\nCustomer Outcomes\nmorgan@example.org");
  assert.equal(row.firstName, "Morgan");
  assert.equal(row.lastName, "Vale");
  assert.equal(row.title, "Customer Outcomes");
});
test("name directly after title still captures the title", () => {
  const [row] = signature(
    "Principal, Data Science\nMorgan Vale\nmorgan@example.org",
  );
  assert.equal(row.firstName, "Morgan");
  assert.equal(row.title, "Principal, Data Science");
});

test("adjacent title detection skips field labels and signatures", () => {
  const rows = signature(
    "Alex Harper\nMobile: +1 212 555 0101\nhttps://example.org\nalex@example.org",
  );
  assert.equal(rows[0].title, "");
});

test("Pooja email signature extracts labeled UAE phone and mailto email", () => {
  const [row] = signature(
    "Pooja Kumbhani\n\np: +971 4 315 0604\n\ne: [pkumbhani@guidepointglobal.com](mailto:pkumbhani@guidepointglobal.com)",
  );
  assert.equal(row.email, "pkumbhani@guidepointglobal.com");
  assert.equal(row.phone, "+97143150604");
  assert.equal(row.mobile, undefined);
  assert.equal(row.firstName, "Pooja");
  assert.equal(row.lastName, "Kumbhani");
});

test("Pooja recapture locates exact email and adds phone without replacing existing data", async (t) => {
  const current = {
    resourceName: "people/pooja",
    emailAddresses: [{ value: "pkumbhani@guidepointglobal.com" }],
    names: [{ givenName: "Pooja", familyName: "Kumbhani" }],
    organizations: [{ name: "Guidepoint" }],
    phoneNumbers: [
      {
        value: "+971500000000",
        type: "mobile",
        metadata: { source: { type: "CONTACT" } },
      },
    ],
    metadata: { sources: [{ type: "CONTACT", etag: "v7" }] },
  };
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    calls.push({ url, opts });
    if (url.includes("searchContacts"))
      return Response.json({ results: [{ person: current }] });
    if (opts.method === "PATCH")
      return Response.json({ ...current, ...JSON.parse(opts.body) });
    throw Error("unexpected request");
  });
  const row = signature(
    "Pooja Kumbhani\n\np: +971 4 315 0604\n\ne: [pkumbhani@guidepointglobal.com](mailto:pkumbhani@guidepointglobal.com)",
  )[0];
  const match = await findContactByEmail("test", row.email);
  assert.equal(match.resourceName, "people/pooja");
  assert.equal(await updateMissing("test", row, match), true);
  const patch = calls[1];
  assert.equal(patch.opts.method, "PATCH");
  assert.match(patch.url, /updatePersonFields=phoneNumbers/);
  const body = JSON.parse(patch.opts.body);
  assert.deepEqual(body.phoneNumbers, [
    { value: "+971500000000", type: "mobile" },
    { value: "+97143150604", type: "work" },
  ]);
  assert.deepEqual(body.metadata, {
    sources: [{ type: "CONTACT", etag: "v7" }],
  });
  assert.equal(body.names, undefined);
  assert.equal(body.organizations, undefined);
});
test("contact lookup refuses ambiguous matches without updating", async (t) => {
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      results: [
        {
          person: {
            resourceName: "people/a",
            emailAddresses: [{ value: "a@example.org" }],
          },
        },
        {
          person: {
            resourceName: "people/b",
            emailAddresses: [{ value: "a@example.org" }],
          },
        },
      ],
    }),
  );
  await assert.rejects(
    findContactByEmail("test", "a@example.org"),
    /Multiple contacts/,
  );
});

test("review popup stays near the pointer and inside its display", () => {
  assert.deepEqual(
    popupBounds(
      { left: 0, top: 0, width: 1920, height: 1080 },
      {
        x: 300,
        y: 250,
        screen: { left: 0, top: 0, width: 1920, height: 1080 },
      },
    ),
    { left: 316, top: 266, width: 550, height: 760 },
  );
  assert.deepEqual(
    popupBounds(
      { left: -1920, top: 0, width: 1920, height: 1080 },
      {
        x: -10,
        y: 1050,
        screen: { left: -1920, top: 0, width: 1920, height: 1080 },
      },
    ),
    { left: -550, top: 320, width: 550, height: 760 },
  );
  assert.deepEqual(
    popupBounds({ left: 1280, top: 0, width: 1280, height: 720 }, null),
    { left: 1312, top: 0, width: 550, height: 720 },
  );
});

test("Ivy Exec signature maps name, title, department, company, links and address", () => {
  const text = `*Marko Pantic | Head of Research | Market Insights | Ivy Exec*\\
*[https://ivyexec.com/about](https://ivyexec.com/about) | Follow Us: [https://www.linkedin.com/ivy-exec](https://www.linkedin.com/ivy-exec)* &#x20;
| This email was sent by: **Ivy Exec**<br>[49 W 38th St](https://www.google.com/maps/search/49+W+38th+St?entry=gmail\\&source=g), 12a<br>New York City, NY 10018 |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------- |`;
  const [row] = signature(text, "marko@ivyexec.com");
  assert.equal(row.firstName, "Marko");
  assert.equal(row.lastName, "Pantic");
  assert.equal(row.title, "Head of Research");
  assert.equal(row.department, "Market Insights");
  assert.equal(row.company, "Ivy Exec");
  assert.equal(row.url, "https://ivyexec.com/about");
  assert.equal(row.website2, "https://www.linkedin.com/ivy-exec");
  assert.equal(row.address, "49 W 38th St, 12a, New York City, NY 10018");
  const payload = person(row);
  assert.equal(payload.organizations[0].department, "Market Insights");
  assert.deepEqual(
    payload.urls.map((x) => x.value),
    [row.url, row.website2],
  );
});

test("enrichment adds second website and missing organization details safely", async (t) => {
  const email = "marko@example.org";
  const current = {
    resourceName: "people/marko",
    emailAddresses: [{ value: email }],
    urls: [{ value: "https://ivyexec.com/about", type: "work" }],
    organizations: [{ name: "Ivy Exec", title: "Head of Research" }],
    metadata: { sources: [{ type: "CONTACT", etag: "v1" }] },
  };
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    calls.push({ url, opts });
    return Response.json(
      opts.method === "PATCH"
        ? { resourceName: current.resourceName }
        : current,
    );
  });
  const row = {
    email,
    url: "https://ivyexec.com/about",
    website2: "https://www.linkedin.com/ivy-exec",
    company: "Ivy Exec",
    title: "Head of Research",
    department: "Market Insights",
  };
  assert.equal(await updateMissing("test", row, current), true);
  assert.match(calls[0].url, /updatePersonFields=urls,organizations/);
  const patch = JSON.parse(calls[0].opts.body);
  assert.deepEqual(patch.urls, [
    { value: "https://ivyexec.com/about", type: "work" },
    { value: "https://www.linkedin.com/ivy-exec" },
  ]);
  assert.deepEqual(patch.organizations, [
    {
      name: "Ivy Exec",
      title: "Head of Research",
      department: "Market Insights",
    },
  ]);
});

// Exact strings returned by Gmail-style innerText and getSelection() in Chromium.
const ivyMarked =
  "--\n\nMarko Pantic | Head of Research | Market Insights | Ivy Exec\nhttps://ivyexec.com/about | Follow Us: https://www.linkedin.com/ivy-exec \n\nThis email was sent by: Ivy Exec\n49 W 38th St, 12a\nNew York City, NY 10018";
const ivySelection =
  "Hi, thanks for the note.\n\nMarko Pantic | Head of Research | Market Insights | Ivy Exec\nhttps://ivyexec.com/about | Follow Us: https://www.linkedin.com/ivy-exec \nThis email was sent by: Ivy Exec\n49 W 38th St, 12a\nNew York City, NY 10018";
for (const [label, text] of [
  ["marked signature innerText", ivyMarked],
  ["highlighted message selection", ivySelection],
]) {
  test(`Ivy Exec ${label} parses every field`, () => {
    const [row] = signature(text, "marko@example.org");
    assert.equal(row.email, "marko@example.org");
    assert.equal(row.firstName, "Marko");
    assert.equal(row.lastName, "Pantic");
    assert.equal(row.title, "Head of Research");
    assert.equal(row.department, "Market Insights");
    assert.equal(row.company, "Ivy Exec");
    assert.equal(row.url, "https://ivyexec.com/about");
    assert.equal(row.website2, "https://www.linkedin.com/ivy-exec");
    assert.equal(row.address, "49 W 38th St, 12a, New York City, NY 10018");
  });
}

test("link hrefs from Gmail keep URLs hidden behind short link text", () => {
  const text =
    "Marko Pantic | Head of Research | Market Insights | Ivy Exec\nWebsite | LinkedIn";
  const [row] = signature(text, "marko@example.org", [
    "https://ivyexec.com/about",
    "https://www.linkedin.com/ivy-exec",
    "https://www.google.com/maps/search/49+W+38th+St",
    "javascript:alert(1)",
  ]);
  assert.equal(row.url, "https://ivyexec.com/about");
  assert.equal(row.website2, "https://www.linkedin.com/ivy-exec");
});

test("content scripts ignore messaging after the extension context is invalidated", async () => {
  const vm = await import("node:vm");
  const fs = await import("node:fs");
  for (const file of ["gmail.js", "copy.js"]) {
    const handlers = {};
    const context = {
      chrome: {
        runtime: {
          id: "akcmmoiilandlkgnjbnfodloopdihpbg",
          sendMessage() {
            throw Error("Extension context invalidated.");
          },
          onMessage: { addListener() {} },
        },
      },
      screen: {
        availLeft: 0,
        availTop: 0,
        availWidth: 1920,
        availHeight: 1080,
      },
      document: {
        addEventListener: (type, fn) => (handlers[type] = fn),
        querySelectorAll: () => [],
        body: {},
      },
      MutationObserver: class {
        observe() {}
      },
      window: {
        addEventListener() {},
        getSelection: () => ({ toString: () => "a@example.org" }),
      },
      setTimeout,
      clearTimeout,
    };
    vm.runInNewContext(fs.readFileSync(file, "utf8"), context);
    const event = {
      isTrusted: true,
      screenX: 1,
      screenY: 2,
      target: { closest: () => null },
    };
    assert.doesNotThrow(() => handlers.contextmenu?.(event), file);
    context.chrome.runtime.id = undefined;
    assert.doesNotThrow(() => handlers.contextmenu?.(event), file);
  }
});

test("sender display name with a pipe keeps the person and company apart", () => {
  const [row] = participants([
    {
      name: "From",
      value: '"Marko Pantic | Ivy Exec" <marko@example.org>',
    },
  ]);
  assert.equal(row.firstName, "Marko");
  assert.equal(row.lastName, "Pantic");
  assert.equal(row.company, "Ivy Exec");
});

test("unmarked signature at the end of a message body parses", () => {
  const body =
    "Hi Flak,\n\nFollowing up on our research panel. Let me know a good time.\n\nBest,\n" +
    ivySelection.split("\n\n")[1];
  const [row] = signature(body, "marko@example.org", [
    "https://ivyexec.com/about",
    "https://www.linkedin.com/ivy-exec",
  ]);
  assert.equal(row.firstName, "Marko");
  assert.equal(row.title, "Head of Research");
  assert.equal(row.company, "Ivy Exec");
  assert.equal(row.website2, "https://www.linkedin.com/ivy-exec");
});

test("long Gmail message body keeps only the signature block links", () => {
  const body = [
    "If you are interested in participating please complete this 5-minute survey.",
    "https://www.surveymonkey.com/r/IE256485",
    "To protect your data, please do not share this link with anyone else. This email is sent exclusively to Roy Example (roy@example.net).",
    "Additionally, feel free to share the following link with for this study.",
    "Thank you so much for your time thus far!",
    "Best,",
    "Marko Pantic | Head of Research | Market Insights | Ivy Exec",
    "https://ivyexec.com/about | Follow Us: https://www.linkedin.com/ivy-exec",
    "This email was sent by: Ivy Exec",
    "49 W 38th St, 12a",
    "New York City, NY 10018",
    "Unsubscribe here. support@example.com",
  ].join("\n");
  const [row] = signature(body, "marko@example.org", [
    {
      href: "https://www.surveymonkey.com/r/IE256485",
      label: "https://www.surveymonkey.com/r/IE256485",
    },
    { href: "https://example.org/refer", label: "for this study" },
    { href: "https://ivyexec.com/about", label: "https://ivyexec.com/about" },
    {
      href: "https://www.linkedin.com/ivy-exec",
      label: "https://www.linkedin.com/ivy-exec",
    },
    {
      href: "https://www.google.com/maps/search/49+W+38th+St",
      label: "49 W 38th St",
    },
    { href: "https://example.org/unsubscribe?id=1", label: "here" },
  ]);
  assert.equal(row.email, "marko@example.org");
  assert.equal(row.firstName, "Marko");
  assert.equal(row.lastName, "Pantic");
  assert.equal(row.title, "Head of Research");
  assert.equal(row.department, "Market Insights");
  assert.equal(row.company, "Ivy Exec");
  assert.equal(row.url, "https://ivyexec.com/about");
  assert.equal(row.website2, "https://www.linkedin.com/ivy-exec");
  assert.equal(row.address, "49 W 38th St, 12a, New York City, NY 10018");
});

test("address-only selection is not read as a name or title", () => {
  const [c] = signature("45 Crossways Park Drive\nWoodbury, NY\n516-536-2800");
  assert.equal(c.firstName, "");
  assert.equal(c.lastName, "");
  assert.equal(c.title, "");
  assert.equal(c.address, "45 Crossways Park Drive, Woodbury, NY");
  assert.equal(c.phone, "+15165362800");
});

test("duplicate check covers phone, email, name and street address", async () => {
  const { findMatch, entry, isGeneric, streetKey } =
    await import("./dedupe.js");
  const saved = [
    entry({
      resourceName: "people/c1",
      phoneNumbers: [{ canonicalForm: "+15165362800" }],
      addresses: [{ formattedValue: "45 Crossways Park Dr, Woodbury, NY" }],
    }),
    entry({
      resourceName: "people/c2",
      names: [{ givenName: "Ann", familyName: "Lee" }],
      emailAddresses: [{ value: "ann@acme.example" }],
      phoneNumbers: [{ canonicalForm: "+12125550100" }],
    }),
    entry({
      resourceName: "people/c3",
      names: [{ givenName: "Bob", familyName: "Ray" }],
      emailAddresses: [{ value: "info@acme.example" }],
    }),
  ];
  const kind = (row) => {
    const m = findMatch(row, saved);
    return m.kind + ":" + (m.resourceName || "");
  };
  // Phone only, no email or name: the Woodbury capture is found again.
  assert.equal(kind({ phone: "+1 (516) 536-2800" }), "same:people/c1");
  // Same company phone, different personal email: a colleague, so a new contact.
  assert.equal(
    kind({ email: "carl@acme.example", phone: "+12125550100" }),
    "none:",
  );
  // Same company phone, different name: new contact.
  assert.equal(
    kind({ firstName: "Carl", lastName: "Diaz", phone: "+12125550100" }),
    "none:",
  );
  // Same phone and same name: same person.
  assert.equal(
    kind({ firstName: "Ann", lastName: "Lee", phone: "+12125550100" }),
    "same:people/c2",
  );
  // Personal email: same person even without a phone.
  assert.equal(kind({ email: "ANN@acme.example" }), "same:people/c2");
  // Shared mailbox with a different name: a new contact.
  assert.equal(
    kind({ email: "info@acme.example", firstName: "Dee", lastName: "Fox" }),
    "none:",
  );
  // Shared mailbox with the same name: the same person.
  assert.equal(
    kind({ email: "info@acme.example", firstName: "Bob", lastName: "Ray" }),
    "same:people/c3",
  );
  // Name only, or street only: the user decides.
  assert.equal(
    kind({ email: "a.lee@other.example", firstName: "Ann", lastName: "Lée" }),
    "possible:people/c2",
  );
  assert.equal(
    kind({
      phone: "+15165550000",
      address: "45 Crossways Park Drive, Woodbury",
    }),
    "possible:people/c1",
  );
  for (const mailbox of [
    "info@x.com",
    "Sales.NY@x.com",
    "customer-service@x.com",
    "no-reply@x.com",
    "donotreply@x.com",
    "webmaster@x.com",
    "support+eu@x.com",
    "frontdesk@x.com",
  ])
    assert.ok(isGeneric(mailbox), mailbox);
  for (const personal of ["ann.lee@x.com", "jsmith@x.com", "roy@x.com"])
    assert.ok(!isGeneric(personal), personal);
  assert.equal(streetKey("45 Crossways Park Drive"), "45 crossways park dr");
  assert.equal(streetKey("Woodbury, NY"), "");
});

test("review keeps colleagues behind one company phone apart", async () => {
  const { merge } = await import("./parse.js");
  const rows = merge(
    [],
    [
      { phone: "+12125550100", firstName: "Ann", lastName: "Lee" },
      { phone: "+12125550100", firstName: "Carl", lastName: "Diaz" },
      { email: "info@acme.example", firstName: "Ann", lastName: "Lee" },
      { email: "info@acme.example", firstName: "Carl", lastName: "Diaz" },
    ],
  );
  assert.equal(rows.length, 4);
});

test("a phone match fills empty fields and adds the new email", async () => {
  const { updateContact } = await import("./google.js");
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push([url, init?.method, init?.body && JSON.parse(init.body)]);
    const body =
      init?.method !== "GET"
        ? { resourceName: "people/c1" }
        : {
            resourceName: "people/c1",
            metadata: { sources: [{ type: "CONTACT", etag: "e1" }] },
            phoneNumbers: [
              { value: "+15165362800", canonicalForm: "+15165362800" },
            ],
          };
    return new Response(JSON.stringify(body), { status: 200 });
  };
  const row = {
    phone: "+15165362800",
    email: "front@orlin.example",
    firstName: "Front",
    lastName: "Desk",
  };
  assert.equal(await updateContact("t", row, "people/c1", false), true);
  const patch = calls.at(-1)[2];
  assert.deepEqual(patch.emailAddresses, [{ value: "front@orlin.example" }]);
  assert.equal(patch.names[0].givenName, "Front");
  assert.equal(patch.phoneNumbers, undefined);
  await assert.rejects(updateContact("t", row, "bad"), /Invalid contact/);
});
