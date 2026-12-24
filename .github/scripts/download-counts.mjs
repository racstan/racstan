// Lifetime download counts for everything published, written to profile/downloads/:
//   - <name>.json: a shields.io endpoint file per product (the PROJECTS.md badges),
//   - total.json: the same for the sum of all products,
//   - counts.json: exact numbers by product, read by racstan.pages.dev at build time.
// A product counts every place it ships (npm, Docker Hub, GHCR, PyPI, KDE Store, Obsidian).
// A source that fails keeps that product's previous count, so a badge never breaks or drops to zero.
// Also keeps the Progressor video link in PROJECTS.md in step with the progressor-mcp README.
import { readFile, writeFile, mkdir } from "node:fs/promises";

const out = "profile/downloads";
const today = new Date().toISOString().slice(0, 10);

async function get(url, as = "json") {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(20000), headers: { "User-Agent": "racstan-download-counts" } });
      if (!response.ok) throw new Error(`${response.status} ${url}`);
      return as === "json" ? await response.json() : await response.text();
    } catch (error) {
      if (attempt >= 3) throw error;
      await new Promise((resolve) => setTimeout(resolve, 2000 * attempt));
    }
  }
}

const whole = (n, what) => {
  if (!Number.isInteger(n) || n < 0) throw new Error(`no count from ${what}`);
  return n;
};

const addDays = (day, n) => new Date(Date.parse(day) + n * 864e5).toISOString().slice(0, 10);

// npm counts at most 18 months per request, so add up 540-day windows from the first publish.
async function npm(pkg) {
  let start = (await get(`https://registry.npmjs.org/${pkg}`)).time.created.slice(0, 10);
  let total = 0;
  while (start <= today) {
    const end = addDays(start, 540) > today ? today : addDays(start, 540);
    total += whole((await get(`https://api.npmjs.org/downloads/point/${start}:${end}/${pkg}`)).downloads ?? 0, `npm ${pkg}`);
    start = addDays(end, 1);
  }
  return total;
}

const dockerHub = async (repo) => whole((await get(`https://hub.docker.com/v2/repositories/${repo}/`)).pull_count, `Docker Hub ${repo}`);

// No API gives the GHCR count, so read "Total downloads" from the package page.
async function ghcr(repo, pkg) {
  const html = await get(`https://github.com/${repo}/pkgs/container/${pkg}`, "text");
  const after = html.slice(html.indexOf("Total downloads"));
  return whole(Number(/title="(\d+)"/.exec(after)?.[1]), `GHCR ${pkg}`);
}

// PyPI keeps no lifetime totals; pepy.tech does.
async function pypi(pkg) {
  const svg = await get(`https://static.pepy.tech/personalized-badge/${pkg}?period=total&units=none&left_text=downloads`, "text");
  return whole(Number(/>([\d,]+)</.exec(svg)?.[1].replace(/,/g, "")), `PyPI ${pkg}`);
}

const kdeStore = async (id) =>
  whole((await get(`https://www.opendesktop.org/p/${id}/loadFiles`)).files.reduce((sum, f) => sum + Number(f.downloaded_count_uk), 0), "KDE Store");

const obsidian = async (id) =>
  whole((await get("https://raw.githubusercontent.com/obsidianmd/obsidian-releases/master/community-plugin-stats.json"))[id]?.downloads, "Obsidian");

// File name (badge) -> where the product ships.
const PRODUCTS = {
  "kde-ai-chat": () => [kdeStore(2360152)],
  "ai-scheduler": () => [obsidian("ai-scheduler")],
  "progressor-mcp": () => [npm("progressor-mcp"), dockerHub("rachitasthana/progressor-mcp"), ghcr("racstan/progressor-mcp", "progressor-mcp")],
  "dejafix": () => [npm("dejafix"), dockerHub("rachitasthana/dejafix"), ghcr("racstan/dejafix", "dejafix")],
  "gitea-pulse": () => [npm("gitea-pulse"), dockerHub("rachitasthana/gitea-pulse"), ghcr("racstan/gitea-pulse", "gitea-pulse")],
  "aiusagemcp": () => [npm("aiusagewebmcp"), dockerHub("rachitasthana/aiusagemcp"), ghcr("racstan/aiusagemcp", "aiusagemcp")],
  "opencode-freellmapi": () => [npm("opencode-freellmapi")],
  "antigravity-updater": () => [npm("antigravity-updater")],
  "hastejev": () => [pypi("hastejev")],
  "didilang": () => [npm("didilang")],
};

const short = (n) => (n >= 1000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, "")}k` : String(n));
const badge = (message) => `${JSON.stringify({ schemaVersion: 1, label: "downloads", message, color: "brightgreen" }, null, 2)}\n`;

await mkdir(out, { recursive: true });
const previous = JSON.parse(await readFile(`${out}/counts.json`, "utf8").catch(() => "{}"));
const counts = {};
for (const [name, sources] of Object.entries(PRODUCTS)) {
  try {
    const parts = await Promise.all(sources());
    counts[name] = parts.reduce((a, b) => a + b, 0);
    console.log(`${name}: ${counts[name]} (${parts.join(" + ")})`);
  } catch (error) {
    counts[name] = previous.counts?.[name] ?? 0;
    console.log(`${name}: ${error.message}; keeping ${counts[name]}`);
  }
  if (counts[name] > 0) await writeFile(`${out}/${name}.json`, badge(short(counts[name])));
}
const total = Object.values(counts).reduce((a, b) => a + b, 0);
await writeFile(`${out}/total.json`, badge(short(total)));
const changed = JSON.stringify(counts) !== JSON.stringify(previous.counts);
await writeFile(`${out}/counts.json`, `${JSON.stringify({ asOf: changed ? today : previous.asOf ?? today, total, counts }, null, 2)}\n`);
console.log(`total: ${total}`);

// Progressor video: take the YouTube link and length from the progressor-mcp README.
try {
  const readme = await get("https://raw.githubusercontent.com/racstan/progressor-mcp/main/README.md", "text");
  const vid = /youtu\.be\/([A-Za-z0-9_-]{11})/.exec(readme)?.[1];
  const mins = /Watch the (\d+)-minute video/.exec(readme)?.[1];
  if (!vid || !mins) throw new Error("not found");
  const own = await readFile("PROJECTS.md", "utf8");
  await writeFile("PROJECTS.md", own.replace(/\[\d+-min video\]\(https:\/\/youtu\.be\/[A-Za-z0-9_-]+\)/, `[${mins}-min video](https://youtu.be/${vid})`));
  console.log(`progressor video: ${mins} min, ${vid}`);
} catch (error) {
  console.log(`progressor video: ${error.message}; keeping the current link`);
}
