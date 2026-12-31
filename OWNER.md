# Your copy of Kvell

Give this page to the person or AI helping you. [Choose a task](skills/README.md#choose-the-next-action)
or go directly to [Set up](#set-up), [Maintain](#maintain) or [Recover](#recover).
After handover your organization runs, secures and changes this copy. It can diverge.
No update service, builder account, private wiki or particular AI is required.

## Before you start

Confirm who authorized the task, the intended installation and whether you may make changes.
If the copy or account is uncertain, inspect only. Never assume an empty screen means a new installation.
Follow the [shared safety rules](skills/README.md). The owner signs in. Keep secrets, staff records and
backups out of source control, prompts and tests. Use invented data in an isolated workspace.

Verify the package checksum against the receipt from the person who delivered it before running its code.
Use the Node version in .nvmrc and run `node scripts/check-owner.mjs` from the source folder.
This reads local files only. It checks guide links, selected build inputs and both WASM binaries.
A pass cannot prove source integrity, a working deployment, authorized access or recoverability.

Keep one private installation record outside the repository and public assets. Start from
the example below. Use opaque labels only. Never include credentials, people or data.
Run `node scripts/installation.mjs < ../installation.json` with the pinned Node.
The result checks the plan for independent department builds. It cannot authorize
access or prove a save. Compare it with the actual host and stop on a mismatch.

```json
{"version":1,"target":"local-rehearsal","host":"local","mode":"installed","storage":"authenticated",
 "departments":["camp"],"capabilities":["editor","schedule"],
 "history":[{"revision":"example","action":"setup","evidence":"pending"}]}
```

Capabilities list one or more requested views (`editor` or `schedule`). Only the host grants access.
For a disposable demo pair `preview` with `temporary`. For saved edits pair
`installed` with `authenticated`. Replace example labels. Append a history entry
for each setup, verify, change, restore, upgrade or extend action with the source
revision and a private evidence reference. Pending evidence cannot establish readiness.
Keep the following details in the referenced private evidence.

| Record | Owner fills in |
| --- | --- |
| Responsibility | Administrator, recovery contact and acceptance date |
| Installation | Host, nonsecret target identifier, enabled features, roles and known limits |
| Source | Baseline revision and checksum, current build, private history and OUR-CHANGES.md location |
| Recovery | Backup location for each location, access recovery procedure and last rehearsal |
| Evidence | Checks passed, gaps, reviewer, release approval and last known good version |

## Set up

First decide what must survive a restart. For an independent department build
go to [durable storage](#persist-an-independent-installation) or use
[temporary departments](#choose-independent-departments) for a demo.
For a platform edition use the corresponding guide below.

Choose a supported combination from the [menu](MENU.md). Use only the instructions for your host.
Keep the shared source tree intact even when only one platform is deployed.

- [Cloudflare](cloudflare/skills/put-kvell-on-cloudflare/SKILL.md) — confirm the owner's account, access policy and storage. [Rehearse locally](cloudflare/skills/run-kvell-cloud-here/SKILL.md) first.
- [One computer](windows/skills/build-windows-program/SKILL.md) — confirm who controls the machine and the data file.
- [Salesforce](salesforce/skills/deploy-to-org/SKILL.md) — confirm the recipient's explicit org alias and required validation. Only this route needs a Salesforce login.

Keep optional forms, outbound messages and integrations off until approved. Stop before costs,
public exposure or production writes without the owner's explicit decision. Confirm admin recovery,
then try a morning on a test copy. Record an absence, assign cover, reload, check the saved assignment
and undo it. Test denied access to another location where supported. Rehearse recovery below.
Before accepting, verify the owner can repeat these steps without builder access. Confirm the live
destination and sign-in separately. Record gaps and remove temporary access with approval.

## Choose independent departments

Run `node cloudflare/combined/build.mjs ../my-site --only security front-desk` with one or more
of `eclc`, `camp`, `front-desk`, `security`, `fitness`, `facilities` in display order. Use a fresh directory and serve
its root over HTTP with directory indexes. A single selection opens directly. Multiple
selections share a department menu. Leaving a department resets its fictional data.
Open departments in separate tabs to keep work visible. No shared staffing or persistence
is included. Never combine this output with a previous installation or room worker.
Verify each selected link and confirm the output contains no unselected department folders.

Facilities is also available alone with `--only facilities` or `--install facilities`.
Its example covers Workshop, Plant room and Grounds. Only Rae Stone and Lee Brook
are cleared for the Plant room. Check eligibility by job when replacing the sample
roster. Changing a display name or role does not grant clearance.

### Try a local post department

Build `node cloudflare/combined/build.mjs ../my-preview --only maintenance-lab`. Use only
fictional data on loopback. In Setup change the hours to 22:00–06:00. Coverage
should show the shift on its opening date. Technician 2 can work in the Plant
room. Technician 1 and Relief 1 should be excluded there and allowed in the
Workshop. Reload to reset. Shared staffing, saved installations and the combined
preview exclude this local example.

To try another, copy the Maintenance Lab entry in `localExamples` in
[editions.ts](cloudflare/combined/editions.ts). Choose a unique lowercase ID
using letters, digits and hyphens, starting with a letter. Change the name and
words, set minimum and ideal staffing from 1 to 99, and keep imports disabled.
Each inner list under `posts` is an area. Give each post a unique lowercase
`id` and a display `name`. The home job uses the post ID. Keep that ID when
renaming or moving the post. Reserve the prefix `relief-` for relief jobs.

For a restricted post, list the permitted job IDs, including its own.
For example, `{id:'plant',name:'Plant room',jobs:['plant','relief-1']}`
allows the home job and the first relief job. Omit `jobs` for an unrestricted
post. There is one relief job or enough to bring the total to four, whichever
is greater. Unknown references and duplicate IDs stop the build. Replace old
numeric example restrictions with IDs before rebuilding. Set `overnight` to
true to allow an earlier closing time.
Use `--only` with the new ID in a fresh directory. Repeat the checks above
with the new names and a permitted and refused placement.

### Persist an independent installation

Use `node cloudflare/combined/build.mjs ../my-site --install camp front-desk` with
any of `eclc`, `camp`, `front-desk`, `security`, `fitness` and `facilities`. Keep the pinned Node runtime. Serve the fresh directory
at its own HTTPS origin and route the paths below to your authenticated backend.
A static host alone cannot save. The combined site and `--only` examples stay ephemeral.

For a new site build from the validated private record after installing the
[build prerequisites](#maintain). From the project root run
`node cloudflare/combined/build.mjs ../new-site --record < ../installation.json`.
Only department selection, mode and opening calendars enter the build. Set mode to
`installed` with authenticated storage. Use `preview` only for disposable examples.

An installed department starts empty. ECLC opens the setup wizard for its own
rooms, school dates and open days. For other departments add a unit or area,
then a group or post and staff. Choose clearance requirements when creating a
post. Grant clearance before placing anyone there. In Fitness choose the class
post and an eligible instructor when creating the first recurring class.

To set initial dates add a top-level field such as
`"seasons":{"camp":{"first":"2027-06-02","weeks":3}}` for enabled staffing
departments. This example opens Wednesday through Sunday. Each week has five
consecutive operating days. Select one to eight weeks. Without a specified
season the department uses its usual opening day and eight weeks starting in
the current or next open week. A saved calendar takes precedence on reload.
Rehearse with synthetic data on a separate origin and private database.

Each writer can replace an entire department. Switching roles on screen never
grants server authority. Keep this build private.
For staff self-service, add server-enforced per-action permissions and validation
before granting anyone access. No installation credentials belong in the bundle.

Without a custom calendar, for Camp alone run `node cloudflare/combined/build.mjs ../my-site --install camp`
from the source root after following the [build prerequisites](#maintain). Use a fresh output
directory. Without authenticated storage stop at "built". No provider is assumed.

**Rehearse locally.** Run `node --test scripts/installation.test.mjs` for the
offline record and process restart drill from a disposable copy.
 With the pinned Node, installed npm dependencies and Rust
wasm32-unknown-unknown target, run `node --test cloudflare/combined/camp.test.mjs`.
It runs the temporary HTTP and SQLite drills with synthetic sessions, including
denial, competing edits, lost response and restore. A passing drill cannot certify
your host. Repeat the saved edit after a host restart using a fresh session.

**Host contract.** For each enabled department use `/api/kvell/v1/departments/{id}`.
Authenticate every request. Derive installation scope from the authenticated
session and server configuration. Deny disabled departments and unauthorized
reads and writes. Enforce same-origin writes, JSON, a 2 MiB request limit before
buffering and no caching. A host can implement these methods in any language.

- Upgrade the host before rebuilding an installed site. Route HEAD to the same handler as GET.
  Forward the X-Kvell-Access response header and X-Kvell-View request header. A missing
  access response blocks entry. A successful HEAD never authorizes a subsequent request.
  Check the signed-in person and department on every request, including direct links.
- Return a full store only for editors allowed to read and replace the entire department.
  Deny access during restricted recovery. For someone allowed to see a schedule only,
  return the following grant after checking that permission for the requested department.
  The host must select the date and filter all visible assignments and names for this viewer.

  ```ts
  return {
      kind: 'view-schedule', department: id,
      schedule: async () => ({heading: 'Camp', date: '2026-12-30',
          rows: [{label: 'Maples', names: ['Zoe Cole']}]})
  };
  ```

  A schedule GET requires X-Kvell-View set to schedule. The viewer never opens the editor.
  For Camp alone test separate editor, schedule viewer and denied sessions on Camp.
  Verify a disabled department refuses access. For a multi-department test fixture,
  verify with one session that can edit one department, view another and cannot open a third.
  Revoke access and reload each direct link. Confirm no write and no department document
  reaches the viewer. Return null for denied departments and keep action grants separate.
- GET returns HTTP 200 with `{"revision":0,"value":null}` only for a genuinely
  new department. Otherwise return its positive revision and saved JSON object.
  A failed read must return an error. Never substitute empty data.
- PUT receives the complete versioned object with the proposed next revision.
  Validate it and atomically save only if the current revision is one lower.
  The initial insert must also be conditional. Return HTTP 200 with the committed
  revision after durable success, or 409 for a stale writer. Do not retry blindly.
  After a lost reply stop writes. Have an authorized reader reopen History
  and the affected date. History does not show the storage revision. Reconcile
  the operation, person and placement with an authorized host read and commit evidence. A later revision alone proves nothing.
  If committed, do not repeat. If confirmed absent, refresh and recheck permission
  before resubmitting. If uncertain, keep writes paused and ask the owner.

[storage.ts](cloudflare/combined/storage.ts) provides a Fetch handler, a
`DepartmentStore` interface and a SQLite example. Bind the request to your host's
own authorization and storage. For SQLite use the
[restricted recovery gate](#enforce-restricted-recovery-on-a-single-sqlite-host)
from the first start. For a new empty installation begin at step 2 with a fresh
control database. A reviewer must verify the empty inventory before owner reopening.
Other hosts must enforce equivalent restrictions.

Pass a separate database per installation, outside web assets. Alternatively
provide `load()` and transactional `commit(expected, value)` through your own
database. Preserve all JSON fields. Version 2 staffing saves replay from an empty roster.
Version 1 saves retain their original example baseline and dates. A version 1
host cannot read version 2. Upgrade the host first. Never discard or relabel a
saved roster to start over. For another season preserve the previous site and
database and initialize a separate installation. School documents use
the existing record history. Back up the exact software revision with the data.
Test restore in isolation before upgrades. Never silently shift expired dates.
There is no automatic season rollover or command-history compaction.

**Optional delegated actions.** The owner example above grants no delegated access.
A private host can return one [action grant](cloudflare/combined/action-grants.ts)
instead of a whole department store. Authenticate the actor and installation on
the server. Check the enabled department and current role there. Never combine
store and grant methods. A grant permits one PUT with a revision and assignment.
It cannot download the department or submit a replacement document.

- Camp accepts a counselor group placement for one date.
- Front Desk, Security, Fitness and Facilities accept a shift for one unassigned
  person at one post. Use hours relative to the opening date across midnight.
- Early childhood accepts a single cover through its existing Door, with the
  actor, location and read timestamp supplied by the host.

Check the exact action again with current availability and permission inside
the same transaction that compares and increments the revision. Reject stale
data and roll back on failure. Use an isolated matching engine for each replay.
For synchronous SQLite, serialize transactions on a database when work can
yield between begin and commit. Never hold a competing blocking writer across
that wait. See the [two-session recovery test](cloudflare/combined/recovery.test.mjs).
After a lost reply, reload via an authorized read before retrying. Restore
backups separately with fresh sessions and compare revisions and history.
The bundled editor remains owner-only. No provider binding is enabled.

For staff imports, see [incoming staff review](docs/engineering/inbound-staffing.md).
Row validation and identity confirmation are separate from scheduling permissions.

**Acceptance check.** Start two sessions, edit Setup in the first and wait for
Saved. A conflicting save in the other must prompt a reload. Restart the backend
and reopen both sessions. Confirm the first change, history and unchanged other
departments where enabled. Repeat with refused access, unavailable storage and an invalid saved
document. Each must block editing. Where overnight work is enabled, check a split after restart.
Confirm owner mode did not return. Use a fresh test installation and discard only
its synthetic records. Run `node --test cloudflare/combined/camp.test.mjs` and
`npm test -- --runTestsByPath scripts/previewCenter.test.js` before handoff.

## Extend a department

Use the [department template](docs/engineering/department-template.md) with your maintainer or AI.
Record the enabled departments, the supported hosts and the tests you ran. A preview alone does
not establish that a department can save or that a host supports it.

### Build a single department

With the pinned toolchain and dependencies installed, run
`node cloudflare/combined/build.mjs ../my-preview camp` from the repository root.
Use an unused output directory. Replace `camp` with `front-desk`, `fitness`, `security` or `facilities`
for a post-based example. Omitting the department builds the combined preview.
Serve only the selected output on a separate static origin. No room worker,
API bindings or other department pages are needed. Never overlay an older output.
Open the root, choose a different day and visit Coverage, Staff and Setup.
Check that only the selected department appears and that reload clears changes.

For a combined preview update, keep a verified copy of the last published output
and run `node cloudflare/combined/build.mjs ../next --previous ../last`.
Publish the complete new directory together. Each combined page uses one versioned
folder for its script and both engines. The update retains one previous set so
an older page can still open during rollout. Check a fresh page and an older
page before retiring the last copy. If startup stalls, reload the page.

Fitness at `/fitness/` uses the same post editor. Its example has a desk, a gym
floor and a weekday strength class from 10 to 11. In Setup, expand Classes and
trainer availability to change the class name, hours and weekdays or choose a
trainer and a recurring unavailable window. Clear all weekdays to disable either
block. Resolve conflicting dated changes before moving the series. Use Coverage
for a one-day substitute. Keep client bookings outside Kvell. Instructor clearance
is separate from a role. In the combined preview, join Shared staffing from
Coverage to borrow a fictional float for desk or floor coverage. Studio A remains
local. Independent installations never connect to the preview room service.

In the combined preview at `/security/`, open Coverage and Shared staffing.
In the fictional shared pool, Cam Harper is cleared for Main entrance and
Jess Lake for Visitor gate. Both have overnight clearance. Choose the starting
weekday. An earlier end time means the next day. Shared bookings require
assignment access and expire with the room. Standalone editions stay isolated.
In Setup, use a later
opening than closing time for overnight coverage (for example 22:00 to 06:00).
One shift window under 24 hours applies to each service date. The opening date owns
the shift and time off. Coverage labels the next calendar day after midnight.
In Owner review, switch to owner to grant or revoke Visitor gate clearance by job.
Clear home, scheduled and recoverable placements before revoking. Renaming keeps
the same job. This preview resets on reload and verifies no real credentials.
A real installation needs its own persistence and access controls.

For a synthetic full-day assignment preview, start with `campProfile` in
`cloudflare/combined/department.ts`. Set the department words, minimum and preferred
staffing, and import availability. Supply a trusted assignment-profile meta element in
the installation HTML as shown in the loopback Workshop test in `cloudflare/combined/verify.mjs`.
Keep screen IDs stable when changing labels. The combined example lets Camp, ECLC and Front Desk join
a synthetic staffing room. Custom profiles keep assignments local.
Run `node --test cloudflare/combined/readiness.test.mjs` from the delivery root with
the pinned Node version to rehearse competing assignments, privacy, release,
retry and expiry offline. This uses the real worker with temporary in-memory storage.
The example reuses eight weeks of fictional Camp records. Installed permissions and identity
mapping require a separate host review.

## Maintain

| When | Check | If it fails |
| --- | --- | --- |
| At each handoff | Compare the running build, enabled departments and responsible administrator with the private record | Reconcile differences before changing the installation |
| When staff or responsibilities change | Review pending assignments and verify access and denial where supported | Restrict access and review future work with the owner |
| Before an update | Review local changes, dependencies, migrations and the last successful restore | Rehearse on an isolated copy before rollout |
| After an update or restart | Read a saved schedule, verify access and check an affected workflow | Pause affected writes and follow [Recover](#recover) if state is uncertain |
| On the owner’s maintenance schedule | Check dependency advisories, backup freshness and recovery contacts. Rehearse a restore | Record gaps and agree on a repair and retest date |

Use the owner’s approved maintenance schedule. This guide starts no automatic updates.

Start with [change a center's copy](skills/change/change-kvell/SKILL.md) and the [behavior contract](docs/protocol/README.md).
Check settings before editing. Protect local work and compare the running version with the record.
If they differ, reconcile first. Keep a private baseline and test each change on a separate copy.

For a clean build use Git for local history, Node and npm, and Rust via rustup with the pinned
toolchain in core/engine. In a disposable copy run `npm ci` at the root and in cloudflare.
From the root run `npm run lint`, `npm run types`, `npm test` and `npm run build:all`.
In core/engine run `cargo test --workspace --locked`. Verify rebuilt WASM against the intended
source and run the relevant host, data migration and [screen checks](skills/test/screen-check/SKILL.md).
These steps may need public dependencies. Supply any required earlier revision from the owner's
verified archive. Report missing prerequisites as blocked. Never fetch from an assumed upstream.

The original project's private handoff, publishing workflow, GitHub status and internal tooling
apply to its builders. Use your own private change log, one writer per copy and an independent
reviewer. Do not enable inherited workflows or deployment destinations without reviewing them.

Keep the [security rules](docs/SECURITY.md), permissions, history and conflict checks across every entry point.
Write the expected behavior and failing test first. Verify the fix, recovery and unchanged workflows.
Have a separate reviewer check that exact revision. Record it in OUR-CHANGES.md. Get explicit approval
before releasing to the named target. Recheck access and persistence there. The owner schedules security,
dependency, access and restore reviews. Import external changes only when requested.

## Recover

For an `--install` edition, History is an activity log. Use the owner's storage
service to stop writes and take a consistent snapshot of the whole installation,
including every department and its revision. For SQLite use its backup API or
close all connections before copying a fully checkpointed database. Keep the
previous build, department IDs, configuration and access policy with the backup.
Restore to separate private storage. Start the previous build against the copy,
check each department's saved assignments, dates, history and revisions, then
repeat with the candidate build. Save a change on the copy, restart the host,
confirm it persisted and check that the original is unchanged. Verify denied
access and competing edits before switching. On failure keep writes paused and
reopen the previous build with its matching data after reconciling later edits.

For editions with location file exports, follow [backup and move](skills/move/move-kvell/SKILL.md). Keep source, settings, access configuration
and data separately. One location export cannot recover every location or its sign-in settings.
Stop writes, preserve the current state and restore into a separate target. Compare counts, assignments
and supported history. Recheck access and denial. Reconcile newer changes before an approved switch.
Only roll back code when the previous build understands the current records. Never overwrite the only copy.

### Check the organization after a restore

A location file intentionally excludes access settings and links between jobs at different
departments (FILE-1 and DATA-74). Matching record counts alone cannot confirm a complete restore.

1. Keep the original available and rehearsal access restricted. Verify every expected location
   and its history first. Re-establish the access policy independently using the owner's records.
2. Have an authorized reviewer reconcile shared jobs against a trusted owner-held source.
   Never infer identity from a name. Record unresolved links privately and keep the affected
   schedules out of use until the owner verifies them.
3. Rehearse with two jobs for one person and a second person of the same name. Confirm that
   the correct jobs are linked. Change a shift and reopen the other department. A planner there
   should see unavailable time without the other job's details. Check a denied user as well.
4. Record an owner decision to switch only after these checks pass. If they fail, keep the
   original in service and repeat recovery separately. Never add job links to a location file.

### Enforce restricted recovery on a single SQLite host

For an installed edition, use [recoveryHost](cloudflare/combined/recovery.ts)
around **every** department request, including delegated actions. A static build cannot enforce closure.
The host authenticates each call and derives the run, owner and reviewer
permissions from trusted server records. Never accept these fields or a release
identifier from a client. Keep administrative commands on a restricted channel.

1. Before replacing a target, stop ingress and await a successful
   `gate.retire(owner)` to drain admitted operations. Transactions already
   admitted may finish. Do not swap storage until they finish. For a legacy
   host stop it completely. Preserve the original and take a consistent copy.
2. Give each new copy a fresh unique run ID and a separate fresh private SQLite
   control database outside the restored data. Never restore an earlier control
   database or reuse sessions. Create one `gate = recoveryHost(control, run)`
   per installation in a single process. Use that same control file and run
   after restart. On any error or unexpected state keep the target offline.
3. Call `gate.start({run, owner:true}, linkIds)` once with the complete independent
   inventory of unique opaque link IDs. A reviewer with `{run, reviewer:true}`
   uses `gate.pending(reviewer)` to resume and `gate.confirm(reviewer, id)` only
   after personally verifying each restored relationship against the protected
   source. For an empty list the reviewer must call `gate.verifyEmpty(reviewer)`
   after confirming no links should exist. Record success privately against the run.
   An empty pending list alone cannot prove verification. After interruption
   resume only with matching review evidence. If proof was lost, keep access
   closed and repeat with a fresh run and control database. Leave disputed items pending. If the
   inventory was wrong, retire this run and repeat with a fresh copy.
4. After all checks above, the owner calls `gate.reopen(owner)`. Store the returned
   release ID in fresh authenticated server sessions only. After restart an owner
   can retrieve it with `gate.active(owner)`. A null result grants no access.
   Never refresh an old session in place. Route requests through
   `gate.serve(request, session.release, authorize)` with the same authorization
   callback that verifies each request and selects its permitted store. Keep all role, availability and transaction checks.
5. Run `node --test cloudflare/combined/camp.test.mjs` with fictional records.
   Repeat on the chosen host with separate identities. Verify denied reads and
   saves during review, interruption, resumption, stale sessions and a successful
   authorized save after explicit reopening.

The gate tracks human confirmations. The owner provides identity, protected
link storage, actual link repair and availability checks. Keep controls outside
exports and history. For concurrent processes or other databases enforce the
same release and role checks inside each storage transaction and coordinate
draining across all workers. The single-process queue cannot protect bypasses.

## Organization and permissions

In an installed site, sign in as an owner and open **Organization and permissions**.
Select one person, enter one position per line and set access separately
for each department. Save, then check from the affected person's session. Cancel
discards the current form. If another owner saves first, reload and review the change.
Revoking access affects the next request. It cannot recall information already displayed.

The host supplies sign-in, ownership and the active directory. Give each person a
stable, nonsecret, never-reused ID. A position is a label only. Use **No access**
by default. **View schedule** receives the host-filtered schedule. **Assign only**
allows the existing constrained assignment API without opening a department document.
**Full department editor** can replace all department data. Reserve this for trusted
editors. No option grants ownership, overrides qualification checks on delegated
assignments, or permits editing the installation's enabled departments.

The [editor](cloudflare/combined/organizationEditor.ts) opens through [installed access](cloudflare/combined/installedAccess.ts). Use [organization.ts](cloudflare/combined/organization.ts) in the authenticated
host. Run after recovery, session, body size and installation checks. Deny requests
during recovery. Keep ownership outside the editable directory. For example

```ts
const store = sqliteOrganization(installation.privateDatabase);
const directory = {departments: installation.enabledIds, people: installation.activePeople};
if (new URL(request.url).pathname === '/api/kvell/v1/organization') {
    return organizationRequest(request, async () => session.isOwner
        ? {...directory, actor: session.id, store} : null);
}
return departmentRequest(request, organizationAuthorization(
    directory, store, session.id, (id, level) => hostGrant(session, id, level)
));
```

Serve HEAD, GET and PUT on the organization route. The editor is optional. Return
403 when unavailable. Enforce a 64 KiB request limit before buffering. Use one
private database per installation and include the access history in backups.
Alternatively supply a store with atomic revision comparison and actor history.
Provision department grants explicitly, including for owners needing editor access.
The hostGrant function must return an existing grant for the authenticated person,
department and level. Enforce narrower unit or group boundaries there. Recheck
authorization and active membership in the same transaction as each write.
For a supervisor, create `supervision(directory, store, session.id)` from
[supervision.ts](cloudflare/combined/supervision.ts) per authenticated request.
Call `schedules(date, read)` with a reader scoped to the authenticated person's
units for that date. Only view and edit grants can read. Discard previous results
on denial, missing data, a null result or a revoked session. Never cache across
people. For shared bookings call `assign(department, revision, commit)` with the
organization revision and an atomic host transaction. Check active membership,
revision, location, qualifications, links, schedule freshness and overlapping
assignments across all departments inside that transaction before writing.
Only assign and edit grants can book. On conflict refresh before retrying.
Return no hidden location or roster details to the caller.

Keep IDs stable across upgrades. Reconcile old permissions before re-enabling
a person or department. No external directory or identity provider is bundled.
