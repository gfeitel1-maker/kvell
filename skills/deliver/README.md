# Deliver: building a center's own Kvell

## What goes here

Putting together what a center picked from [the menu](../../MENU.md) and handing it over, and putting
main live on the builders' own places once a change merges. How each
piece is built is in its part's own skills; this section strings them together. Changing what Kvell
does is [change](../change/README.md); moving a center's data is [move](../move/README.md).

## Rules

As well as [the rules for every section](../README.md#rules-for-every-section):

1. Build only what the menu marks "Built". Anything else is new work, and the center is told so
   before it is promised.
2. Build from a commit whose checks all passed, and say which commit it was.
3. The center's own account, org or computer is theirs: they sign in and agree to any terms
   themselves.
4. Price, contract and licence questions are the owners' to answer, never a builder's or an agent's.
5. Nothing about a center (its name, people or choices) goes into this repository.

## Skills

| Skill | Use it to |
|---|---|
| [build-to-order](build-to-order/SKILL.md) | Build and hand over the Kvell a center picked from the menu |
| [set-up-security](set-up-security/SKILL.md) | Set up, check and replace a center's security settings: the form's private link, each location's email address, the access managers |
| [deploy-main](deploy-main/SKILL.md) | Merge a pull request, then put main live on the builders' own org, Cloudflare app and trial site |
