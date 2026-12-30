# Add a department to your copy

Copy this worksheet into your private change log. A maintainer or an AI can walk through it
with the owner. Use fictional examples. Keep credentials, real schedules and personnel details
out of the worksheet. This is an engineering template, not an active installation switch.

## Define what the director can do

| Decision | Owner's answer |
| --- | --- |
| Department name, stable identifier and responsible owner | |
| Locations it operates at, including shared facilities | |
| Who may view, plan, change access and share work | |
| Staff jobs, groups and assignment choices | |
| Setup sections, daily tasks and words the department uses | |
| Rules that apply and rules to exclude | |
| Required import fields, optional fields and ambiguity handling | |
| What survives disabling, recovery and an upgrade | |

Write one example the director accepts and one they reject. Use the same person in two jobs.
Make sure a location change cannot grant access. A job title never grants authority.

## Trace a complete change

1. Start from the authorized department. Follow core/screens/lwc/kvellKinds and kvellSetup for
   the current choices. The existing sheet supports early childhood. Do not register another
   department as a renamed preschool or create an extra location to choose it.
2. Define behavior in core/engine. Reuse dated access decisions, the record keeper and history.
   Keep host field names in translation code. Use WebAssembly for browser rules and TypeScript
   for screens and host connections. Keep the existing shared typography and spacing.
3. Trace the same change through review, save, reload, conflict, undo and restore. Check
   permissions again at save. A successful preview provides no permission to write.
4. Check the original department alone, the new department alone and both at one facility.
   Switch away during a save. Test a lost reply, revoked access and an unavailable department.
   Confirm only the intended record changed after reopening. Include a keyboard and phone check.

For example, a camp director can assign a unit head to a group. A staff list requires a name
and job, permits a blank group and contains no itinerary, day or repeat rule. No ratio is needed.
The same facility's preschool still calculates room coverage. Verify both outcomes independently.

## Record host evidence

| Host | What to check | Revision and evidence |
| --- | --- | --- |
| Cloudflare first | Local SQLite, signed-in and denied reads, interrupted writes and restart | Unverified |
| Windows | Local file, close and reopen, same conflict and recovery cases | Unverified |
| Salesforce | Authorized test org, Apex behavior, permissions and history | Unverified |

Run the owner guide checks in a separate copy. Record the test inputs, expected and observed
outcomes and remaining gaps. Never infer a host pass from another host. Keep the original
installation recoverable until the owner approves the new version and verifies the result.

## Repeat after every new department

Run Improve Codebase Architecture against the new module and its nearest existing
sibling before accepting the module. A maintainer without the skill can use this review.

1. Trace one action from its typed screen through the authenticated host to the
   saved revision and back. Trace refusal, recovery, installation and a second build.
2. Remove the new profile in a disposable copy. Identify branching, copied UI,
   provider assumptions or duplicated rules left outside it. Compare putting the
   behavior behind an existing interface with leaving it in the department.
3. Have a different reviewer examine the change. Record the shared boundary,
   department exception and the required test titles in department-reviews.json.
   For a proposed redesign, present options before changing the product.
4. Run npm run lint and the combined browser build. Repeat the review after fixes.
   A missing module review fails prelint. The check verifies inventory and evidence
   references. The reviewer judges whether the design is sound.

## Repeat when a workflow changes or a bug is found

Drive the real screen at phone and desktop sizes. Try an empty state, a stale
selection, cancellation, a second writer and a retry. For each failure:

1. Keep the smallest synthetic reproduction, observed result, intended result and
   revision. Reproduce before editing. Distinguish a bad selector from a bad screen.
2. Classify the fix. Centralize repeated behavior. Express impossible states with
   types. Use lint for precise structural rules and executable tests for behavior.
   Escalate product decisions or host responsibilities instead of guessing.
3. Prove the new check fails on the old behavior or an isolated mutation, passes
   after the fix and covers recovery. Repeat the original drive and a sibling
   workflow. Record results in the private handoff. Repeat until no failures remain.

Run npm run lint for the host and review checks, npm run types for negative type
cases, npm test for screen behavior, then the combined browser build from OWNER.md.
Keep guidance in project documentation. Code comments explain product behavior.

List all required test titles in the fourth field as an array. Include the tests
through camp.test.mjs. Pre-push lint requires exactly one executed pass per
title in the registered file. Skipped tests, pending tests and suite names
provide no evidence. Screens part 1 separately drives standalone
Facilities in Chrome and compares observed states in order with the feature
index. Update the index, procedure and driver together when behavior changes.
Keep independent review evidence private and tied to the final commit.
