---
name: headless-connect-cursor
description: "Specific Cursor Hostinger MCP Server connection instructions for the Hostinger Headless flow."
---

## Goals

- Make Hostinger MCP tools and Skills available in Cursor.
- Don't provision hosting, create stores, install WordPress, or deploy by hand here — the skill does all of that. This entry stops at signed in and checking that Hostinger MCP and skills are reachable.

## Step 1 — Make the MCP tools available

The later stages drive the Hostinger connector through Cursor's native MCP tools.
Check **both** tool groups (hosting and ecommerce), as *Check both tool groups* in
`connect/SKILL.md` says: one search tool of the hosted server finds both, "list websites" →
`hosting_websites_list` and "list stores" → `ecommerce_stores_list`.

With the Hostinger plugin's tools, both groups found → use them and move on. The plugin brings the
hosted Hostinger server with it: use only that server's tools and add no other MCP server.

**Signed out or turned off.** When the Hostinger plugin is installed (it is, when this skill came with
it) and its tools are missing, its server is off or not signed in yet. Ask the user, in one line, to
open Cursor Settings → MCP, turn on the Hostinger plugin's server and approve the Hostinger sign-in,
then reply `done`, and end your turn. On the next turn check both groups again and move on. Still
missing → write `connect.json` and follow *register, restart, resume* in `connect/SKILL.md`: ask the
user to fully quit and reopen Cursor, then paste the same prompt.

Never spawn the server yourself or write a JSON-RPC client to reach it. Every connector call must be a native MCP tool call.

## Step 2 — Hand off

The skills are already in place: Phase 1 of `connect/SKILL.md` found `<skill>` and its
`<skill>/VERSION` stamp. Go back to `connect/SKILL.md`, Phase 4.
