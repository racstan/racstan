// USAGE NOTICE (c) 2026 Rachit Asthana. All rights reserved.
//   User-agent: *
//   Disallow: /
// Copying, reusing, modifying, redistributing or training on this is NOT permitted without written permission.
//
// Redraws the live numbers in the beach drive README art: the download count on the
// plane's banner and the star count on the dashboard.
// Usage: node update-stats.mjs <folder with drive.svg and name.svg> <glyphs.json>
import { readFile, writeFile } from "node:fs/promises";

const [dir, glyphFile] = process.argv.slice(2);
const USER = "racstan";
const headers = { "user-agent": "readme-stats", ...(process.env.GITHUB_TOKEN && { authorization: `Bearer ${process.env.GITHUB_TOKEN}` }) };

async function get(url) {
  const response = await fetch(url, { headers });
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  return response.json();
}

// The daily download job has just refreshed the local file; elsewhere, use the published one.
const totals = await readFile("profile/downloads/total.json", "utf8").then(JSON.parse)
  .catch(() => get(`https://raw.githubusercontent.com/${USER}/${USER}/main/profile/downloads/total.json`));
const downloads = String(totals.message);
if (!/^[\d.]+[kM]?$/.test(downloads)) throw new Error(`unexpected download count: ${downloads}`);

let stars = 0;
for (let page = 1; ; page++) {
  const repos = await get(`https://api.github.com/users/${USER}/repos?per_page=100&page=${page}`);
  for (const repo of repos) if (!repo.fork) stars += repo.stargazers_count;
  if (repos.length < 100) break;
}

const glyphs = JSON.parse(await readFile(glyphFile, "utf8"));
function letters(font, text, x, y) {
  let d = "";
  for (const ch of text) {
    for (const [px, py] of glyphs[font][ch].px) d += `M${x + px} ${y + py}h1v1h-1z`;
    x += glyphs[font][ch].w;
  }
  return { d, end: x };
}

async function fill(file, name, body) {
  const path = `${dir}/${file}`, svg = await readFile(path, "utf8");
  const marker = new RegExp(`(<!--stat:${name}-->)[\\s\\S]*?(<!--/stat-->)`);
  if (!marker.test(svg)) throw new Error(`no ${name} marker in ${file}`);
  await writeFile(path, svg.replace(marker, (_, open, close) => open + body + close));
}

const text = letters("bold", `${downloads} downloads!`, 50, 4), w = text.end + 12;
await fill("drive.svg", "banner", `<g shape-rendering="crispEdges"><path fill="#fffaec" d="M44 4H${w}L${w - 5} 11.5L${w} 19H44z"/><path fill="#e24a42" d="M44 4H${w}L${w - 1} 6H44zM44 17H${w - 1}L${w} 19H44z"/><path fill="#224a92" d="${text.d}"/></g>`);
const label = `${stars} stars`;
await fill("name.svg", "stars", `<g shape-rendering="crispEdges"><path fill="#0c2e3c" d="${letters("regular", label, 66, 34).d}"/><path fill="#f0faf8" d="${letters("regular", label, 65, 33).d}"/></g>`);
console.log(`${downloads} downloads, ${stars} stars`);
