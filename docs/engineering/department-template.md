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
