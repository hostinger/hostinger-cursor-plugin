# Hostinger Connector for Cursor

Official Cursor plugin for [Hostinger](https://hostinger.com/) — deploy and manage Hostinger websites, WordPress, Agency Plan sites, domains, DNS, VPS, and subscriptions without leaving Cursor.

The plugin wires the official [`@hostinger/mcp`](https://www.npmjs.com/package/@hostinger/mcp) server into Cursor, plus a set of skills, rules, an agent, and a command so the agent can take real actions on your Hostinger account.

---

## What it does

- Troubleshoot a site that is down, slow, erroring or failing to build, and apply the fix.
- Connect a domain end to end — DNS without losing email records, SSL, HTTPS redirect.
- Deploy static sites, Node.js apps, PHP apps and WordPress plugins or themes; set up Git auto-deploy, environment variables and databases.
- Keep WordPress updated and secure across one site or all of them.
- Audit the whole hosting account and get a prioritised to-do list.
- Migrate a site from another host, testing it before DNS moves.
- Manage domains, DNS, VPS, subscriptions, ecommerce, email and email marketing.

---

## Install

### One-click (Cursor Marketplace)

[Install Hostinger Connector in Cursor](cursor://anysphere.cursor-deeplink/plugin/install?repo=hostinger/hostinger-cursor-plugin)

### From Cursor chat

```
/add-plugin hostinger-cursor-plugin
```

Install from the marketplace rather than from the GitHub URL: an `/add-plugin https://github.com/...` install can stay on the commit it was installed from and miss later updates.

### Requirements

Nothing to install. The plugin connects Cursor to Hostinger's hosted MCP server, `https://mcp.hostinger.com`, over Streamable HTTP.

---

## Auth setup

**No token needed.** The first time Cursor connects, it opens your browser to sign in to Hostinger with OAuth. Cursor keeps the sign-in and refreshes it, so you sign in once.

### CI and API token

The hosted server accepts only the OAuth sign-in, not API tokens. For CI, scripts, or to use an API token, run the [`@hostinger/mcp`](https://www.npmjs.com/package/@hostinger/mcp) npm package locally instead, as its [README](https://github.com/hostinger/mcp#ci-and-api-token) describes, and give it the token in `HOSTINGER_API_TOKEN`. Deploying files from this machine with `hosting_deploy` and a `path` also needs the local package: the hosted server deploys Git repositories, and the skills upload local files another way.

Never commit a token. The plugin ships a `beforeShellExecution` hook that inspects the staged diff and blocks a `git commit` carrying what looks like a literal token. The hook fails open: if it can't read the diff, it allows the commit rather than blocking all of your commits.

---

## MCP server

The plugin connects one MCP server, `hostinger` (`https://mcp.hostinger.com`), which covers every product area. It exposes three tools — `search`, `execute` and `multi-execute` — over every operation in the catalog, and a `multi-execute` batch can chain operations from different areas.

| Operation prefix | Covers |
|---|---|
| `hosting_` | Shared and Cloud websites, Node.js builds and deployments, databases, cron, PHP, SSL, files, Git |
| `wordpress_` | WordPress installations, plugins, themes, core, LiteSpeed cache, maintenance mode |
| `agency-hosting_` | Agency Plan websites, deploys, databases, SSL, PHP, metrics |
| `domains_` | Availability, registration, transfers, locks, forwarding, WHOIS |
| `dns_` | Zone records, snapshots, validation |
| `billing_` | Subscriptions, auto-renewal, payment methods, catalog, orders |
| `reach_` | Contacts, segments, email marketing profiles |
| `ecommerce_` | Stores, products, sales channels, shipping |
| `vps_` | Virtual machines, firewalls, snapshots, backups, SSH keys, metrics |
| `mail_` | Email orders, mailboxes, aliases, forwarders, catch-alls, autoreplies, mail logs, webhooks, Mail API tokens |
| `horizons_` | Hostinger Horizons websites: create, edit, build, publish |
| `gpu_` | GPU instances, exposed services, metrics |

The `mail_` operations set up email. To read or send messages, create a token with `mail_api-tokens_create` and use it with the [Hostinger Mail API](https://api.mail.hostinger.com/).

Operation names follow the API — `hosting_websites_list`, `dns_records_list`, `billing_subscriptions_list` — and the prefix tells you which product area the operation belongs to. For the full catalog, see [`scripts/mcp-tools.json`](scripts/mcp-tools.json) or [hostinger/mcp](https://github.com/hostinger/mcp).

### Already using the VS Code extension?

The extension writes its own Hostinger servers into `~/.cursor/mcp.json` for whichever IDE it detects. If you run both the extension and this plugin in Cursor, you'll get two copies of every Hostinger tool. Pick one: keep the plugin for Cursor, or disconnect the extension from Cursor's config.

---

## What the API can't do

Worth knowing up front, because the agent will tell you rather than inventing a tool:

- **No raw access or PHP error logs.** Build, Node.js runtime and cron output are available; HTTP access logs and PHP error logs live in hPanel only.
- **No website backups.** VPS backups and snapshots are exposed; backups for Shared, Cloud and Agency websites are not.
- **No CPU or memory metrics for Shared and Cloud plans.** Agency Plan orders have them.
- **No on-demand DNS snapshots.** Hostinger creates them automatically. You can list, read, and restore them, but not trigger one.

---

## Available skills

Invoke a skill with `/<name>` in chat, or let the agent pick it from your request.

| Skill | What it does |
|---|---|
| [`troubleshoot-website`](skills/troubleshoot-website/SKILL.md) | One site, one symptom — down, slow, 5xx, SSL warning, failed build — to a named cause and a fix. |
| [`connect-domain`](skills/connect-domain/SKILL.md) | Attach a domain, point DNS at Hostinger without losing `MX`/`TXT` records, install SSL, verify. |
| [`deploy-to-hosting`](skills/deploy-to-hosting/SKILL.md) | Deploy an existing project the right way; Git auto-deploy, environment variables, databases. |
| [`maintain-wordpress`](skills/maintain-wordpress/SKILL.md) | Check core, plugins and themes for updates and vulnerabilities; update safely, site by site. |
| [`audit-hosting`](skills/audit-hosting/SKILL.md) | Read-only review of the whole hosting account with a prioritised to-do list. |
| [`migrate-to-hosting`](skills/migrate-to-hosting/SKILL.md) | Move a site from another host; test the copy before DNS moves. |
| [`hostinger-headless`](skills/hostinger-headless/SKILL.md) | Build a new site from a prompt — hosting, domain, optional store or WordPress backend, deploy. |

The skills come from [hostinger/mcp](https://github.com/hostinger/mcp) and are synced into `skills/` by `scripts/sync-skills.mjs` — change them upstream, not here.

## Rules

- [`prefer-mcp-tools`](rules/prefer-mcp-tools.mdc) — use the MCP servers instead of `curl` / `ssh` / one-off scripts, how `search` / `execute` / `multi-execute` work, and which operation prefix covers what. Always on.
- [`confirm-destructive-actions`](rules/confirm-destructive-actions.mdc) — require explicit confirmation before any mutating operation. Always on.

## Agents

- [`hostinger-deployment-reviewer`](agents/hostinger-deployment-reviewer.md) — pre-flight checklist for a planned deployment.

## Commands

- [`/hostinger-status`](commands/hostinger-status.md) — one-screen snapshot of websites, builds, domains, VPS, and subscriptions.

---

## Development

```bash
# Validate the plugin manifest and component frontmatter
node scripts/validate-template.mjs

# Assert every MCP operation named in the docs actually exists
node scripts/check-tool-names.mjs

# Refresh the operation catalog after the MCP server ships new operations
node scripts/sync-mcp-tools.mjs

# Refresh skills/ from the latest published server, a version, or a local skills directory
node scripts/sync-skills.mjs
node scripts/sync-skills.mjs 2.5.0
node scripts/sync-skills.mjs ../public-api-generator/mcp/assets/skills
```

`scripts/mcp-tools.json` is a checked-in snapshot of the published server's operation catalog, so `check-tool-names.mjs` runs offline in CI. `skills/` is generated the same way and is replaced wholesale on every sync. The `mcp-sync` workflow (daily, or on demand from the Actions tab) refreshes both from the latest `@hostinger/mcp` release and opens a `chore/mcp-sync` PR.

Cursor doesn't pick up `main` on its own: the Marketplace listing is pinned to a commit, and Cursor re-syncs it when asked at marketplace-publishing@cursor.com. Don't resubmit at cursor.com/marketplace/publish; that creates a duplicate listing. The `listing-drift` workflow (Mondays, or on demand) opens an issue labelled `listing-drift` when the listing is missing a plugin version that's been on `main` for more than 30 days, or can't be read, and closes it once the listing catches up. An open `listing-drift` issue means: email marketplace-publishing@cursor.com asking to re-sync plugin `hostinger` to the commit and version the issue names. Cursor's queue can take weeks, so the issue stays open until the listing catches up with `main`'s version. To preview the check locally, run `DRY_RUN=1 node scripts/check-listing-drift.mjs`.

---

## Links

- MCP server source: https://github.com/hostinger/mcp
- MCP server on npm: https://www.npmjs.com/package/@hostinger/mcp
- Hostinger VS Code extension: https://open-vsx.org/extension/hostinger/hostinger-connector
- Hostinger API docs: https://developers.hostinger.com
- Hostinger: https://hostinger.com/

## License

MIT — see [`LICENSE`](LICENSE).
