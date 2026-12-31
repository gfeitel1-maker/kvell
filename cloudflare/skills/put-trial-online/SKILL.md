---
name: put-trial-online
description: Use for an approved update to the original synthetic trial site. Excludes the combined preview and owner installations.
---

# Put the trial site online

## When to use

Publish the original synthetic trial only.

## Inputs

Approved revision, original trial Worker, confirmed builder account and previous version.

First read [the rules for every skill](../../../skills/README.md#rules-for-every-section), [every part's](../../../MENU.md#rules-for-every-part) and [this part's sheet](../README.md).

## Allowed changes

Replace only the trial assets. Keep installation data and other previews untouched.

## Execute

For an agent or a builder with a shell and Node, in the kvell folder. What it promises is
`docs/protocol/cloud.md` (CLOUD-580 to CLOUD-582): the whole app on the example centers, in the
visitor's browser only, kept nowhere. It is its own Worker, `kvell-try`, serving files only
(`cloudflare/trial/wrangler.jsonc`); it never touches Kvell on Cloudflare (`kvell`) or anything it keeps.

After a merge, putting main live on the builders' own places (the trial among them) is
[deploy-main](../../../skills/deliver/deploy-main/SKILL.md); it follows the steps here for the trial.

**Whose yes.** The trial site is open to anyone with the link: the project's owner said yes to that (D202). It goes on
the builders' own account only, never a center's. Opening anything else to people who aren't signed in
still needs its own yes (rule 6).

1. **Start from a checked commit:** `main` after the change merged, with every GitHub check passed.
   Note the commit (`git rev-parse HEAD`).
2. **Install and build.** Node 22.13 or newer (`.nvmrc`'s is 22.23.5); `(cd cloudflare && npm install)` once, then `npm run trial:build` (into
   `cloudflare/trial/public/`) and `node --no-warnings --test cloudflare/trial/trial.test.mjs`: three
   passing.
3. **Try it here.** `npm run trial:dev` (in the background) serves it at `http://localhost:8787`. Open
   it: the demo center's This week on today's date (on a weekend, "Not open today" and the next open day,
   D255), its absences, requests and messages around that day; above it one slim bar across the top with
   the title "Kvell (preview)" and the "Example center" picker, in the house's type and colours, the list of
   screens right under it (D254), and no line describing the center, its data or what a reload does (D228). Choose another center, mark someone
   out, cover them and send the message from To send: each says it was saved, and the browser's console
   shows no error (none refused by the page's Content-Security-Policy either). Reload: the center is back as it began. Stop it.
4. **Dry run.** In `cloudflare/`, `npx wrangler deploy --config trial/wrangler.jsonc --dry-run`: it
   says it read 7 files and found no bindings, ends without an error and sends nothing.
5. **Check the account.** In `cloudflare/`, `npx wrangler whoami` (or `npx wrangler login` first, the
   builder signing in themselves): it must name the builders' own account. Note its account ID.
6. **Put it there.** In `cloudflare/`,
   `CLOUDFLARE_ACCOUNT_ID=<the builders' account ID> npx wrangler deploy --config trial/wrangler.jsonc`.
   It prints the address, `https://kvell-try.<the account's subdomain>.workers.dev`. A newer one goes
   over the old one the same way; nothing was kept there to lose.
7. **Check it online.**
   - `curl -sI <address>` says `200`, with a `content-security-policy` line that has
     `connect-src 'self'` and `frame-ancestors 'none'`.
   - Open the address in a browser with its developer tools' Network tab open, and do step 3's walk
     again: every request goes to the address itself (the page, `app.js`, `kvell-page.css`, `kvellRules.wasm`, the icons)
     and none anywhere else; Application, Storage shows nothing kept for the site.
   - Kvell on Cloudflare is untouched: `curl -s -o /dev/null -w '%{http_code}\n' <kvell's address>` still
     says `302` (Access in front).
8. **Say what was done:** the address, the commit, and what was checked.

**Taking it down,** only when the project's owner asks. In `cloudflare/`,
`CLOUDFLARE_ACCOUNT_ID=<id> npx wrangler delete --config trial/wrangler.jsonc` deletes the Worker
`kvell-try` and nothing else. Anyone with the link then gets nothing.

## Verify

Open the trial in a fresh session and confirm sample data resets on reload.

## Recover

Check the active version before retrying. If the wrong data appears, stop exposure and escalate immediately.

## Hand back

Give the trial URL, active version and observed reset result.
