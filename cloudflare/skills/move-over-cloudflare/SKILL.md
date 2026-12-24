---
name: move-over-cloudflare
description: Move a center on Cloudflare over to People and access, where super admins decide who opens which location, once and for good; and name a super admin again when all of them are lost. Use when a center with Kvell on Cloudflare asks to move over, when a move was left half way, or when no super admin can open Kvell any more.
---

# Move a center on Cloudflare over to People and access

First read [the rules for every skill](../../../skills/README.md#rules-for-every-section), [every part's](../../../MENU.md#rules-for-every-part) and [this part's sheet](../README.md).

For any person or agent with a shell and Node, in the kvell folder, working with whoever runs the center's
Cloudflare account. Before the move a location is open to every admin, to its owner, to people chosen, and to
whoever `KVELL_OVERSEERS` names (**the old permission**). After it, super admins say who opens what, in
Kvell's screen People and access. The design is `docs/engineering/access-move.md`; what it promises is
`docs/protocol/access.md` (ACCESS-54 to ACCESS-77). **No real center has been moved.** The move has been
rehearsed on a Mac with made-up centers; what that showed, and what it couldn't, is in the design, "What the rehearsal showed".

## Before anything

**Two yeses, both in words, before step 3:** the center's, from someone who may decide it; and, until one real
center has been moved, the Kvell project owner's too. Without both, stop here.

**Say what can't be undone**, before they say yes:

- The center can't go back to how it is now. A mistake is put right by a super admin, one person at a time.
- Kvell can't change these afterwards yet: the center's name, its time zone, and the names of the positions.
- Two sign-ins said to be one person, or two people, take several steps to put right.
- An older Kvell can't run there any more. Put over it, it shows "Kvell couldn't read what it keeps", and saves
  nothing until the newer one is put back.
- Never put Cloudflare's own copy from before the move back (it keeps 30 days). It would bring back the old
  rules, and everyone removed since with them.

**What only a person can do.** They sign in to Cloudflare and to Kvell themselves, read the page, give every
answer and press the yes. An agent explains and sends the settings, each on their yes. It never signs in as
one of them, never answers for them, and never presses the yes.

**Who is needed**

| Who | For what |
|---|---|
| **The account runner:** whoever runs the center's Cloudflare account. Cloudflare Access must let their email in to Kvell | The whole move. It is for one person, and nobody else is shown it |
| **At least one coming super admin,** who can sign in | To open Kvell once while the move is open (step 6). It may be the account runner. Two super admins are better: each can check the other |

## Move it

1. **Check what is there.** In `cloudflare/`, sign the local tool in as
   [put-kvell-on-cloudflare](../put-kvell-on-cloudflare/SKILL.md) step 3 says, and note the account's ID, `<id>` below.
   Kvell there must be a version that knows the move: if it is older, put this one there first, by that skill's
   steps 1 to 5, and go on another day, once the center has used it.
   `CLOUDFLARE_ACCOUNT_ID=<id> npx wrangler secret list` shows the settings' names, never what they hold. Ask
   the account runner who `KVELL_OVERSEERS` names; it stays until step 9, since today's rules read it.
2. **Save a backup.** For each location, someone who opens it downloads a Kvell file: **Setup**, **History**,
   **Back up or move**, **Download a Kvell file**. They keep it; nobody else opens it. It holds the location's
   records and **not** who may open it, so it can't undo the move. Also have the account runner write down who opens
   each location today: Setup, "Who can open this location".
3. **Pick a quiet hour,** and open the move. The setting holds today's day and the account runner's own full email,
   the one they sign in to Kvell with:

   ```sh
   printf '%s' '2027-03-02 pat@example.com' | CLOUDFLARE_ACCOUNT_ID=<id> npx wrangler secret put KVELL_MOVE
   ```

   Two emails, a domain, `everyone` or a day still to come open nothing, and the Worker's log says why. It lasts 14
   days from the day in it.
4. **The account runner opens it.** They open Kvell's address, sign in, and go to **Setup**, **Your Center**,
   **Move to People and access**. Someone who opens no location gets the page by itself.
   In a center still in its first setup the button is at the top of the screen instead.
   They see "Nothing has changed yet." and how many locations and people it is about. If the line isn't there,
   see "When it says no".
5. **They answer every question,** in any order. The answers are kept as they go, so they can leave and come back.
   - **Everyone Kvell remembers: "Keep" or "Leave out".** Kvell can't see whom Cloudflare lets in, so past visitors
     are listed too, with the day each last changed something. Left out, they open nothing.
   - **Someone who has never signed in** is added by the email they will sign in with. Added, they are asked about like anyone.
   - **Super admins,** one yes each, by name. They change who has access and erase people's details. Whoever has the old permission is asked about, the account runner too; with nobody, at least one is named.
   - **Two sign-ins with one name:** one person, or two? Ask them; don't guess.
   - **The center's name, the positions' names,** and the time zone if the locations differ. Never a person's name in a position.
6. **A coming super admin opens Kvell once,** if the page asks ("No super admin has opened Kvell since this move was
   opened."). It shows that their sign-in works. Then **Look again**.
7. **They read "What will be different",** every line, and each location's **names**, beside what they wrote down in step 2.
   Anyone missing or extra is put right in the answers now. This is the last moment that is easy.
8. **They press "Yes, move this center".** Either all of it is done at once, and the page says "This center is
   moved over.", or nothing is, and it says why. If it says something changed, they read it again and press again.
9. **Tidy up,** on the account runner's yes. The page lists the old settings still there:

   ```sh
   CLOUDFLARE_ACCOUNT_ID=<id> npx wrangler secret delete KVELL_MOVE
   CLOUDFLARE_ACCOUNT_ID=<id> npx wrangler secret delete KVELL_OVERSEERS
   ```

   The tool asks before each; answer yes. The page stays 14 days more without them. In Cloudflare Access's own list, the account
   runner takes off everyone under "Left out, and may still sign in". Kvell refuses them either way.
   Then `npx wrangler logout`.

## Check it

1. **Check again** on the page: "Nothing is left to do.", and for each location as many open it as were to
   ("4 were to open it. 4 do.").
2. A super admin opens **People and access**, in the list of screens: everyone is there, and the first entries
   of the access record say who moved the center and who was named.
3. Someone who opens one location opens Kvell: theirs is there and no other is named. Someone left out sees
   "You don't have access to Kvell. Please ask whoever manages it at your center."
4. Someone makes a small change to a schedule and undoes it.
5. **Hand over:** who the super admins are; that letting someone in takes two people, unless there is one super
   admin; that a location added later opens only to whoever adds it; "When every super admin is lost" below; and the
   warning about older versions. Report what was checked and what wasn't.

## When it says no

| What is seen | Why, and what to do |
|---|---|
| No line "Move to People and access" | The email in `KVELL_MOVE` isn't the one they signed in with, its day hasn't come or is over 14 days ago, or the setting was used before. The log says which: `CLOUDFLARE_ACCOUNT_ID=<id> npx wrangler tail kvell`, then open Kvell. Set it again with today's day |
| "Something changed since you read this. Please look at it again." | Someone changed who opens what meanwhile. Nothing was moved. Read what is marked New, then press again |
| "Something still needs your answer." | A question is open. Nothing was moved |
| "Kvell can't explain a difference, so nothing was moved." with a support code | Stop. Give the code to whoever builds Kvell. Don't try to get round it |
| "Kvell couldn't keep who has access, so nothing was moved." | The same: stop |
| "This took the place of a move someone else had begun." | The setting named someone else before. Their answers are gone |

**Leaving it half way is safe.** Until "This center is moved over." nothing has changed, and there is no half
moved center on Cloudflare. To give it up, delete `KVELL_MOVE`: the page closes, and everyone opens what they did.

**Something wrong after the move** is a super admin's to put right in People and access: let someone in who
was left out, end what someone shouldn't open. The account runner can't, from their page.

## When every super admin is lost

Only when none of them can open Kvell any more. The locations go on working meanwhile. If even one can, they
ask for another super admin in People and access instead.

1. Agree with the center who will be the new one, and have the emails of **every** super admin there is.
   **Say the risk:** a super admin who is only away for the whole 14 days would be pushed aside, so try to reach
   each of them first.
2. On the account runner's yes, set today's day, the new one's email, the word `lost`, and every super admin's email:

   ```sh
   printf '%s' '2027-03-02 riley@example.com lost dana@example.com morgan@example.com' | CLOUDFLARE_ACCOUNT_ID=<id> npx wrangler secret put KVELL_NEW_SUPER_ADMIN
   ```

3. Have anyone open Kvell once straight away: the 14 days begin when Kvell first sees the setting, which must be
   within 7 days of the day in it. The log says "KVELL_NEW_SUPER_ADMIN was seen."; anything else it says is why it does nothing.
4. Leave the setting as it is. If any super admin opens Kvell in the 14 days, it is over for good, and every super
   admin is told that someone tried.
5. After the 14 days, and before 30 are over, the new one signs in, and is a super admin. They open no location by it.
6. They open People and access, remove each lost super admin, and ask for what is needed. Then delete the setting:
   `CLOUDFLARE_ACCOUNT_ID=<id> npx wrangler secret delete KVELL_NEW_SUPER_ADMIN`.
