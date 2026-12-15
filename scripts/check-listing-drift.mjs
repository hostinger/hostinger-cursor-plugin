#!/usr/bin/env node
/**
 * Open, update or close one `listing-drift` issue when the Cursor Marketplace
 * listing lags behind main. Run weekly by .github/workflows/listing-drift.yml.
 *
 *   GITHUB_TOKEN=... node scripts/check-listing-drift.mjs
 *   DRY_RUN=1 node scripts/check-listing-drift.mjs                 # print, write nothing
 *   DRY_RUN=1 LISTED_REF_OVERRIDE=<sha> node scripts/check-listing-drift.mjs
 *   DRY_RUN=1 LISTING_URL=https://cursor.com/nope node scripts/check-listing-drift.mjs
 *
 * Cursor never pulls updates from this repo: a listing is pinned to a commit
 * and Cursor re-syncs it when asked at marketplace-publishing@cursor.com. The listing counts as lagging when main's
 * plugin version differs from the listed one and the oldest unlisted change to
 * .cursor-plugin/plugin.json is older than LIMIT_DAYS. CI- and docs-only
 * commits don't bump the version, so they never ask Cursor for a re-sync. A
 * listing that can't be fetched or parsed opens the issue too, so the check
 * never passes silently.
 */

import process from "node:process";
import { setTimeout as sleep } from "node:timers/promises";

const REPO = process.env.GITHUB_REPOSITORY || "hostinger/hostinger-cursor-plugin";
const LISTING_URL = process.env.LISTING_URL || "https://cursor.com/marketplace/hostinger";
const MANIFEST = ".cursor-plugin/plugin.json";
const LIMIT_DAYS = 30;
const LABEL = "listing-drift";
// Arnas, as the publisher, emails Cursor for a re-sync; an unreadable listing is a fix to this script.
const CURSOR_EMAIL = "marketplace-publishing@cursor.com";
const ASSIGNEE = { lagging: "ArnasDon", unreadable: "eylul-guleryuz" };
const DRY_RUN = Boolean(process.env.DRY_RUN);
const TOKEN = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
const RUN_URL = process.env.GITHUB_RUN_ID
  ? `${process.env.GITHUB_SERVER_URL}/${REPO}/actions/runs/${process.env.GITHUB_RUN_ID}`
  : null;
const DAY_MS = 24 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 30_000;

if (!TOKEN && !DRY_RUN) {
  console.error("GITHUB_TOKEN is required unless DRY_RUN is set.");
  process.exit(1);
}

class Unreadable extends Error {}

async function github(method, path, body) {
  const res = await fetch(`https://api.github.com${path}`, {
    method,
    headers: {
      accept: "application/vnd.github+json",
      "x-github-api-version": "2022-11-28",
      "user-agent": "hostinger-listing-drift",
      ...(TOKEN && { authorization: `Bearer ${TOKEN}` }),
      ...(body && { "content-type": "application/json" }),
    },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) {
    const err = new Error(`${method} ${path}: HTTP ${res.status} ${await res.text()}`);
    err.status = res.status;
    throw err;
  }
  return res.status === 204 ? null : res.json();
}

const short = (sha) => sha.slice(0, 7);

// ---- Reading the listing and main ----

// The page embeds its data as JSON inside a script string, so quotes are
// usually escaped (\"gitRef\":\"...\"). Read gitRef from the same object as
// our gitUrl, in either key order.
function parseListedRef(html) {
  const text = html.replaceAll('\\"', '"');
  const url = `"https://github.com/${REPO}`;
  const refs = new Set();
  for (let at = text.indexOf(url); at !== -1; at = text.indexOf(url, at + 1)) {
    if (!/^(\.git)?\/?"/.test(text.slice(at + url.length, at + url.length + 6))) continue; // a /blob/ link
    if (!/"gitUrl"\s*:\s*$/.test(text.slice(Math.max(0, at - 40), at))) continue;
    const start = text.lastIndexOf("{", at);
    const end = text.indexOf("}", at);
    const ref = text.slice(start, end === -1 ? undefined : end).match(/"gitRef"\s*:\s*"([0-9a-f]{7,40})"/i);
    if (ref) refs.add(ref[1].toLowerCase());
  }
  if (refs.size === 0) {
    throw new Unreadable(`no \`gitRef\` for \`gitUrl\` https://github.com/${REPO} on the page`);
  }
  if (refs.size > 1) {
    throw new Unreadable(`the page lists several refs for ${REPO}: ${[...refs].join(", ")}`);
  }
  return [...refs][0];
}

async function fetchListingPage() {
  let last;
  for (let attempt = 1; attempt <= 3; attempt++) {
    if (attempt > 1) await sleep(10_000 * (attempt - 1));
    try {
      const res = await fetch(LISTING_URL, {
        headers: { "user-agent": "hostinger-listing-drift" },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (res.ok) return await res.text();
      last = `${LISTING_URL} answered HTTP ${res.status}`;
      if (res.status < 500 && res.status !== 429) break;
    } catch (err) {
      last = `fetching ${LISTING_URL} failed: ${err.cause?.message ?? err.message}`;
    }
  }
  throw new Unreadable(last);
}

async function versionAt(ref) {
  try {
    const file = await github("GET", `/repos/${REPO}/contents/${MANIFEST}?ref=${ref}`);
    return JSON.parse(Buffer.from(file.content, "base64").toString("utf8")).version;
  } catch (err) {
    if (err.status === 404 || err instanceof SyntaxError) {
      throw new Unreadable(`no readable ${MANIFEST} at ${short(ref)}`);
    }
    throw err;
  }
}

async function readState() {
  const listedRef = process.env.LISTED_REF_OVERRIDE || parseListedRef(await fetchListingPage());
  // Pin main once so every number below describes the same commit.
  const mainSha = (await github("GET", `/repos/${REPO}/commits/main`)).sha;
  let compare;
  try {
    compare = await github("GET", `/repos/${REPO}/compare/${listedRef}...${mainSha}?per_page=1`);
  } catch (err) {
    if (err.status === 404) throw new Unreadable(`the listed ref ${listedRef} isn't a commit in ${REPO}`);
    throw err;
  }
  const listed = compare.base_commit;
  const [listedVersion, mainVersion] = await Promise.all([versionAt(listed.sha), versionAt(mainSha)]);
  // Changes to the manifest on main since the listed commit, newest first.
  const since = listed.commit.committer.date;
  const changes = (
    await github("GET", `/repos/${REPO}/commits?sha=${mainSha}&path=${MANIFEST}&since=${since}&per_page=100`)
  ).filter((c) => c.sha !== listed.sha);
  const oldestChange = changes.at(-1);
  const oldest = oldestChange && {
    sha: oldestChange.sha,
    subject: oldestChange.commit.message.split("\n")[0],
    date: new Date(oldestChange.commit.committer.date),
  };
  const ageDays = oldest ? Math.floor((Date.now() - oldest.date) / DAY_MS) : 0;
  return {
    listedSha: listed.sha,
    listedVersion,
    mainSha,
    mainVersion,
    behindBy: compare.ahead_by,
    oldest,
    ageDays,
    lagging: listedVersion !== mainVersion && Boolean(oldest) && ageDays > LIMIT_DAYS,
  };
}

// ---- Deciding what to do (no I/O) ----

const commitLink = (sha) => `[\`${short(sha)}\`](https://github.com/${REPO}/commit/${sha})`;
const footer = () =>
  `\n---\nChecked ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC` +
  (RUN_URL ? ` by [this run](${RUN_URL})` : "") +
  ". This issue closes itself once the listing is back within the limit.";

function laggingIssue(s) {
  return {
    cause: "lagging",
    title: `Cursor Marketplace lists v${s.listedVersion}, main is v${s.mainVersion}`,
    body: `The [Cursor Marketplace listing](${LISTING_URL}) is more than ${LIMIT_DAYS} days behind \`main\`.

| | Commit | Version |
|---|---|---|
| Listed | ${commitLink(s.listedSha)} | ${s.listedVersion} |
| \`main\` | ${commitLink(s.mainSha)} | ${s.mainVersion} |

Oldest unlisted plugin change: ${commitLink(s.oldest.sha)} ${s.oldest.subject}, ${s.oldest.date.toISOString().slice(0, 10)} (${s.ageDays} days ago). \`main\` is ${s.behindBy} commits ahead of the listing.

**What to do:** Cursor never pulls updates from this repo: the listing is pinned to a commit and Cursor re-syncs it on request. Email ${CURSOR_EMAIL} asking to re-sync plugin \`hostinger\` from ${REPO} to commit \`${s.mainSha}\` (v${s.mainVersion}). Don't resubmit at cursor.com/marketplace/publish: that creates a duplicate listing. Cursor's queue can take weeks, so this issue stays open until the listing catches up with \`main\`'s version; the next weekly run (or a manual run of the \`listing-drift\` workflow) after that closes it.
${footer()}`,
  };
}

function unreadableIssue(reason) {
  return {
    cause: "unreadable",
    title: "Cursor Marketplace listing can't be read",
    body: `The \`listing-drift\` check couldn't tell which commit the [Cursor Marketplace listing](${LISTING_URL}) shows: ${reason}.

**What to do:** open the listing in a browser. If it's gone, email ${CURSOR_EMAIL} to ask why; don't resubmit at cursor.com/marketplace/publish, which creates a duplicate listing. If it's there, the page changed shape or blocked the runner: update \`parseListedRef\` or \`LISTING_URL\` in \`scripts/check-listing-drift.mjs\`, then run the \`listing-drift\` workflow to confirm.
${footer()}`,
  };
}

function closeComment(open, s) {
  const why = open.title.includes("can't be read")
    ? "is readable again"
    : `is back within ${LIMIT_DAYS} days of \`main\``;
  return (
    `The [Cursor Marketplace listing](${LISTING_URL}) ${why}: it lists ${commitLink(s.listedSha)} ` +
    `(v${s.listedVersion}), \`main\` is v${s.mainVersion}. Closing.${RUN_URL ? ` ([run](${RUN_URL}))` : ""}`
  );
}

/** @returns {{kind: "open"|"update"|"close"|"none", issue?: object, comment?: string}} */
function decide({ state, issue }, open) {
  if (issue) return { kind: open ? "update" : "open", issue };
  if (open) return { kind: "close", comment: closeComment(open, state) };
  return { kind: "none" };
}

// ---- Applying it ----

async function findOpenIssue() {
  const issues = await github(
    "GET",
    `/repos/${REPO}/issues?labels=${LABEL}&state=open&sort=created&direction=asc&per_page=100`,
  );
  return issues.find((i) => !i.pull_request) ?? null;
}

async function ensureLabel() {
  try {
    await github("GET", `/repos/${REPO}/labels/${LABEL}`);
  } catch (err) {
    if (err.status !== 404) throw err;
    await github("POST", `/repos/${REPO}/labels`, {
      name: LABEL,
      color: "d93f0b",
      description: "A marketplace listing lags behind main",
    });
  }
}

// Creating an issue with an unassignable login fails with 422; leave it unassigned instead.
async function assignable(login) {
  try {
    await github("GET", `/repos/${REPO}/assignees/${login}`);
    return [login];
  } catch (err) {
    if (err.status !== 404) throw err;
    console.log(`::warning::${login} can't be assigned in ${REPO}; leaving the issue unassigned.`);
    return [];
  }
}

async function apply(action, open) {
  if (action.kind === "none") return;
  if (action.kind === "close") {
    await github("POST", `/repos/${REPO}/issues/${open.number}/comments`, { body: action.comment });
    await github("PATCH", `/repos/${REPO}/issues/${open.number}`, { state: "closed", state_reason: "completed" });
    console.log(`Closed ${open.html_url}`);
    return;
  }
  const { cause, ...fields } = action.issue;
  const assignees = await assignable(ASSIGNEE[cause]);
  if (action.kind === "update") {
    await github("PATCH", `/repos/${REPO}/issues/${open.number}`, { ...fields, assignees });
    console.log(`Updated ${open.html_url}`);
    return;
  }
  await ensureLabel();
  const created = await github("POST", `/repos/${REPO}/issues`, { ...fields, labels: [LABEL], assignees });
  console.log(`Opened ${created.html_url}`);
}

async function check() {
  try {
    const state = await readState();
    console.log(
      `Listed ${short(state.listedSha)} (v${state.listedVersion}), main v${state.mainVersion}, ` +
        `${state.behindBy} commits behind` +
        (state.oldest ? `, oldest unlisted plugin change ${state.ageDays} days old (limit ${LIMIT_DAYS})` : ""),
    );
    return { state, issue: state.lagging ? laggingIssue(state) : null };
  } catch (err) {
    if (!(err instanceof Unreadable)) throw err;
    console.log(`Listing unreadable: ${err.message}`);
    return { issue: unreadableIssue(err.message) };
  }
}

const result = await check();
const open = await findOpenIssue();
const action = decide(result, open);
console.log(`Action: ${action.kind}${open && action.kind !== "open" && action.kind !== "none" ? ` #${open.number}` : ""}`);
if (action.issue) console.log(`\n# ${action.issue.title}\n\n${action.issue.body}`);
if (action.comment) console.log(`\n${action.comment}`);
if (!DRY_RUN) await apply(action, open);
