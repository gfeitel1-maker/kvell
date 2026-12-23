# The locked look

The colours, type, spacing and shared pieces are locked (D302, SHOW-785, SHOW-786). `scripts/lockedLook.test.js` holds two things:

- **The shared file stays as approved.** `scripts/look/approved.json` is every token and shared rule as they stood when it was
  locked; never edit it. A change, an addition or a removal needs the owner's decision first. With one in hand, change
  kvellStyles.css and run `node scripts/look/look.js approve D<number> "<why>"`, which records it in `scripts/look/changes.json`. The review
  reads that decision and refuses a change it doesn't allow. Moving a look out of screens into a shared piece, looking
  the same, is allowed by D302 itself.
- **Screens don't style.** A screen's own CSS, markup and code may arrange (display, grid, flex, position, width, order), never set
  colour, background, border, corner, shadow, type, padding, margin, gap or motion. `scripts/look/screens.json` lists what they still did
  by hand when the look was locked. A new screen starts with none. When you take some out, run `node scripts/look/look.js strike`. The list only gets
  shorter: the review refuses a line added to it, as the test can't tell.

Changing or renaming a rule on that list counts as new styling: move that look to a shared piece instead.
