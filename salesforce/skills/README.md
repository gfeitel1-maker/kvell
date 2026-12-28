# Salesforce

**Level:** Full.

## What it is

The first place Kvell runs: Apex, records and settings (`salesforce/force-app/`), with the shared
screens from `core/screens/`; a deploy sends both (the two package folders in `sfdx-project.json`).
Several admins each sign in, and an AI assistant can run Kvell here through the connector
(`salesforce/connect/`, `npm run kvell` or `npm run kvell:mcp`; `skills/use/operate-kvell`). A center needs a Salesforce org of
its own and an admin for it. Kvell adds no charge; what Salesforce costs a center, and its
terms, are between the center and Salesforce: not known yet here. (From this repository, 2026-12-11.)

## Putting Kvell there

[deploy-to-org](deploy-to-org/SKILL.md), rehearsed with its dry run. An org with no Kvell yet needs
nothing else. An older one may first need [private-locations](private-locations/SKILL.md) or
[add-locations](add-locations/SKILL.md), once: deploy-to-org's step 8 says which, and in what order. [load-demo-center](load-demo-center/SKILL.md) gives an
empty org something to show. To take a change back, deploy the version before it; a field already
added stays.

## Signing in, and who sees what

Salesforce's own sign-in. The Kvell Admin permission set opens Kvell; Kvell Overseer says who may open each
location. Locations are private, and shared by Kvell (`docs/protocol/access.md`, `docs/SECURITY.md`).

That is a center not moved over. One can be moved to **People and access**, once and for good, by whoever runs its
Salesforce account: super admins then decide who opens what, and that second permission set is taken away (ACCESS-54 to
ACCESS-77). How: [move-over](move-over/SKILL.md). No center has been moved.

## Where the records are kept

In the center's org, as the objects in `docs/data.md`. Kvell's door is `KvellDoor` (Apex). Salesforce's
own administrators, anyone given View All Data, and perhaps people above a location's owner can see
records too (`docs/SECURITY.md`).

These write past the door, and leave no history: deploy-to-org step 5 (link keys), load-demo-center,
private-locations step 3 and add-locations step 2. Sending messages keeps its own history.

## Email and the time-off form

Messages go by Salesforce's own email, within its daily limit (`README.md`, "Sending messages from
Salesforce"). Forwarded requests come to an address a person makes (deploy-to-org, step 4a). The form is
a public page that ships turned off (step 7).

## Backups, and leaving

Kvell saves and opens a Kvell file there ([move-kvell](../../skills/move/move-kvell/SKILL.md)). Salesforce's
own **Data Export** is another copy, but Kvell can't open it. How long Salesforce keeps what is deleted
or lost, beyond the recycle bin's 15 days: not known yet.

## What doesn't work here

Whatever the protocol marks "planned". Not tried yet: a production org; installing Kvell as an
unmanaged package; the time-off form through an active site; any example center but `demo` through the
loader; moving a center over to People and access, or naming a super admin again (check-only runs alone, and the newest of it
never compiled there), so no real center is moved until a made-up one has been.

## Skills

First read [the rules for every part](../../MENU.md#rules-for-every-part).

| Skill | Use it to |
|---|---|
| [deploy-to-org](deploy-to-org/SKILL.md) | Put Kvell in a Salesforce org, with its email and form |
| [check-apex-here](check-apex-here/SKILL.md) | Catch Apex compile mistakes on this computer, with no org |
| [load-demo-center](load-demo-center/SKILL.md) | Fill an empty org with a made-up center |
| [private-locations](private-locations/SKILL.md) | Once, for an older org: make its locations private |
| [add-locations](add-locations/SKILL.md) | Once, for an older org: sort its records into locations |
| [move-over](move-over/SKILL.md) | Move a center over to People and access, once; or name a super admin again when all are lost |
