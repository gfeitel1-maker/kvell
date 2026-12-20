---
name: put-kvell-on-cloudflare
description: Put Kvell on a center's own Cloudflare account, with Cloudflare Access signing its admins in, on the free plan. Use when a center picks Cloudflare from the menu, or to put a newer Kvell on an account that already has it.
---

# Put Kvell on a center's Cloudflare account

First read [the rules for every skill](../../../skills/README.md#rules-for-every-section), [every part's](../../../MENU.md#rules-for-every-part) and [this part's sheet](../README.md).

For an agent or a builder with a shell and Node, in the kvell folder, working with someone from the
center who can sign in to its Cloudflare account. What it promises is `docs/protocol/cloud.md`
(CLOUD-1 to CLOUD-6). Done for real on 2026-12-12, and a newer Kvell put over it on 2026-12-20,
both on the builders' own account, at its `workers.dev` address.

**For a center's own account only.** The builders' own Kvell on Cloudflare, and the trial site, are
put live from main by [deploy-main](../../../skills/deliver/deploy-main/SKILL.md), not by this skill.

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
   - `printf '%s' '<emails, separated by commas>' | CLOUDFLARE_ACCOUNT_ID=<id> npx wrangler secret put KVELL_OVERSEERS`,
     as the center says (CLOUD-4): each overseer's own email, in full. Never `everyone`, `*` or a
     domain such as `@example.org`: Kvell then lets nobody oversee and writes "KVELL_OVERSEERS must
     list admins' emails" in the Worker's log (CLOUD-8). Empty, nobody oversees every location.
   They stay when Kvell is put there again.
8. **Check Access is in front.** `curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' <address>`
   now says `302` and a `cloudflareaccess.com` login address; `curl -s <the certs address>` answers
   with `keys`. A `403` means Access isn't in front: go back to step 6. This doesn't check step 7's
   values; step 9 does.
9. **The center signs in.** The center's person opens the address, signs in as Access asks, and sees
   the first setup's box (or This week, when Kvell was there before). If Kvell says "Sign in to Kvell
   to go on" after they signed in, a value in step 7 is wrong: send it again. Never sign in as one
   of them.
   Then work through the first setup with them (their spreadsheet in the box, then the four cards),
   or its "Open a Kvell file" with the center's own file. Made-up records never go into a center's place.
10. **Sign the local tool out.** `npx wrangler logout`, so the builder's computer keeps no way into
    the center's account.
11. **Hand over:** the address, the commit, who Access lets in and where to change it (step 6's
    screen), who oversees (step 7), how to back up (Setup, "Back up or move"), and what
    [this part's sheet](../README.md) says doesn't work here yet.

## The teacher form (only when the center asks for it)

A public page where teachers ask for time off without signing in (CLOUD-550, FORM). Kvell answers
anyone at exactly two addresses, `/form/<the form key>` and `/form/<the form key>/send`, and at
nothing else; the form key is a long secret only the center holds (D241, CLOUD-551), so the link is
private: without it, the form's addresses answer as any address that isn't there. Until the center
does the steps below, there is no key, Access keeps the addresses closed and the form is off. Putting a public form online is
the center's decision, and for Kvell's builders the project's owner's too: never start this without both. The
builder or agent only explains; the center's person does every step on their own screen.

0. **Make the form key, in `cloudflare/`.** It is made on the center's person's computer and sent
   straight to Cloudflare, never written in a file:
   `KEY=$(openssl rand -hex 32); printf '%s' "$KEY" | CLOUDFLARE_ACCOUNT_ID=<id> npx wrangler secret put KVELL_FORM_KEY; echo "$KEY"`.
   It prints 64 letters and digits: the center's person keeps them where they keep passwords, since the
   steps below and the teachers' link need them. Kvell takes no key shorter than 32 characters, or with
   anything but letters, digits, `-` and `_`; with none, there is no form.
A. **Turn the form on for each location that wants it.** In Kvell, Setup, The center: tick "Teachers
   can send requests on the form page", then Save. Until then that location's form says "The form
   isn't taking requests right now. Please contact the office." and saves nothing.
B. **Let the form's two addresses past Access**, and nothing else. In the center's Cloudflare
   dashboard: **Zero Trust**, then **Access controls**, then **Applications**. Find the application in
   front of Kvell (the one whose address is Kvell's `workers.dev` address, made in step 6); on its
   line, open the menu and choose **Edit**. Go to **Destinations**. Under **Public path overrides**,
   choose **Manage public paths**, and add exactly these three, each with **Add path pattern**, the
   form key from step 0 written in full where it says so:
   - `/form/<the form key>`
   - `/form/<the form key>/send`
   - `/robots.txt`
   (`/robots.txt` tells search engines to list nothing; every answer also says so in its headers, and
   the page in its own tag.)
   Never a pattern with `*` in it, never `/`: a public path skips Access entirely, and Cloudflare
   matches a pattern without `*` exactly. Choose **Apply**, then **Save** on the application (nothing
   changes until it is saved).
   If the application isn't listed there, or the screen has no **Public path overrides**, stop: nothing
   is changed, and the form stays closed. Tell whoever looks after Kvell what the screen shows.
C. **Check it, in a private window** (so no sign-in comes with it):
   - `<address>/form/<the form key>` shows only "Ask for time off" and its fields, with no Kvell sign-in;
   - `<address>/form` (no key) goes to Access's sign-in, as any other address does;
   - `<address>/` still goes to Access's sign-in (`curl -s -o /dev/null -w '%{http_code}\n' <address>`
     says `302`);
   - send one request with the center's person's own address: Time off shows it as New, from the
     teacher form. Set it aside.
D. **Give teachers the link:** `<address>/form/<the form key>`, or, for a location other than the first,
   `<address>/form/<the form key>?location=<its id>` (FORM-22: the id Kvell keeps for that location, `new-` and a
   number; no screen shows it yet, so a builder reads it from the location's `Id` in the answer to
   `KvellController.loadCenter` in the browser's network tools while that location is open). Share it only with staff: anyone
   with the link can send (it is the center's one private link, D241), and the limits (3 a day from one address, 50 a day at a location) bound
   what a leaked link can do to Time off. They don't bound how often the addresses are asked: on the
   free plan, someone sending to them nonstop could use up the account's 100,000 requests for the day,
   and Kvell would stop answering the admins until the next day. The optional rule below guards
   against that, but only on a domain of the center's own.

**Replacing the link** (a link that went further than staff, or a person who left): do step 0 again,
which makes a new key and replaces the old one at once (the old link then answers as an address that
isn't there); in step B replace the two form paths with the new key's, **Apply**, **Save**; then give
teachers the new link (step D).

**Turning it off again:** untick the box in step A (that location's form stops at once), or remove the
paths in step B (`Manage public paths`, remove them, **Apply**, **Save**), which closes the form
for every location; `CLOUDFLARE_ACCOUNT_ID=<id> npx wrangler secret delete KVELL_FORM_KEY` removes the
form altogether.

**Optional: a limit per address on the internet.** Only when Kvell is on a domain of the center's own
on Cloudflare, since a `workers.dev` address has no rules of its own (not tried yet). In that domain's
dashboard: **Security rules**, **Create rule**, **Rate limiting rules**. **Rule name**: `Kvell form`.
**Field** `URI Path`, **Operator** `equals`, **Value** `/form/<the form key>/send`. **With the same
characteristics**: IP. **When rate exceeds**: 5 requests per 10 seconds (the free plan counts over
10 seconds only). **Then take action**: **Block**, **Duration** 10 seconds. Then **Deploy**. The free
plan allows one such rule. Kvell's own limits hold without it.

For the form key and overseers step by step, with a check after: [set-up-security](../../../skills/deliver/set-up-security/SKILL.md).

**Taking it back.** The center deletes the Worker `kvell` in its dashboard, which deletes what it
keeps too: download a Kvell file first. Turning Access off is on step 6's screen.
