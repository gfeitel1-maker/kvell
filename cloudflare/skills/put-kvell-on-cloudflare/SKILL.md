---
name: put-kvell-on-cloudflare
description: Put Kvell on a center's own Cloudflare account, with Cloudflare Access signing its admins in, on the free plan. Use when a center picks Cloudflare from the menu, or to put a newer Kvell on an account that already has it.
---

# Put Kvell on a center's Cloudflare account

First read [the rules for every skill](../../../skills/README.md#rules-for-every-section), [every part's](../../../MENU.md#rules-for-every-part) and [this part's sheet](../README.md).

For an agent or a builder with a shell and Node, in the kvell folder, working with someone from the
center who can sign in to its Cloudflare account. What it promises is `docs/protocol/cloud.md`
(CLOUD-1 to CLOUD-6). Done for real once, on 2026-12-12, on the builders' own account, at its
`workers.dev` address.

**Whose step is whose.** The center makes its Cloudflare account and agrees to Cloudflare's terms;
the center chooses who may sign in. A builder or agent never makes the account, accepts terms, types
the center's password, or adds a card. If Cloudflare asks for any of these, stop and hand that step to
the center's person, saying what the screen asks.

**What it costs.** Nothing, on Cloudflare's free plan: Workers, a Durable Object kept in SQLite, and
Access for up to 50 people. Cloudflare may still ask for a card, or to set up Zero Trust, before
Access works; that is the center's to decide (above).

1. **Start from a checked commit:** the one to put there (`main`, or the center's own copy), with every check in
   [update-every-part](../../../skills/change/update-every-part/SKILL.md) steps 3 and 4 passing. Note
   the commit (`git rev-parse HEAD`).
2. **Install and build.** `(cd cloudflare && npm install)` once, then `npm run cloudflare:build`.
   Then, in `cloudflare/`, `npx wrangler deploy --dry-run`: it should end without an error and send
   nothing.
3. **Sign the local tool in to the center's account,** on the center's yes: in `cloudflare/`,
   `npx wrangler login` opens Cloudflare in the browser, where the center's person signs in and allows
   it. Then `npx wrangler whoami` names the account: check it is the center's, never the builders'.
   Note the center's account ID it shows: every `deploy` and `secret put` below starts with
   `CLOUDFLARE_ACCOUNT_ID=<that id>`, so none falls back to another account the tool can reach.
4. **Look before putting it there.** In the center's dashboard, Workers & Pages: if a Worker named
   `kvell` is already there, this is a newer Kvell going onto it: download a Kvell file from Setup, "Back
   up or move", first; step 5 keeps its records, its Access and its settings, so after it skip steps
   6 and 7. If something else of theirs is named `kvell`, stop and ask.
5. **Put it there.** In `cloudflare/`, `CLOUDFLARE_ACCOUNT_ID=<id> npx wrangler deploy`. It prints
   Kvell's address, ending in `.workers.dev`. The first time, Kvell answers nobody yet:
   `curl -s -o /dev/null -w '%{http_code}\n' <address>` says `403` (CLOUD-1). A newer Kvell going onto
   an old one says `302`, as in step 8, because Access is already in front.
6. **Turn Access on in front of it.** In the center's dashboard: Workers & Pages, `kvell`, Settings,
   Domains & Routes; on the `workers.dev` line, the Cloudflare Access option ("Manage Worker access").
   - Scope: **All traffic**.
   - Authentication policy, as the center chooses: **Email domain** with the center's own email
     domain, when every admin has an address there; or **Cloudflare account**, when only members of
     the account should get in. Never a shared domain such as `gmail.com`, which lets in everyone
     who has one. Someone is never added to the account only to use Kvell: that opens the dashboard
     to them too. Letting in single addresses needs Cloudflare's Zero Trust set up on the account;
     that isn't written here yet.
   - Session duration: 24 hours. Then **Apply Access**.
   It shows two values, neither secret: the audience tag (AUD), and an address like
   `https://<team>.cloudflareaccess.com/cdn-cgi/access/certs`.
7. **Give Kvell the two values and the overseers,** in `cloudflare/`, each sent on its own so it is
   kept in Cloudflare, never in a file:
   - `printf '%s' 'https://<team>.cloudflareaccess.com' | CLOUDFLARE_ACCOUNT_ID=<id> npx wrangler secret put ACCESS_TEAM_DOMAIN`
     (the address from step 6 without `/cdn-cgi/access/certs`);
   - `printf '%s' '<the audience tag>' | CLOUDFLARE_ACCOUNT_ID=<id> npx wrangler secret put ACCESS_AUD`;
   - `printf '%s' '<emails, separated by commas, or everyone>' | CLOUDFLARE_ACCOUNT_ID=<id> npx wrangler secret put KVELL_OVERSEERS`,
     as the center says (CLOUD-4). Empty, nobody oversees every location.
   They stay when Kvell is put there again.
8. **Check Access is in front.** `curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' <address>`
   now says `302` and a `cloudflareaccess.com` login address; `curl -s <the certs address>` answers
   with `keys`. A `403` means Access isn't in front: go back to step 6. This doesn't check step 7's
   values; step 9 does.
9. **The center signs in.** The center's person opens the address, signs in as Access asks, and sees
   Today with "Set up Kvell" (or just their day, when Kvell was there before). If Kvell says "Sign in to Kvell
   to go on" after they signed in, a value in step 7 is wrong: send it again. Never sign in as one
   of them.
   Then work through Today's "Set up Kvell" card with them (each row links to where that item is
   filled in), or its "Already use Kvell? Open a Kvell file" with the center's
   own file. Made-up records never go into a center's place.
10. **Sign the local tool out.** `npx wrangler logout`, so the builder's computer keeps no way into
    the center's account.
11. **Hand over:** the address, the commit, who Access lets in and where to change it (step 6's
    screen), who oversees (step 7), how to back up (Setup, "Back up or move"), and what
    [this part's sheet](../README.md) says doesn't work here yet.

**Taking it back.** The center deletes the Worker `kvell` in its dashboard, which deletes what it
keeps too: download a Kvell file first. Turning Access off is on step 6's screen.
