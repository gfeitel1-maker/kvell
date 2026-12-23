# The locked look

The colours, type, spacing and shared pieces are locked (D302, SHOW-785, SHOW-786). `scripts/lockedLook.test.js` holds two things:

- **The shared file stays as approved.** `scripts/look/approved.json` is every token and shared rule as they stood when it was
  locked; never edit it. A change, an addition or a removal needs the owner's decision first. With one in hand, change
  kvellStyles.css and run `node scripts/look/look.js approve D<number> "<why>"`, which records it in `scripts/look/changes.json`. The review
  reads that decision and refuses a change it doesn't allow. Moving a look out of screens into a shared piece, looking
  the same, is allowed by D302 itself.
- **Screens don't style.** A screen's own CSS, markup and code may arrange (display, grid, flex, position, width, order, a margin of auto or 0),
  and nothing else: colour, background, border, corner, shadow, type, padding, margin, gap and motion come from a shared piece.
  `scripts/look/screens.json` is what they still did by hand when the look was locked; never edit it. A new screen starts with nothing. When you take some
  out, run `node scripts/look/look.js strike`, which records it in `scripts/look/gone.json`, so it can't come back.

Changing or renaming a rule on that list counts as new styling: move that look to a shared piece instead. A file that is only renamed or
moved is the one exception: change its name in `screens.json` and in `gone.json`, and the hash of `screens.json` in the test,
and say so for the review.

The test can't tell whether a decision named in `changes.json` is the owner's and says this, or whether a line was taken out of
`gone.json` or `changes.json`, or a hash changed. The review checks those.

In code, any use of `.style` but to place a thing is flagged, on a plain object too: call that property something else.
