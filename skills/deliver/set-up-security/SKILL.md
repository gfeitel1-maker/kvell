---
name: set-up-security
description: Use to review a center’s security settings and apply approved controls. Leave access and policy decisions to the owner.
---

# Set up Kvell's security settings for a center

## When to use

Review and configure access and security controls.

## Inputs

Host, installation owner, current access, required roles and recovery contact.

First read [the rules for every skill](../../README.md#rules-for-every-section) and [this section's](../README.md#rules).

## Allowed changes

Inspect first. Apply only approved controls and leave human decisions and sign-in to the owner.

## Execute

**Credit:** the requirement texts (the V entries) in [by-hand-requirements.json](by-hand-requirements.json) are copied,
with credit, from [OWASP ASVS 5.0.0](https://github.com/OWASP/ASVS) (the OWASP Foundation). The API entries hold no
OWASP text: only an ID (the API Top 10 risk, then a P number for the prevention item) and a short Kvell note describing
the [OWASP API Security Top 10 2023](https://owasp.org/API-Security/) prevention item. That file is under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/), separate
from Kvell's PolyForm Noncommercial licence (D249).

What these settings protect, and why, is `docs/SECURITY.md`. The statements they serve: FORM-25 to
FORM-28 (the form's private link), ACCESS-49 to ACCESS-51 (each location's own email address, and
mail from anyone else), CLOUD-4 and CLOUD-8 (overseers named by email), CLOUD-551 and CLOUD-552 (the
form key on Cloudflare). This skill strings together the steps already written in
[deploy-to-org](../../../salesforce/skills/deploy-to-org/SKILL.md) (steps 4, 4a and 7) and
[put-kvell-on-cloudflare](../../../cloudflare/skills/put-kvell-on-cloudflare/SKILL.md) (steps 6, 7
and "The teacher form"); where they say more, they win.

### How to read the steps

- **[agent]** the agent runs it, with a shell and the `sf` or `wrangler` command line.
- **[person]** only a person can do it: a sign-in, a Setup screen with no command, or choosing who
  gets access. The agent says exactly what to click and what the screen should show, then waits.
- **Every [agent] step that changes anything is asked first, one setting at a time.** Show the person
  exactly what will change (which org or account, which location, which setting, from what to what),
  and wait for their own yes to that setting. A yes to one setting is not a yes to the next.
  Reads change nothing and need no yes.
- Putting a public form online, and who may oversee, are the center's decisions (and, for the
  builders' own org, the project's owner's too). The agent never decides them.

### Rules for this skill

1. **No secret is written down.** A form key, a full Kvell email address or a token never goes in a
   file, a commit, a chat message, a ticket, or a URL that the agent's own log keeps. A key the
   agent makes stays in a shell variable and goes straight to the platform; the agent never prints
   it. The person keeps the form link in the center's password manager.
2. **Name the org or account every time.** Every `sf` command carries `--target-org <alias>` (the
   center's org, as its person logged it in; `kvell` only for the builders' own). Every `wrangler`
   command starts with `CLOUDFLARE_ACCOUNT_ID=<id>`. Never the command line's default.
3. **One job at a time on an org.** Before the first `sf` command, ask whoever runs that org's jobs
   (deploys, test runs, imports) whether one is running, and wait until none is. The `sf data`
   and `sf apex run` commands here are single calls that answer at once; they have no `--async`.
   Never put them in a loop; between reads that check whether something took effect, wait at least
   5 minutes, as deploy-to-org does for its jobs.
4. **Example data only.** Location names such as `Maple` and `Birch`, addresses ending in
   `example.invalid`. Never a real center, person or address in this repository.
5. **Kvell's own records change through Kvell.** A location's Kvell email address is typed in Kvell's
   Setup (so its history keeps it), never written with `sf data update`.

### 1. Read the state first [agent]

Nothing changes in this section. Report what it found, in a short list, before step 2.

On Salesforce (`<alias>` is the center's org):

1. `sf org display --target-org <alias>`: the org is the center's (its username and instance), not
   another. If it isn't, stop.
2. Locations: `sf data query --target-org <alias> --query "SELECT Id, Name FROM Kvell_Center__c ORDER BY Name"`.
3. Which already have an email address, without printing it:
   `sf data query --target-org <alias> --query "SELECT Id, Name FROM Kvell_Center__c WHERE Kvell_Email__c != null"`.
4. Which already have a form link, without the key:
   `sf data query --target-org <alias> --query "SELECT Name, Location__c FROM Kvell_Form_Link__c"`.
   Never select `Key__c`.
5. The email service's addresses:
   `sf data query --target-org <alias> --query "SELECT LocalPart, IsActive, RunAsUserId FROM EmailServicesAddress WHERE Function.FunctionName = 'Kvell_Requests'"`.
   (`LocalPart` is the short name only; the random part that keeps the address secret is not selected.)
6. Who oversees, by name only:
   `sf data query --target-org <alias> --query "SELECT Assignee.Name FROM PermissionSetAssignment WHERE PermissionSet.Name = 'Kvell_Overseer'"`.
   In a center moved over to People and access it should list nobody.
7. Whether the form's site exists, and is on:
   `sf data query --target-org <alias> --query "SELECT Name, Status FROM Site WHERE Name = 'Kvell_Time_Off'"`.

On Cloudflare (in `cloudflare/`, `<id>` from `npx wrangler whoami`, which must name the center's
account):

8. `CLOUDFLARE_ACCOUNT_ID=<id> npx wrangler secret list`: lists the secrets' names only (never their
   values). Note whether `KVELL_OVERSEERS` is there, and whether an older Kvell's `KVELL_FORM_KEY`
   is (it is no longer read: section 4, step 7). The overseers' emails
   can't be read back from Cloudflare: ask the center's person who they set.

### 2. Who oversees [person decides, agent sets]

**Skip this section, and check 4 of the checks, in a center moved over to People and access:** super admins decide there, in Kvell, and this permission
opens nothing in Kvell. On Salesforce never give it there, to the account Kvell's email runs as either: it shows its holder every location in Salesforce's own pages, and
lets them change it there. Ask the center whether it was moved over. Moving one over is a job of its own: `salesforce/skills/move-over` or `cloudflare/skills/move-over-cloudflare`.

1. **[person]** The center names the overseers: each one's own email, in full. Never `everyone`,
   `*`, or a domain such as `@example.org` (CLOUD-8: that makes nobody an overseer).
2. **Salesforce [agent, after a yes for each person]:** show "give Kvell Overseer to <name>
   (<username>) in org <alias>", wait for the yes, then
   `sf org assign permset --name Kvell_Overseer --on-behalf-of <their username> --target-org <alias>`.
   Removing someone is a person's step: Setup, Users, the person, Permission Set Assignments, Edit
   Assignments, move Kvell Overseer out, Save.
3. **Cloudflare [agent, after a yes]:** show the full list that will replace the current one
   ("KVELL_OVERSEERS on account <id> becomes: a@example.invalid, b@example.invalid"), wait for the
   yes, then in `cloudflare/`:
   `printf '%s' '<emails, separated by commas>' | CLOUDFLARE_ACCOUNT_ID=<id> npx wrangler secret put KVELL_OVERSEERS`.
   The list isn't a secret, but it is kept only in Cloudflare, never in a file.

### 3. Each location's own email address (Salesforce only)

Only for locations that use Kvell's email address: the same address takes requests admins forward
and, where the location takes them, teachers' own mail (LEAVE-82). The service `Kvell_Requests` arrives with the
deploy; its addresses don't.

1. **[agent] Can the command line make an address in this org?** A read:
   `sf sobject describe --sobject EmailServicesAddress --target-org <alias> --json`. Look at the
   object's `createable` and, under `fields`, `createable` for `LocalPart`, `FunctionId`,
   `RunAsUserId` and `IsActive`. If any is `false`, or the command fails, step 3 is the person's
   (deploy-to-org step 4a, sub-steps 1 to 5); skip to step 4.
2. **[person]** Name the Context User: someone who holds Kvell Admin and, with more than one
   location, Kvell Overseer (deploy-to-org 4a, sub-step 4, says why). In a center moved over to People
   and access, Kvell Admin only, never `Kvell_Overseer`.
3. **[agent, after a yes for each location]** Find the service and the user:
   `sf data query --target-org <alias> --query "SELECT Id FROM EmailServicesFunction WHERE FunctionName = 'Kvell_Requests'"` and
   `sf data query --target-org <alias> --query "SELECT Id FROM User WHERE Username = '<context user>'"`.
   Show "make a new active address `maple@…` for service Kvell_Requests in org <alias>, running as
   <name>", wait for the yes, then
   `sf data create record --target-org <alias> --sobject EmailServicesAddress --values "LocalPart=maple FunctionId=<service id> RunAsUserId=<user id> IsActive=true"`.
   Who makes a location's address: a person makes it (the org's owner, or the center's Salesforce admin), or an agent following `skills/deliver/set-up-security` with that person's explicit yes for each address; never an agent on its own (D271).
   Without that yes, hand the person deploy-to-org step 4a.
   Until the project's owner has seen this command work in a real org, an agent uses it only on the
   owner's yes, and otherwise hands over 4a.
4. **[person] Type it into Kvell.** The person copies the full address (Setup, Email Services,
   Kvell_Requests, under Email Addresses, ending in `apex.salesforce.com`), opens Kvell with that
   location open, **Setup**, **The center**, **Kvell's email address**, pastes it and saves. Until
   then mail to it is dropped. The agent never sees or types the full address. Give it to that
   location's admins only.
5. **[agent] Check, a read:** step 1.3's query lists the location.

### 4. The teacher form's private link

Only when the center asks for the form, and only after the steps in deploy-to-org step 7 (1 to 3,
the site and its guest) or put-kvell-on-cloudflare (steps 6 and 7) are done.

**On Salesforce**, one link per location (FORM-25). Kvell makes each key itself (32 random bytes
from Salesforce's Crypto, FORM-27) and keeps it in the Kvell Form Link custom setting, which no
permission set grants, so the form's guest can't read it; the location's history notes each
replacement, with nothing of the key. Setup is the usual way to make, read and replace a link
(FORM-29); nobody needs to open Custom Settings.

1. **[person, any Kvell admin who can open the location] Make the link in Setup.** In Kvell, Setup,
   Your Center, with that location open, under **Teachers can send requests on the form page**:
   - If it says the form's page isn't online yet (no link, no **Make a link**), no form Site is
     online, so Kvell has no address to give: turn the site on first (deploy-to-org step 7,
     sub-step 5), then come back. Turning it on before any key is made lets nobody in: an active
     site with no key answers every address with an empty page.
   - Then tick the box (Kvell makes the link at once), or, where it is ticked and says "This location
     has no form link yet.", press **Make a link**. This is deploy-to-org step 7, sub-step 4.
   - To replace a link, press **Make a new link** under it and answer its question; the old link
     stops at once (deploy-to-org step 7, sub-step 6).
2. **[agent, after a yes for each location] Only if the person asks the agent to do it instead.**
   Setup's button is the usual way; this does the same through the same call. Show "make a new form
   key for <location> (<Id>) in org <alias>; any old link for it stops at once", wait for the yes.
   Then write a file in your scratchpad, `replace-link.apex`, holding only
   `String m = (String) KvellFormLink.replaceLink('<location Id>').get('message'); System.debug(LoggingLevel.ERROR, 'KVELL-' + 'RESULT ' + (m == null ? 'replaced' : m));`
   (the marker is split so the log's echo of this code never matches it; only the message is printed, never the answer itself, which holds the new link; and nothing is
   thrown, so a failure's support line stays logged), and run
   `sf apex run --target-org <alias> --file <that file> --json | grep -o 'KVELL-RESULT [^"\\]*'`, so
   only that one line reaches you, never the rest of the log. Only exactly one line, and that line
   exactly `KVELL-RESULT replaced`, means the link was replaced. Anything else (no line, the command failed, or Kvell's "The form link wasn't
   replaced… For support: <code>") means the old link is still live: stop, and tell the person it
   wasn't replaced, with the support code word for word. The running user must be a Kvell admin who
   can open that location. Delete the file after. The person then takes the link from Setup (step 3).
3. **[person] Keep the link.** In Setup, under the switch, the box "The form's link for teachers"
   holds the whole link (the site's Default Web Address, then `?key=` and the location's key).
   **Copy** it, paste it at once into the center's password manager, then copy something else so the
   clipboard no longer holds it. Share it with that location's staff only.

**On Cloudflare**, one link per location, made and kept by Kvell itself (CLOUD-551, CLOUD-552);
nothing is set in Cloudflare's settings for it:

4. **[person] Turn each location's form on** in Kvell: Setup, The center, "Teachers can send
   requests on the form page", Save (put-kvell-on-cloudflare step A; on Salesforce FORM-24's box).
   Kvell makes that location's link at once and shows it under the box, with **Copy** and **Make a
   new link**.
5. **[person] Keep the link.** **Copy** it in Setup, paste it at once into the center's password
   manager, then copy something else so the clipboard no longer holds it. Share it with that
   location's staff only.
6. **[person] Let the form's addresses past Access.** Cloudflare documents this on the dashboard
   (Zero Trust, Access controls, Applications, the Kvell application, Destinations, Public path
   overrides): put-kvell-on-cloudflare, "The teacher form", step B. It is done once for every
   location's link. It stays the person's: an API call for it is not given here, since it would
   need an API token, and no Kvell step has used Access's API yet.
7. **[agent, after a yes] An older Kvell's key setting.** Only if section 1 step 8 found
   `KVELL_FORM_KEY`: it is no longer read, so removing it changes no form. Show "delete the secret
   KVELL_FORM_KEY on account <id>; no form link changes", wait for the yes, then in `cloudflare/`:
   `CLOUDFLARE_ACCOUNT_ID=<id> npx wrangler secret delete KVELL_FORM_KEY`.

### 5. Check it

Report each check as passed, failed, or not run (and why). A check not run is never a pass.

1. **The form shows nothing without the key [agent].**
   Salesforce: `curl -s -o /dev/null -w '%{http_code}\n' 'https://<site address>/timeoff'` and
   `curl -s 'https://<site address>/timeoff' | grep -c 'Ask for time off'`, which must print `0`.
   Cloudflare: `curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' '<address>/form'` says `302`
   and a `cloudflareaccess.com` address; the same for `<address>/form/wrong-key-for-testing-0000000000000000`.
2. **The form opens with the key [person].** In their own terminal, so the key stays out of the
   agent's log: `read -rs KEY; curl -s "<the link without the key>$KEY" | grep -c 'Ask for time off'; unset KEY`
   (Salesforce: the link ends in `?key=`; Cloudflare: in `/form/`), pasting the key from the
   password manager. It must print `1` or more. Then open the link in a private window and send one
   request from `test@example.invalid`: "Thanks, your request was sent.", and Time off shows it
   under New, from the teacher form. Set it aside.
3. **Mail is routed to its location [person sends, agent reads].** An admin of one location
   forwards an invented email ("Out tomorrow, sick") from the address on their Salesforce user to
   that location's Kvell address. After at least 5 minutes, the agent reads
   `sf data query --target-org <alias> --query "SELECT Center__r.Name, Source__c, CreatedDate FROM Kvell_Request__c ORDER BY CreatedDate DESC LIMIT 1"`:
   the newest request is at that location. The person also sees it on Time off under New, "Forwarded
   by email". With two locations, mail to Birch's address from an admin who can open only Maple
   saves nothing (ACCESS-51): it shows as "Suspicious mail" in the support log.
4. **The overseers are named emails [agent].** Salesforce: step 1.6 lists only the people the center
   named. Cloudflare: the list set in section 2 holds only full addresses (no `*`, `everyone` or
   `@domain`), and the Worker's log has no "KVELL_OVERSEERS must list admins' emails"
   (`CLOUDFLARE_ACCOUNT_ID=<id> npx wrangler tail kvell` for a minute while an overseer opens Kvell;
   it prints requests, not secrets). An overseer signing in sees every location.
5. **A security scanner [agent, optional].** If the owner has a security scanner, run it read-only
   on the repository. Each finding is fixed or has a recorded decision (in `docs/SECURITY.md`, or the
   pull request that accepted it). No scanner is part of this repository; without one, skip this
   check and say it was skipped and why.

### 6. Replacing them later

Replace a setting when it reached someone it shouldn't (a link shared beyond staff, a log or a shared
computer that showed it, someone who left). Each is asked first, as above.

- **The form link.** Salesforce: in Setup, under the location's link, **Make a new link**, and answer
  its question (section 4, step 1); the old link stops at once; keep it as in section 4, step 3, then
  give staff the new one. Cloudflare: in Setup, under the location's link, **Make a new link**,
  and answer its question; the old link stops at once and nothing changes in Access
  (put-kvell-on-cloudflare, "Replacing the link"); keep it as in section 4, step 5, then give
  teachers the new link.
- **A location's email address.** Make a new one (section 3, steps 3 and 4), tell that location's
  admins, then **[person]** turn the old one off: Setup, Email Services, Kvell_Requests, **Edit** on
  the old address, untick **Active**, **Save** (deploy-to-org 4a, sub-step 5b). Mail to the old
  address stops at once.
- **Overseers.** Section 2 again. On Cloudflare the new list replaces the whole old one, so show
  the person the full new list before the yes. On Salesforce, removing someone is the person's step
  in section 2.

### 7. Run the hand checklist [agent reads, person looks]

Some requirements live only in the center's own settings and habits. [checklist.md](checklist.md)
lists them, one line per setting or habit, for the platforms the center uses (Salesforce, Cloudflare,
Windows). **Nothing changes in this step**: every command in it is a read, and a fail found here is
reported, never fixed. Fixing one is sections 2 to 4 above, or the center's own decision, each asked
first as a separate change.

1. **[agent]** For each line of the center's platforms, run its [agent-read] commands, following
   this skill's rules 1 to 3 (name the org or account, one job at a time, nothing secret printed).
   Show the person what came back next to the line's "Should be". A Cloudflare API read needs a
   read-only token, and it runs in the person's own terminal, not the agent's: the person makes the
   token, puts it in their own shell as `CLOUDFLARE_API_TOKEN`, runs the line and shows what came
   back. The agent never receives, reads or stores the token ([rule 1](../../README.md#rules-for-every-section)).
   Without a token, that read becomes the line's [person] check.
2. **[person]** Walk the person through each [person] check: the screen to open, what to look at,
   what it should show. They say what they see.
3. **[agent]** Record each line as **pass**, **fail** (with what was seen) or **not checked** (with
   why: no access, no token, the form or forwarded mail not turned on). Not checked is never a pass.
4. **[agent]** Give the person a short report: one row per line (its name, the result, one line of
   why), then the fails first, each with the section of this skill or the setting that would fix it.
   The report holds no key, full Kvell email address or token, and goes to the person, not into
   this repository.

## Verify

Confirm intended access and denial independently. Verify a recovery administrator can still enter.

## Recover

Pause on accidental exposure or lockout. Use the host recovery procedure with the owner before changing further controls.

## Hand back

Provide a private list of verified controls, gaps and responsible people. Omit credentials.
