#!/usr/bin/env node
// Sync portfolio projects from GitHub.
// Usage: node scripts/sync-projects.mjs [owner]
// Env: GITHUB_REPOSITORY_OWNER (default owner), GITHUB_TOKEN (optional, raises rate limits).
// Finds public repos with topic "portfolio", validates portfolio.json
// (mirrors schemas/portfolio.schema.json), downloads images, writes
// src/lib/projects.generated.json. Exits non-zero only if opted-in repos exist but none are valid, or the search looks wrong
// (error, incomplete, or empty while previous output has projects). Partial failures warn and exit 0.

import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isStr } from "./helpers.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT_JSON = path.join(ROOT, "src/lib/projects.generated.json");
const IMG_DIR = path.join(ROOT, "public/images/projects");
const API = "https://api.github.com";
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
// Lowercase only, matching schemas/portfolio.schema.json.
const IMAGE_RE = /\.(png|jpe?g|webp|gif|avif)$/;
// Magic-byte check so the extension can't lie about the content (no SVG: it can carry script).
const MAGIC = {
  ".png": (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  ".jpg": (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  ".gif": (b) => b.subarray(0, 6).toString("latin1") === "GIF87a" || b.subarray(0, 6).toString("latin1") === "GIF89a",
  ".webp": (b) => b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP",
  ".avif": (b) => b.subarray(4, 8).toString("latin1") === "ftyp" && /^avi[fs]$/.test(b.subarray(8, 12).toString("latin1")),
};
const byCodeUnit = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

const { GITHUB_REPOSITORY_OWNER, GITHUB_TOKEN } = process.env;
const owner = process.argv[2] || GITHUB_REPOSITORY_OWNER;
if (!owner) {
  console.error("error: owner required (arg or GITHUB_REPOSITORY_OWNER)");
  process.exit(1);
}

const headers = {
  "User-Agent": "portfolio-sync",
  "X-GitHub-Api-Version": "2022-11-28",
  ...(GITHUB_TOKEN ? { Authorization: `Bearer ${GITHUB_TOKEN}` } : {}),
};

async function gh(url, accept = "application/vnd.github+json") {
  let res;
  try {
    res = await fetch(url, { headers: { ...headers, Accept: accept } });
  } catch (e) {
    throw Object.assign(new Error(`network error for ${url} (${e.message})`), { transient: true });
  }
  if (!res.ok) throw Object.assign(new Error(`${res.status} ${res.statusText} for ${url}`), { status: res.status, transient: res.status !== 404 });
  return res;
}

async function findRepos() {
  const repos = [];
  for (let page = 1; page <= 10; page++) {
    const q = encodeURIComponent(`user:${owner} topic:portfolio is:public`);
    const res = await gh(`${API}/search/repositories?q=${q}&per_page=100&page=${page}`);
    const data = await res.json();
    if (data.incomplete_results) throw new Error("GitHub search returned incomplete_results");
    repos.push(...data.items);
    if (data.items.length < 100) break;
  }
  return repos.sort((a, b) => byCodeUnit(a.name, b.name));
}

const isDim = (v) => Number.isInteger(v) && v > 0;

// Returns a list of "field: problem" strings; empty means valid.
function validate(d) {
  const errs = [];
  if (d === null || typeof d !== "object" || Array.isArray(d)) return ["(root): must be an object"];
  const allowed = ["$schema", "id", "name", "blurb", "stack", "href", "hrefLabel", "image", "order"];
  for (const k of Object.keys(d)) if (!allowed.includes(k)) errs.push(`${k}: unknown field`);
  if (d.$schema !== undefined && typeof d.$schema !== "string") errs.push("$schema: must be a string");
  if (!isStr(d.id, 1, 60) || !SLUG_RE.test(d.id)) errs.push("id: must be a lowercase slug (a-z, 0-9, hyphens), max 60");
  if (!isStr(d.name, 1, 80)) errs.push("name: required string, 1-80 chars");
  if (!isStr(d.blurb, 1, 220)) errs.push("blurb: required string, 1-220 chars");
  if (!Array.isArray(d.stack) || d.stack.length < 1 || d.stack.length > 8 || !d.stack.every((s) => isStr(s, 1, 40)))
    errs.push("stack: required array of 1-8 strings (1-40 chars each)");
  if (d.href !== null) {
    let ok = typeof d.href === "string" && /^https?:\/\//.test(d.href);
    if (ok) {
      try {
        new URL(d.href);
      } catch {
        ok = false;
      }
    }
    if (!ok) errs.push("href: must be an http(s) URL or null");
  }
  if (!isStr(d.hrefLabel, 1, 40)) errs.push("hrefLabel: required string, 1-40 chars");
  if (d.image !== null) {
    const i = d.image;
    if (i === undefined || typeof i !== "object" || Array.isArray(i)) errs.push("image: required object or null");
    else {
      for (const k of Object.keys(i)) if (!["path", "width", "height"].includes(k)) errs.push(`image.${k}: unknown field`);
      if (typeof i.path !== "string" || !IMAGE_RE.test(i.path) || i.path.startsWith("/") || i.path.includes("..") || i.path.includes(":"))
        errs.push("image.path: relative repo path ending in png/jpg/jpeg/webp/gif/avif, no '..'");
      if (!isDim(i.width)) errs.push("image.width: positive integer");
      if (!isDim(i.height)) errs.push("image.height: positive integer");
    }
  }
  if (d.order !== undefined && (!Number.isInteger(d.order) || d.order < 0)) errs.push("order: must be an integer >= 0");
  return errs;
}

async function processRepo(repo) {
  const base = `${API}/repos/${repo.full_name}/contents`;
  // Resolve the commit once so metadata and image come from the same snapshot.
  let sha;
  try {
    sha = (await (await gh(`${API}/repos/${repo.full_name}/commits/${encodeURIComponent(repo.default_branch)}`)).json()).sha;
  } catch (e) {
    throw Object.assign(new Error(`${repo.full_name}: cannot resolve ${repo.default_branch} (${e.message})`), { transient: true });
  }
  const ref = `?ref=${sha}`;
  let raw;
  try {
    raw = await (await gh(`${base}/portfolio.json${ref}`, "application/vnd.github.raw+json")).text();
  } catch (e) {
    if (e.status === 404) return null; // topic set but no portfolio.json yet: not opted in
    throw Object.assign(new Error(`${repo.full_name}: cannot fetch portfolio.json (${e.message})`), { transient: true });
  }
  let data;
  try {
    data = JSON.parse(raw);
  } catch (e) {
    throw new Error(`${repo.full_name}: portfolio.json is not valid JSON (${e.message})`);
  }
  const errs = validate(data);
  if (errs.length) throw new Error(`${repo.full_name}: invalid portfolio.json\n  - ${errs.join("\n  - ")}`);

  let image = null;
  let imageFile = null;
  let imageBuf = null;
  if (data.image) {
    const encoded = data.image.path.split("/").map(encodeURIComponent).join("/");
    try {
      const res = await gh(`${base}/${encoded}${ref}`, "application/vnd.github.raw+json");
      if (Number(res.headers.get("content-length")) > MAX_IMAGE_BYTES) throw new Error("file exceeds 5 MB");
      imageBuf = Buffer.from(await res.arrayBuffer());
    } catch (e) {
      throw Object.assign(new Error(`${repo.full_name}: image.path: cannot download "${data.image.path}" (${e.message})`), {
        transient: e.transient === true,
      });
    }
    if (imageBuf.length > MAX_IMAGE_BYTES) throw new Error(`${repo.full_name}: image.path: file exceeds 5 MB`);
    const ext = path.extname(data.image.path).toLowerCase().replace(".jpeg", ".jpg");
    if (!MAGIC[ext]?.(imageBuf)) throw new Error(`${repo.full_name}: image.path: content is not a valid ${ext} image`);
    imageFile = `${data.id}${ext}`;
    image = { src: `/images/projects/${imageFile}`, width: data.image.width, height: data.image.height };
  }

  const entry = {
    id: data.id,
    name: data.name,
    blurb: data.blurb,
    stack: data.stack,
    href: data.href,
    hrefLabel: data.hrefLabel,
    repo: repo.html_url,
    image,
  };
  if (data.order !== undefined) entry.order = data.order;
  return { entry, imageFile, imageBuf };
}

const repos = await findRepos().catch((e) => {
  console.error(`error: repo search failed: ${e.message}`);
  process.exit(1);
});
console.log(`Found ${repos.length} repo(s) with topic "portfolio" for ${owner}`);

// Previous output, used to carry over repos that fail transiently (network/5xx/rate limit).
let previous = [];
try {
  previous = JSON.parse(await readFile(OUT_JSON, "utf8"));
} catch {
  /* no previous output */
}
// An empty search while we already have synced projects is far more likely a GitHub hiccup than every repo opting out.
if (repos.length === 0 && previous.some((p) => p.repo)) {
  console.error("error: search returned 0 repos but previous output has synced projects; refusing to overwrite");
  process.exit(1);
}
const prevByRepo = new Map(previous.map((p) => [p.repo, p]));

const results = [];
const seen = new Set();
let optedIn = 0;
let invalid = 0;
let carried = 0;
for (const repo of repos) {
  try {
    const r = await processRepo(repo);
    if (r === null) {
      console.warn(`  WARN ${repo.full_name}: has topic "portfolio" but no portfolio.json; ignored`);
      continue;
    }
    optedIn++;
    if (seen.has(r.entry.id)) throw new Error(`${repo.full_name}: id: duplicate id "${r.entry.id}", skipped`);
    seen.add(r.entry.id);
    results.push(r);
    console.log(`  ok   ${repo.full_name} -> ${r.entry.id}`);
  } catch (e) {
    const prev = e.transient ? prevByRepo.get(repo.html_url) : undefined;
    optedIn++;
    if (prev) {
      if (seen.has(prev.id)) continue;
      seen.add(prev.id);
      carried++;
      results.push({ entry: prev, imageFile: prev.image ? path.basename(prev.image.src) : null, imageBuf: null });
      console.warn(`  KEEP ${e.message}\n       transient error: carrying over previous entry "${prev.id}"`);
    } else {
      invalid++;
      console.error(`  SKIP ${e.message}`);
    }
  }
}

// No opted-in repos (topic + portfolio.json) is a legitimate state (e.g. before any repo opts in, or after the last
// one opts out): write an empty list and succeed so the daily cron stays green.
// Opted-in repos found but none valid is treated as a real problem: keep existing output and fail.
if (optedIn > 0 && results.length === 0) {
  console.error("error: no valid portfolio entries found; leaving existing output untouched");
  process.exit(1);
}
if (optedIn === 0) console.warn("warning: no repos with a portfolio.json opted in; writing empty list");

const cmp = (a, b) => {
  const ao = a.order ?? Infinity;
  const bo = b.order ?? Infinity;
  if (ao !== bo) return ao < bo ? -1 : 1;
  return byCodeUnit(a.name, b.name) || byCodeUnit(a.id, b.id);
};
const entries = results.map((r) => r.entry).sort(cmp);

await mkdir(IMG_DIR, { recursive: true });
for (const r of results) if (r.imageFile && r.imageBuf) await writeFile(path.join(IMG_DIR, r.imageFile), r.imageBuf);
await writeFile(OUT_JSON, JSON.stringify(entries, null, 2) + "\n");

// Remove images from projects no longer synced (directory is script-owned).
const keep = new Set(results.map((r) => r.imageFile).filter(Boolean));
// Skipped when any repo was carried over after a fetch error, so a flaky run never deletes images.
for (const d of carried > 0 ? [] : await readdir(IMG_DIR, { withFileTypes: true })) {
  if (d.isFile() && d.name !== ".gitkeep" && !keep.has(d.name)) await rm(path.join(IMG_DIR, d.name));
}
console.log(`Wrote ${entries.length} project(s) to src/lib/projects.generated.json`);
if (invalid > 0) {
  // Partial success is still success: valid entries were written (and transient failures kept their last-known
  // entry), so exit 0 and let the commit step publish them. Only "everything failed" exits non-zero (above).
  console.warn(`warning: ${invalid} opted-in repo(s) skipped as invalid; see SKIP lines above`);
  if (process.env.GITHUB_ACTIONS) console.log(`::warning::${invalid} portfolio repo(s) skipped as invalid`);
}
