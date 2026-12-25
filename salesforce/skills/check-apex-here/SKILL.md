---
name: check-apex-here
description: Compile Kvell's Apex on this computer in about ten seconds, with no Salesforce org, to catch compile mistakes. Use after changing Apex or an object's fields, and before a deploy or dry run.
---

# Check the Apex here

First read [the rules for every skill](../../../skills/README.md#rules-for-every-section), [every part's](../../../MENU.md#rules-for-every-part) and [this part's sheet](../README.md).

`check.mjs` hands every class and trigger in `salesforce/force-app`, as the folder holds them now, to the Apex
compiler inside Salesforce's VS Code extension. It reaches no org and changes nothing in the repository. It is an early
check, **never a stand-in for the dry run** ([deploy-to-org](../deploy-to-org/SKILL.md), step 2).

It needs, already on this computer: the **Salesforce Apex** extension for VS Code, Java 11 or newer, and the
repository's `origin/main`. Without one it says **NOT CHECKED** and exits 2, which is not a pass.

1. From the repository's folder: `node salesforce/skills/check-apex-here/check.mjs <commit>`, the commit being the last
   one this branch holds that passed a dry run. On a branch cut from `main` leave it out. On work built on another
   branch, comparing with `main` calls valid Apex wrong (about 40 lines when it was tried). The script checks the folder
   it is in, not the one you run it from, and says which. It holds one Java process of about half a gigabyte at a time.
2. **Exit 0:** no new error. **Exit 1:** errors, one a line, as `file:line message`. Fix each and run it again.
   **Exit 2:** not checked; report it as that.
3. An error that names something Salesforce has and Kvell did not use before may be this tool's own (below). If it is,
   say so where you report the check, and let the dry run decide. A standard object or field reported as
   `Invalid type` or `Field does not exist` can be added to `STANDARD` in `check.mjs`.

## What is left out

The extension's copy of Salesforce's library is incomplete, so the compiler calls much valid Apex wrong (hundreds of
lines on Apex that Salesforce compiles). So the script also compiles the Apex as it was where this branch left
`origin/main`, which is taken to compile in Salesforce, and leaves out:

- any error worded exactly as one already drawn there (for a lower-case name that `does not exist`, only in the same
  file);
- anything that names one of Salesforce's own exception types (`System.…Exception`), which the copy doesn't know are
  exceptions;
- `Cannot lock rows for an SObject type…` (`FOR UPDATE`), which the stand-ins for Kvell's objects can't answer.

So a real mistake worded like one of those is not shown. With a commit named (step 1), the script compares with where
it and this branch last agreed.

## What it can't catch

- **Some compile errors Salesforce gives.** Known: a `[SELECT …]` passed straight to a method that takes either one
  record or a list (Salesforce calls it ambiguous), and giving a `NullPointerException` a message.
- **Anything that only shows when Apex runs:** tests failing, coverage, query and other limits, sharing and permissions,
  validation rules, records that don't save.
- **A query's own mistakes** beyond what the compiler reads, and anything in the metadata that isn't Apex.

## Known false alarms

A describe used for the first time (`…SObjectType`, `….fields`), and a method or property of Salesforce's library that
`origin/main` never used. On seven earlier changes that compiled, one (a large one) drew four such lines and six drew none.
