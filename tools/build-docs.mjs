// Builds the HTML guide in docs/ (index.html + chapters/) from the Markdown docs.
// docs/ is the GitHub Pages source; run "npm run docs" after editing any .md file.
import { readFileSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { marked } from "marked";

const repo = "https://github.com/flakd/flak-contact-capture";
const read = (f) => readFileSync(f, "utf8").replace(/\r\n/g, "\n");
const slug = (s) =>
  s
    .toLowerCase()
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-");

// README: text before "## Contents" is the overview; each "## " section is a chapter.
const readme = read("README.md");
const [intro, ...sections] = readme.split(/^## /m);
const pages = [];
for (const section of sections) {
  const title = section.slice(0, section.indexOf("\n")).trim();
  if (title === "Contents") continue;
  pages.push({ title, file: slug(title), md: "## " + section });
}
const guides = [
  ["CHANGELOG.md", "Changelog", "changelog"],
  ["SECURITY.md", "Security policy", "security-policy"],
  ["CONTRIBUTING.md", "Contributing", "contributing"],
  ["CLA.md", "Contributor License Agreement", "cla"],
  ["docs/ARCHITECTURE.md", "Architecture", "architecture"],
  ["docs/TROUBLESHOOTING.md", "Troubleshooting guide", "troubleshooting-guide"],
  ["docs/TESTING.md", "Testing log", "testing-log"],
  ["docs/RESEARCH.md", "Research notes", "research-notes"],
];
for (const [src, title, file] of guides)
  pages.push({ title, file, md: read(src), guide: true });

const byMd = Object.fromEntries(guides.map(([src, , file]) => [src, file]));
const anchors = new Set(pages.map((p) => p.file));

// Point Markdown links at the generated pages, or at GitHub for source files.
function link(href, from) {
  if (/^(?:https?:|mailto:)/.test(href)) return href;
  const prefix = from === "index" ? "chapters/" : "";
  if (href.startsWith("#"))
    return anchors.has(href.slice(1)) ? prefix + href.slice(1) + ".html" : href;
  const [path, hash] = href.split("#");
  const clean = path.replace(/^(?:\.\.\/|\.\/)+/, "");
  if (clean === "README.md")
    return hash && anchors.has(hash)
      ? prefix + hash + ".html"
      : from === "index"
        ? "index.html"
        : "../index.html";
  const target = byMd[clean] || byMd["docs/" + clean];
  if (target) return prefix + target + ".html";
  return `${repo}/blob/main/${clean}${hash ? "#" + hash : ""}`;
}

const style = `:root{color-scheme:light;--nav:#12314c;--accent:#006e69;--paper:#f0f5fa;--ink:#142e45}
*{box-sizing:border-box}html,body{height:100%;margin:0}body{display:grid;grid-template-columns:270px minmax(0,1fr);background:var(--paper);color:var(--ink);font:16px/1.55 "Segoe UI",Arial,sans-serif}a{color:var(--accent)}aside{overflow:auto;background:var(--nav);color:white;padding:18px 12px}aside strong{display:block;padding:4px 10px 14px;font-size:1.1rem}aside small{display:block;padding:14px 10px 4px;color:#9fc0d8;text-transform:uppercase;letter-spacing:.05em;font-size:.75rem}aside a{display:block;padding:7px 10px;border-radius:5px;color:#e8f4fa;text-decoration:none}aside a:hover,aside a[aria-current=page]{background:#ffffff20;color:white}main{overflow:auto;min-width:0;padding:24px clamp(18px,4vw,56px)}main>*{max-width:1100px}h1,h2,h3{line-height:1.2}h1{font-size:2.2rem}table{border-collapse:collapse;width:100%;background:white;margin:1em 0 2em}td,th{padding:.7em .85em;text-align:left;vertical-align:top;border-bottom:1px solid #ccd9e5;overflow-wrap:anywhere}th{background:var(--nav);color:white}code{background:#dde8f1;padding:.1em .3em;border-radius:4px}pre{background:#10243a;color:#e8f4fa;padding:14px;border-radius:8px;overflow:auto}pre code{background:none;padding:0}blockquote{margin:1em 0;padding:.5em 1em;border-left:4px solid var(--accent);background:white}li{margin:.35em 0}#menu{display:none}footer{display:flex;justify-content:space-between;margin:28px 0 8px;padding-top:14px;border-top:1px solid #ccd9e5}@media(max-width:760px){body{display:block;height:auto}#menu{display:block;position:sticky;top:0;z-index:3;border:0;width:100%;text-align:left;background:var(--nav);color:white;padding:12px 16px;font-size:1rem}aside{display:none;position:sticky;top:44px;z-index:2;max-height:60vh}aside.open{display:block}main{padding:20px 16px;overflow-x:auto}}`;

const all = [{ title: "Overview", file: "index", md: intro }, ...pages];
function render(page, i) {
  const at = page.file === "index" ? "" : "../";
  const href = (p) => (p.file === "index" ? at + "index.html" : at + "chapters/" + p.file + ".html");
  const item = (p) =>
    `<a href="${href(p)}"${p === page ? ' aria-current="page"' : ""}>${p.title}</a>`;
  const nav =
    all.filter((p) => !p.guide).map(item).join("\n") +
    "\n<small>Guides</small>\n" +
    all.filter((p) => p.guide).map(item).join("\n");
  const body = marked.parse(page.md, {
    walkTokens(token) {
      if (token.type === "link") token.href = link(token.href, page.file);
    },
  });
  const prev = all[i - 1];
  const next = all[i + 1];
  const footer = `<footer>${prev ? `<a href="${href(prev)}">← ${prev.title}</a>` : "<span></span>"}${next ? `<a href="${href(next)}">${next.title} →</a>` : "<span></span>"}</footer>`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>FCC · ${page.title}</title><style>
${style}
</style></head><body><button id="menu" aria-expanded="false">☰ &nbsp; Chapters</button><aside><strong>Flak Contact Capture</strong>
${nav}
<small>Source</small>
<a href="${repo}">GitHub repository</a>
</aside><main>
${body}
${footer}</main><script>
const menu=document.getElementById('menu');menu.onclick=()=>menu.setAttribute('aria-expanded',document.querySelector('aside').classList.toggle('open'));
</script></body></html>
`;
}

rmSync("docs/chapters", { recursive: true, force: true });
mkdirSync("docs/chapters", { recursive: true });
all.forEach((page, i) =>
  writeFileSync(
    page.file === "index" ? "docs/index.html" : `docs/chapters/${page.file}.html`,
    render(page, i),
  ),
);
writeFileSync("docs/.nojekyll", "");
console.log(`Docs: ${all.length} pages in docs/`);
