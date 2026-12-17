import fs from "node:fs";
import { build } from "esbuild";
import { createHash } from "node:crypto";
const key = fs.readFileSync("public.key", "utf8").trim();
const id = createHash("sha256")
  .update(Buffer.from(key, "base64"))
  .digest("hex")
  .slice(0, 32)
  .replace(/./g, (c) => String.fromCharCode(97 + parseInt(c, 16)));
const client = fs.existsSync("client.txt")
  ? fs.readFileSync("client.txt", "utf8").trim()
  : "";
if (client && !/^\d+-[\w-]+\.apps\.googleusercontent\.com$/.test(client))
  throw Error("Expected Chrome extension client ID");
await build({
  entryPoints: ["worker.js", "panel.js", "gmail.js", "copy.js"],
  bundle: true,
  outdir: "dist",
  minify: true,
});
for (const f of ["panel.html", "panel.css", "LICENSE"])
  fs.copyFileSync(f, "dist/" + f);
fs.writeFileSync(
  "dist/NOTICE.txt",
  [
    "email-addresses/LICENSE",
    "libphonenumber-js/LICENSE",
    "libphonenumber-js/LICENSE.Apache",
  ]
    .map((f) => f + "\n" + fs.readFileSync("node_modules/" + f, "utf8"))
    .join("\n"),
);
const manifest = {
  manifest_version: 3,
  key,
  name: "Flak Contact Capture",
  version: "0.3.8",
  minimum_chrome_version: "116",
  description:
    "Collect Gmail participants and selected contact details for Google Contacts.",
  action: { default_popup: "panel.html" },
  background: { service_worker: "worker.js" },
  permissions: [
    "identity",
    "identity.email",
    "storage",
    "contextMenus",
    "scripting",
    "activeTab",
  ],
  host_permissions: [
    "https://gmail.googleapis.com/*",
    "https://people.googleapis.com/*",
  ],
  optional_host_permissions: ["https://*/*", "http://*/*"],
  content_scripts: [
    { matches: ["https://mail.google.com/*"], js: ["gmail.js"] },
  ],
  oauth2: client
    ? {
        client_id: client,
        scopes: ["contacts", "gmail.metadata"].map(
          (s) => "https://www.googleapis.com/auth/" + s,
        ),
      }
    : undefined,
};
fs.writeFileSync("dist/manifest.json", JSON.stringify(manifest, null, 2));
console.log(id, client ? "Configured" : "Preview only");
