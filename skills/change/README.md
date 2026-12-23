# Change: making Kvell do something different

## What goes here

Understanding a copy of Kvell, changing it, and taking a newer version without losing a center's own
changes, and carrying each change to every part. How it looks is [design](../design/README.md);
putting it somewhere is that part's skills, listed in [MENU.md](../../MENU.md).

## Rules

As well as [the rules for every section](../README.md#rules-for-every-section):

1. See whether a setting already does it before changing any code.
2. Write the behaviour, its statement in the protocol and its test together.
3. Never delete, skip or weaken a test to make a change fit.
4. Keep the coverage rules and the screens free of any part's code.
5. Deploy to a center's Kvell only on their yes.
6. A change isn't done until it has reached every part it belongs in ([update-every-part](update-every-part/SKILL.md)).

## Skills

| Skill | Use it to |
|---|---|
| [change-kvell](change-kvell/SKILL.md) | Understand a center's copy, change it, or take a newer Kvell |
| [add-protocol-statement](add-protocol-statement/SKILL.md) | Write down what Kvell does, with the test that proves it |
| [update-every-part](update-every-part/SKILL.md) | Carry a change to every part, and prove each still builds and passes |
| [type-a-screen](type-a-screen/SKILL.md) | The types the screens share, how the checker is held, and `same-code.mjs`, which shows Salesforce is sent the same code |
| [type-connecting-code](type-connecting-code/SKILL.md) | Write or move the code that connects the parts in TypeScript, with only its types erased by the build |
| [write-a-screen-in-typescript](write-a-screen-in-typescript/SKILL.md) | Write or change a screen in TypeScript (its only source), and show every part, Salesforce included, gets the same code |
