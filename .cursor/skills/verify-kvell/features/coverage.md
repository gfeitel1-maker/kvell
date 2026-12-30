# Fill a Plant room opening

A director can choose a cleared technician for an exact interval and undo the assignment.

## Sub-features

- `coverage-open` finds Monday's Plant room opening.
- `coverage-choices` distinguishes eligible and unavailable choices.
- `coverage-assigned` confirms the replacement on the board.
- `coverage-restored` restores the original vacancy.

## How to get to it (user POV)

Choose Coverage from the Facilities sidebar and open the Plant room gap on the day board.

## Driving it with Chrome

Preconditions: Doctor passed. Monday shows Rae Stone in the Plant room.

Run `node .cursor/skills/verify-kvell/drive.mjs coverage ../verify-proof`.

- **Open.** Press Enter on the Plant room gap. Check 16:00 to 16:30 in the dialog.
- **Choose.** Sam Reed must be disabled and Lee Brook enabled. Type L in Staff.
- **Assign.** Press Enter on Assign staff. The opening disappears and Lee Brook and Rae Stone appear on the Plant room card.
- **Undo.** Click Undo. Only Rae Stone remains and the exact opening returns.

## Gotchas

An absent or different gap fails this journey. Never use the Workshop as a
substitute. A success message alone does not establish that the board changed.
