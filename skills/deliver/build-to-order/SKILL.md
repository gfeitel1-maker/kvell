---
name: build-to-order
description: Use when packaging and handing off a new center installation. Confirm the menu, host, enabled features and acceptance checks.
---

# Build a center's Kvell to order

## When to use

Prepare a center’s selected installation for handover.

## Inputs

Owner choices, approved source, host, target and acceptance contact.

First read [the rules for every skill](../../README.md#rules-for-every-section) and [this section's](../README.md#rules).

## Allowed changes

Build the selected package. Publishing, account changes and optional extras require explicit scope.

## Execute

Start with the [owner record](../../../OWNER.md#before-you-start) and a checked
source snapshot. Confirm the receipt and run the local owner preflight.

- **Temporary preview.** Build [selected departments](../../../OWNER.md#choose-independent-departments).
  Use fictional data. Verify a reload discards the change. Hand back the build selection,
  source and limits. No durable backup exists. Stop here.
- **Saved independent installation.** Follow [installed storage](../../../OWNER.md#persist-an-independent-installation).
  Run the offline drill. On the chosen host verify sign-in, denied access, a saved change
  after restart and [isolated recovery](../../../OWNER.md#recover) with restricted reopening.
  Hand over the host backup procedure and matching software revision. Continue at step 8
  only after the owner can repeat the checks.
- **Platform edition.** Follow the menu below.

1. **Read the menu with the person.** Open [MENU.md](../../../MENU.md). Section 1: where will the
   center's records be kept? Section 2: which ways in and extras do they want? Write their picks down
   outside this repository.
2. **Check every pick is built.** Each must say "Built" for the place they chose. For any that says "Not
   built yet", tell the person it is new work, and stop there for that pick until they decide.
3. **Start from a checked commit.** On `main`, run every check in
   [update-every-part](../../change/update-every-part/SKILL.md) steps 3 and 4. Note the commit
   (`git rev-parse HEAD`).
4. **Build the place they chose,** with its part's skill from MENU.md section 1, using the center's own
   org, account or computer, never the builders':
   - Salesforce: [deploy-to-org](../../../salesforce/skills/deploy-to-org/SKILL.md), with the center's
     alias (`deploy-copy.mjs` takes an alias other than `kvell` only with `--other-org` added, in words). Email is its step 4a; the time-off form is its step 7, on the center's yes (it ships
     turned off).
   - One computer: [build-windows-program](../../../windows/skills/build-windows-program/SKILL.md).
   - Cloudflare: [put-kvell-on-cloudflare](../../../cloudflare/skills/put-kvell-on-cloudflare/SKILL.md).
5. **Add the extras** they picked. On Salesforce: email and the form as in step 4; locations kept to
   the people chosen come with the deploy (an older org: deploy-to-org step 8); the AI assistant:
   [operate-kvell](../../use/operate-kvell/SKILL.md), "Connect". On Cloudflare, several admins and
   their locations come with putting it there: who may sign in and who oversees are its steps 6 and 7; the teacher form is its "The teacher form", on
   the center's yes.
6. **Try it as the center will:** before handing over, do one morning's work on the same build in the
   preview or the builders' own place (record an absence, assign a cover, see the day). Then open
   Kvell in the center's place and check it opens: on the first setup's box when it is empty, or on
   This week when they brought a Kvell file. Made-up records never go into a center's place. Say what you saw.
7. **Hand over:** what was built, from which commit, where it runs, how to back it up (Setup, "Back
   up or move"), and what the part's sheet says doesn't work there yet.

8. Give the owner the checked source snapshot, revision and separately recorded checksum, license
   and notices, locked dependencies, matching WASM, build and verification tools and [owner guide](../../../OWNER.md).
   Package reviewed source only. Exclude private history, local settings, credentials and records.
   In a fresh directory without the builders' workspace, run `node scripts/check-owner.mjs` with the
   pinned Node. Have a second maintainer demonstrate setup, a reversible local change and recovery
   using the owner's own access. Record untested steps and limitations. Confirm responsibility
   transfer with the owner. Future maintenance belongs to them.

## Verify

Run the owner preflight on a clean copy. For previews verify reset. For saved editions have the owner demonstrate sign-in where supported, a saved change and recovery.

## Recover

Hold handover if a dependency is missing or the copy relies on builder access. Rebuild from the verified source.

## Hand back

Provide the package checksum, owner record, recovery instructions and acceptance gaps.
