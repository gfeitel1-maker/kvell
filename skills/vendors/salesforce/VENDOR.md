# Salesforce

**Level:** Full.

## What it is

The first place Kvell runs: Lightning screens and Apex (`force-app/`). A center needs a Salesforce org of
its own and an admin for it. Kvell adds no charge; what Salesforce costs the center is not known here.

## Putting Kvell there

[deploy-to-org](deploy-to-org/SKILL.md), rehearsed with its dry run. An org with no Kvell yet needs
nothing else; an older one may first need [private-locations](private-locations/SKILL.md) or
[add-locations](add-locations/SKILL.md), once each. [load-demo-center](load-demo-center/SKILL.md) gives an
empty org something to show. To take a change back, deploy the version before it; a field already
added stays.

## Signing in, and who sees what

Salesforce's own sign-in. The Kvell Admin permission set opens Kvell; Kvell Overseer says who may open each
location. Locations are private, and shared by Kvell (`docs/protocol/access.md`, `docs/SECURITY.md`).

## Where the records are kept

In the center's org, as the objects in `docs/data.md`. Kvell's door is `KvellDoor` (Apex). Salesforce's
own administrators can see everything in it.

## Email and the time-off form

Messages go by Salesforce's own email, within its daily limit (`README.md`, "Sending messages from
Salesforce"). Forwarded requests come to an address a person makes (deploy-to-org, step 4a). The form is
a public page that ships turned off (step 7).

## Backups, and leaving

Kvell saves and opens a Kvell file there ([move-kvell](../../move/move-kvell/SKILL.md)). Salesforce's
own **Data Export** is a second copy, and the only one that can't be opened in another Kvell.

## What doesn't work here

Nothing in the protocol is left out. Not tried in a real org yet: the time-off form through an active
site, and any example center but `demo` through the loader.
