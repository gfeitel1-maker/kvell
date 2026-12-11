---
name: add-locations
description: Move a Salesforce org that already has Kvell records to separate locations (D119), once. Use before the first deploy that includes the Center__c master-detail fields, when a deploy says "Cannot add master-detail relationship due to existing data rows".
---

# Add locations to an org that already has Kvell records

Salesforce won't add a master-detail field to an object that already has records, but it will turn a
lookup into one once every record has it filled. So: add the nine fields as lookups, fill them in,
then deploy Kvell as it is. An org with no Kvell records needs none of this.

Plain steps for any agent with a shell, Node and the Salesforce CLI (`sf`), run from the repository.
Name the org in every command. Only whoever coordinates the deploy runs these; nobody should use
Kvell in the org from step 2 until step 5 is done. `<folder>` is a new folder outside the repository.

1. **Add the fields as lookups.** The Kvell already there goes on working.
   1. `node skills/deploy-to-org/add-locations/lookup-variant.mjs <folder>`. It says it wrote 9 lookup fields.
   2. In `<folder>`: `sf project deploy start --target-org kvell --source-dir force-app --dry-run --wait 20`,
      then the same without `--dry-run`. It adds nine fields and one permission set, Kvell Add
      Locations, which lets whoever runs step 2 fill them in.
   3. `sf org assign permset --name Kvell_Add_Locations --target-org kvell`.
2. **Fill them in.** `sf apex run --target-org kvell --file skills/deploy-to-org/add-locations/backfill-locations.apex`.
   Done means the output says `Still without a location: 0`. Any `Not filled` line names a record and
   why; put it right and run it again. Running it again is harmless. If it says the org must have
   exactly one center, stop and ask: it never guesses.
3. **Take the permission set away.** A master-detail field can't have one.
   1. `sf data query --target-org kvell --query "SELECT Id FROM PermissionSetAssignment WHERE PermissionSet.Name = 'Kvell_Add_Locations'"`,
      then `sf data delete record --target-org kvell --sobject PermissionSetAssignment --record-id <the Id>` for each.
   2. `sf project delete source --target-org kvell --metadata PermissionSet:Kvell_Add_Locations --no-prompt`, in `<folder>`.
4. **Deploy Kvell**, from the repository on the version with locations, with `deploy-to-org` step 3.
   Salesforce turns the nine lookups into master-detail as part of it. **Skip its dry run (step 2):**
   Salesforce can't rehearse this ("Test only deployment cannot update a field from a Lookup to
   MasterDetail"). To rehearse the rest first, before step 1:
   `node skills/deploy-to-org/add-locations/lookup-variant.mjs <another folder> --whole`, then in it
   `sf project deploy start --target-org kvell --dry-run --source-dir force-app --test-level RunLocalTests --wait 30`.
   - If it says a record has no location, someone saved something since step 2: run step 2 again
     (after 1.3), step 3, then this.
   - If Salesforce refuses to change a field's type, a person changes the nine by hand. For each of
     Age Group, Room, Teacher, Special Day, Program, Program Day, Message Template, Request and Change:
     Setup (the gear, top right), **Object Manager**, the object, **Fields & Relationships**,
     **Location**, **Edit**, **Change Field Type**, choose **Master-Detail Relationship**, **Next**,
     then **Save**. The field's page then shows Data Type "Master-Detail(Kvell Center)". Then deploy again.
5. **Check.** Open Kvell: the center, its rooms and teachers look as before, and Setup's center section
   ends with "Add a location". Run the Apex tests on their own, as `deploy-to-org` step 3 says.

What to expect after:
- Undo can't take back a change made before step 2: filling a record in counts as a later change to it.
- The teacher's form, if it is on, still works: with one location its link needs nothing more.

Not yet checked: steps 1 to 4 haven't been run in any org.
