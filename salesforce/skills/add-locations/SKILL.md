---
name: add-locations
description: Use when converting an existing Salesforce installation to separate locations while preserving records.
---

# Add locations to an org that already has Kvell records

## When to use

Separate existing Salesforce records into locations.

## Inputs

Verified org, owner-approved mapping, export and current schema state.

First read [the rules for every skill](../../../skills/README.md#rules-for-every-section), [every part's](../../../MENU.md#rules-for-every-part) and [this part's sheet](../README.md).

## Allowed changes

Change only the specified location relationships and migration metadata.

## Execute

Salesforce won't add a master-detail field to an object that already has records, but it will turn a
lookup into one once every record has it filled. So: add the nine fields as lookups, fill them in,
then deploy Kvell as it is. An org with no Kvell records needs none of this.

Plain steps for any agent with a shell, Node and the Salesforce CLI (`sf`), run from the repository.
Name the org in every command. Only whoever coordinates the deploy runs these; nobody should use
Kvell in the org from step 2 until step 5 is done. `<folder>` is a new folder outside the repository.

What can go wrong, and what it costs: each deploy is all or nothing, so one that fails leaves the org
as it was. Step 4 isn't a one-way door either: a master-detail field can be turned back into a lookup,
the records keeping their location. What can't be undone is a record deleted, so step 0 comes first.

0. **Before anything.**
   1. *Keep a copy of the records.* Into `<export>`, a new folder outside the repository; it holds
      staff names, so nobody else gets it and it is deleted once step 5 is done:

      ```sh
      for o in $(ls salesforce/force-app/main/default/objects); do
        f=$(sf sobject describe --target-org kvell --sobject $o --json | jq -r '[.result.fields[].name] | join(",")')
        sf data query --target-org kvell --query "SELECT $f FROM $o" --result-format csv > <export>/$o.csv
      done
      ```

      Check that each file has as many records as the org: `sf data query --target-org kvell --query "SELECT COUNT() FROM <object>"`.
   2. *Switch off what saves on its own*, so no record arrives without a location. Forwarded mail:
      Setup (the gear, top right), **Email Services**, the Kvell service, **Edit** beside its address,
      untick **Active**, **Save**. The teacher's form, if it is on: **Sites**, **Edit** beside Kvell Time
      Off, untick **Active**, **Save**. Leave both off until step 5 is done.
1. **Add the fields as lookups.** The Kvell already there goes on working.
   1. `node salesforce/skills/add-locations/lookup-variant.mjs <folder>`. It says it wrote 9 lookup fields. (Its `--whole` variant
      takes each package folder as `deploy-to-org/deploy-copy.mjs` does, a TypeScript screen as its `.js`; on a Node of another major version than `.nvmrc`'s it stops and prints the `npx -y node@<.nvmrc's version> ...` command to use. For a center's own org, use its alias in place of `kvell` and add `--other-org` to every `deploy-copy.mjs` command (it refuses any alias but `kvell` without it).)
   2. In `<folder>`: `sf project deploy start --target-org kvell --source-dir salesforce/force-app --dry-run --wait 20`,
      then the same without `--dry-run`. It adds nine fields and one permission set, Kvell Add
      Locations, which lets whoever runs step 2 fill them in.
   3. `sf org assign permset --name Kvell_Add_Locations --target-org kvell`.
2. **Fill them in.** `sf apex run --target-org kvell --file salesforce/skills/add-locations/backfill-locations.apex`.
   Done means the output says `Still without a location: 0`. Any `Not filled` line names a record and
   why; put it right and run it again. Running it again is harmless. If it says the org must have
   exactly one center, stop and ask: it never guesses.
   It also counts deleted records still in the recycle bin without a location. Salesforce may count
   those against step 4. If there are any and step 4 is refused, ask the owner; never empty the
   recycle bin without their yes, since that can't be undone. The other way is to wait: Salesforce
   empties it after 15 days.
3. **Take the permission set away.** A master-detail field can't have one.
   1. `sf data query --target-org kvell --query "SELECT Id FROM PermissionSetAssignment WHERE PermissionSet.Name = 'Kvell_Add_Locations'"`,
      then `sf data delete record --target-org kvell --sobject PermissionSetAssignment --record-id <the Id>` for each.
   2. `sf project delete source --target-org kvell --metadata PermissionSet:Kvell_Add_Locations --no-prompt`, in `<folder>`.
      It deletes the copy in `<folder>` too, so `<folder>` is of no more use.
4. **Deploy Kvell**, from the repository on the version with locations, with `deploy-to-org` step 3.
   Salesforce turns the nine lookups into master-detail as part of it. **Skip its dry run (step 2):**
   Salesforce can't rehearse this ("Test only deployment cannot update a field from a Lookup to
   MasterDetail"). To rehearse the rest first, before step 1:
   `node salesforce/skills/add-locations/lookup-variant.mjs <another folder> --whole`, then in it
   `sf project deploy start --target-org kvell --dry-run --test-level RunLocalTests --wait 30` (both package
   folders its `sfdx-project.json` names).
   - If it says a record has no location, something was saved since step 2: start again at 1.1 with a
     new folder (the permission set is gone from the org and from the old one), then 2, 3 and this.
   - It may refuse the sharing ("Controlled by Parent") because, at that moment, the fields are still
     lookups. Then change the nine by hand, as below, which sets the sharing too, and deploy again.
   - If Salesforce refuses to change a field's type, a person changes the nine by hand. For each of
     Age Group, Room, Teacher, Special Day, Program, Program Day, Message Template, Request and Change:
     Setup (the gear, top right), **Object Manager**, the object, **Fields & Relationships**,
     **Location**, **Edit**, **Change Field Type**, choose **Master-Detail Relationship**, **Next**,
     then **Save**. The field's page then shows Data Type "Master-Detail(Kvell Center)". Then deploy again.
5. **Check.** Open Kvell: the center, its rooms and teachers look as before, and Setup's center section
   ends with "Add a location". Run the Apex tests on their own, as `deploy-to-org` step 3 says. Switch
   forwarded mail and the form back on (0.2, ticking **Active**), then delete `<export>`.

What to expect after:
- Undo can't take back a change made before step 2: filling a record in counts as a later change to it.
- The teacher's form, if it is on, still works: with one location its link needs nothing more.

Run once, on the kvell org, and it worked: the real deploy turned the nine lookups into master-detail and
set the sharing in one go, with nothing to do by hand. 148 records were filled in, and one record in the
recycle bin without a location didn't get in the way.

## Verify

Compare record counts by location and check that every intended record has the correct parent.

## Recover

If totals diverge, stop writes. Identify the last completed migration stage before resuming.

## Hand back

Record reconciled counts, outstanding relationships and the next authorized stage.
