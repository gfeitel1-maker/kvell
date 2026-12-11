# Vendors: a shelf for each

## What goes here

Whatever is true of one vendor only: how Kvell gets there, signs people in, keeps its records and
sends mail. One folder each, starting with a `VENDOR.md` that answers the same questions
([VENDOR-TEMPLATE.md](VENDOR-TEMPLATE.md)), then that vendor's own skills.

| Vendor | How far Kvell goes there |
|---|---|
| [salesforce](salesforce/VENDOR.md) | Full |
| [cloudflare](cloudflare/VENDOR.md) | Part |
| [this-computer](this-computer/VENDOR.md) | Part |

**Full** means a center can run its day there, with everything the protocol says is in force.
**Part** means less than that. The shelf says what doesn't work, or hasn't been tried. A vendor with no shelf isn't guessed at: say Kvell
doesn't run there yet, and that [move-kvell](../move/move-kvell/SKILL.md), "Another backend", is how it would.

## Rules

As well as [the rules for every section](../README.md#rules-for-every-section):

1. Read the vendor's `VENDOR.md` before touching anything there.
2. Name the center's own account or org in every command. Never use a tool's default. Skills on
   the Salesforce shelf say `kvell`, the builders' own org: use the center's alias in its place.
3. What isn't known is written "not known yet", never guessed.
4. Nothing a person can't undo without their yes, and a rehearsal first wherever the vendor has one.
5. Adding a vendor: copy the template to `<vendor>/VENDOR.md`, answer every question, add a row above.
   Start at Part.

## Skills

| Skill | Use it to |
|---|---|
| [salesforce/deploy-to-org](salesforce/deploy-to-org/SKILL.md) | Put Kvell in a Salesforce org, with its email and form |
| [salesforce/load-demo-center](salesforce/load-demo-center/SKILL.md) | Fill an empty org with a made-up center |
| [salesforce/private-locations](salesforce/private-locations/SKILL.md) | Once, for an older org: make its locations private |
| [salesforce/add-locations](salesforce/add-locations/SKILL.md) | Once, for an older org: sort its records into locations |
| [cloudflare/run-kvell-cloud-here](cloudflare/run-kvell-cloud-here/SKILL.md) | Run Kvell on Cloudflare on this Mac, with a made-up center |
| [this-computer/build-windows-program](this-computer/build-windows-program/SKILL.md) | Build Kvell.exe, Kvell on one Windows computer |
| [this-computer/run-kvell-here](this-computer/run-kvell-here/SKILL.md) | Start Kvell on one computer from its source, with a made-up center |
