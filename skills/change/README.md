# Change: making Kvell do something different

## What goes here

Understanding a copy of Kvell, changing it, and taking a newer version without losing a center's own
changes. How it looks is [design](../design/README.md); putting it in an org is
[vendors](../vendors/README.md).

## Rules

As well as [the rules for every section](../README.md#rules-for-every-section):

1. See whether a setting already does it before changing any code.
2. Write the behaviour, its statement in the protocol and its test together.
3. Never delete, skip or weaken a test to make a change fit.
4. Keep the coverage rules and the screens free of any vendor's code.
5. Deploy to a center's Kvell only on their yes.

## Skills

| Skill | Use it to |
|---|---|
| [change-kvell](change-kvell/SKILL.md) | Understand a center's copy, change it, or take a newer Kvell |
| [add-protocol-statement](add-protocol-statement/SKILL.md) | Write down what Kvell does, with the test that proves it |
