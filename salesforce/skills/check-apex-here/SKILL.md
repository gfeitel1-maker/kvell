---
name: check-apex-here
description: Use for local Apex checks without an org. Live Salesforce validation remains separate.
---

# Check the Apex here

## When to use

Check Apex locally before requesting org validation.

## Inputs

Source revision, local compiler and the exclusions below.

First read [the rules for every skill](../../../skills/README.md#rules-for-every-section), [every part's](../../../MENU.md#rules-for-every-part) and [this part's sheet](../README.md).

## Allowed changes

Produce local diagnostics only. No org operations.

## Execute

`check.mjs` hands every class and trigger in `salesforce/force-app`, as the folder holds them now, to the Apex
compiler inside Salesforce's VS Code extension. It reaches no org and changes nothing in the repository. It is an early
check, **never a stand-in for the dry run** ([deploy-to-org](../deploy-to-org/SKILL.md), step 2). It also checks that
the custom fields (`…__c`, `…__r`) of Kvell's own objects named in `[SELECT …]` queries and in
`SObjectType.<object>.fields.<field>` are in the `objects` folder.

**Mac only.** Elsewhere it says NOT CHECKED.

It needs, already on this computer: the **Salesforce Apex** extension for VS Code, Java 11 or newer, and the
repository's `origin/main`. Without one it says **NOT CHECKED** and exits 2, which is not a pass. It says the same when
there is no Apex to check, and when the Apex and objects are the same as the commit compared with (on `main`, or
with `HEAD` named): there is nothing to compare, so name an earlier commit that passed a dry run.

1. From the repository's folder: `node salesforce/skills/check-apex-here/check.mjs <commit>`, the commit being the last
   one this branch holds that passed a dry run. On a branch cut from `main` leave it out. On work built on another
   branch, comparing with `main` calls valid Apex wrong (about 40 lines when it was tried). The script checks the folder
   it is in, not the one you run it from, and says which. It holds one Java process of about half a gigabyte at a time.
2. **Exit 0:** no new error. **Exit 1:** errors, one a line, as `file:line message`. Fix each and run it again.
   **Exit 2:** not checked; report it as that.
3. An error that names something Salesforce has and Kvell did not use before may be this tool's own (below). If it is,
   say so where you report the check, and let the dry run decide. A standard object or field reported as
   `Invalid type` or `Field does not exist` can be added to `STANDARD` in `check.mjs`.

### What is left out

The extension's copy of Salesforce's library is incomplete, so the compiler calls much valid Apex wrong (hundreds of
lines on Apex that Salesforce compiles). So the script also compiles the Apex as it was where this branch left
`origin/main`, which is taken to compile in Salesforce, and counts, **file by file**, how often each error is worded
there. Only what a file has more of is reported.

A few shapes are left out even when they are new, because the copy gets them wrong every time:

- throwing or catching one of Salesforce's own exception types (`System.…Exception`), `instanceof` on one, and calling
  `getMessage`, `setMessage`, `getTypeName`, `getStackTraceString`, `getLineNumber`, `getCause` or `getDml…` on one;
- `USER_MODE` and `SYSTEM_MODE` "does not exist", and `FOR UPDATE` on a `…__c` object ("Cannot lock rows");
- a describe (`Schema.SObjectType.Kvell_…__c`, `Kvell_…__c.SObjectType`) of an object or field that is in the folder;
- handing a Salesforce exception to one of Kvell's own methods that declares `Exception` in that place.

A call into one of Kvell's own classes that names a method the class doesn't have, or hands a Salesforce exception to
a method that doesn't take `Exception`, is always reported.

So some real mistakes are not shown: one worded exactly like an error the same file already had (fix one and make
another like it, and the count is the same); a wrong *other* argument in a call that also hands over an exception; and,
for calls on an inner class (`KvellX.Inner`) and for constructors, a change that stops them taking `Exception`.
With a commit named (step 1), the script compares with where
it and this branch last agreed.

### What it can't catch

- **Some compile errors Salesforce gives.** Known: a `[SELECT …]` passed straight to a method that takes either one
  record or a list (Salesforce calls it ambiguous), and giving a `NullPointerException` a message.
- **Most of what is inside a query:** a misspelt standard field (`Nmae`), a query built as
  text (`Database.query`), and `[FIND …]` searches. Only the custom field and list names above are checked.
- **Anything that only shows when Apex runs:** tests failing, coverage, query and other limits, sharing and permissions,
  validation rules, records that don't save.
- Anything in the metadata that isn't Apex.

### Known false alarms

A describe written another way (`…SObjectType`, `….fields` alone), a method or property of Salesforce's library that
the compared commit never used, and code moved to another file or a renamed file (its old noise counts as new). On
seven earlier changes that compiled, one (a large one) drew five such errors, all describes, and six drew none.

## Verify

Confirm the compiler ran on the intended files. Distinguish actual errors from documented tool limits.

## Recover

Resolve missing tooling or isolate a diagnostic. Leave uncompiled paths explicitly unverified.

## Hand back

Report compiler result, excluded files and outstanding org checks.
