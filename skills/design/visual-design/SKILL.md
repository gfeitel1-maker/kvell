---
name: visual-design
description: Use before designing or reviewing a Kvell screen, its content hierarchy, controls or interaction states.
---

# Designing and reviewing a Kvell screen

## When to use

Design or critique a screen and its interaction states.

## Inputs

User task, approved visual references and supported viewport sizes.

First read [the rules for every skill](../../README.md#rules-for-every-section) and [this section's](../README.md#rules).

## Allowed changes

Keep critique read-only. Implement only the approved design scope.

## Execute

Kvell is a work tool. An early childhood admin team keeps it open all day to see which rooms are covered and to fix the ones that aren't. Every visual choice serves one question: can the admin see what needs them and act on it without hunting? Familiar beats clever. The grid is the crown jewel (D71) and the place to make one deliberate move. Everything else stays calm and consistent.

Settled decisions come before this skill. Read `wiki/decisions.md` first. The rules that bind every screen:
- three colours: warm grey #f6f5f2, white, blue #2f5d8a (D15, D20)
- one button and one card (D18, D45, D46)
- greys for text and lines, and no dark mode (D47)
- no legend: every mark explains itself (D55)
- problems shown in blue shades with a pattern and an icon, never a warning colour (D59, D62)
- on the grid, colour and counts, with words only on hover and for screen readers (D61, D70)
- rooms, not teachers, on the day's board (D67, D184: one board, no view by teacher)
- time down the left everywhere (D69)
- chosen means lightly shaded with a full outline, never an edge bar (D73)
- only ratio is flagged (D74)
- details may open in place (D79)

If this skill and a decision disagree, the decision wins: fix this file in the same change.

### Steps

1. **Name the job.** Write one sentence: who uses this screen, what they decide on it, and what they do next. If you can't, stop and read the spec (`wiki/product/spec.md`).
2. **Lay out the shell before the details.** The order is fixed:
   - the screens list on the left, a full-height rail that folds (`kvellNav`, D206)
   - the top bar over every screen: its name (or the chosen person's or room's), the way back, the date arrows and Today where it moves through dates, the search at its right end (D218)
   - the work area
   - the side panel on the right, if the screen has one, holding only the chosen item and the screen's own tools (D218)
   Then decide where this screen's one point of emphasis is. Only one element may be the loudest thing on the screen.
3. **Use only tokens** (the full catalogue of tokens, shared classes and layout patterns is `skills/design/styling-conventions/SKILL.md`). Use only the tokens and classes in `core/screens/lwc/kvellStyles/kvellStyles.css`. If you need something new, add it there as a token with a comment naming the decision it serves. Never set a one-off value in a component. `scripts/styles.test.js` fails on stray colours.
4. **Choose where details open, using the rule below.** Write the choice in the component's CSS comment.
5. **Design every state** in the States section before calling the screen done.
6. **Write the words** to the Writing rules.
7. **Look at it.** Take screenshots at 1440, 1180, 1024, 720 and 390px wide (below 600px is the phone, SHOW-68), and at 200% zoom, with the synthetic demo center (the preview, or `salesforce/skills/load-demo-center`). Do the squint test: blur your eyes. The reading order should still hold:
   - the page title
   - the one thing that needs attention
   - the groups
   - the rest
   Code that passes its tests has not been looked at; a screenshot is the evidence.
   To shoot every screen of the preview in one go: build it (`npm run -s preview:build`), serve it
   (from the repository root, `python3 -m http.server 5310 --directory core/preview --bind 127.0.0.1`; it is then at http://localhost:5310), then run
   `AX=1 node skills/design/visual-design/shoot.mjs <out-folder> 1440 900` (and again at 1024 768). It drives a
   throwaway headless Chrome, saves one PNG per screen state, and with `AX=1` also writes what a
   screen reader is told, the first 60 Tab-key stops and anything cut off (`<screen>.ax.txt`); a
   line `CUT OFF on <screen>` in its output is a defect to fix before showing anyone. `ONLY=05,10` limits it to
   some screens. Served on another port, say so with `PORT=5313` (and `CHROME_PORT` if another
   shoot is running).
8. **Run the review checklist and the anti-pattern list** at the end of this file. Fix, re-shoot, check again. Do at least two rounds before showing the project's owner (D77).
9. **Learn from it (double loop).** After a review, ask two questions:
   - Which finding would have been caught earlier by a rule?
   - Did a rule here produce a bad result?
   Add the first kind to the checklist, or better, to `scripts/styles.test.js`. Fix the second kind in this file. Note both in the change description. When a mistake happens twice, it becomes a check.

### Principles

- **Calm by default, loud only where something is wrong.** A covered room should be quiet. A room that is short should be the most visible thing on the screen. If everything is emphasised, nothing is.
- **Hierarchy comes from weight, tone and spacing, not size alone.**
  - Group tightly within a group and leave generous space between groups.
  - Leave more space above a heading than below it.
  - One spacing value used everywhere is what makes a screen flat.
- **Use three planes, no more:**
  - Sunken: the grey well that work sits in.
  - Surface: white cards and columns.
  - Lifted: whatever is hovered, chosen or floating.
  Use depth only for state or hierarchy, never for decoration.
- **Blue means something.** Solid blue is for the main action and the outline of a chosen item; the focus ring is deep blue behind a white gap. Deep blue with the pattern is for "under". Light blue tints are for "covered" and "chosen". Blue is never decoration, and never full strength on something inactive.
- **Use the same pattern for the same kind of thing on every screen** (D68). If something works differently on two screens, one of them is wrong.
- **Nothing relies on colour alone.** Every coverage mark has colour, a pattern or outline, and words (visible count, hover text and screen-reader text).

### Tokens (all in kvellStyles.css)

This table names only tokens that exist; the full catalogue with every use is `skills/design/styling-conventions/SKILL.md`, and `scripts/styles.test.js` fails a token used but not defined. To add one, add it to `:host` in kvellStyles.css with a comment naming the decision it serves, then to both skills.

#### Spacing (4px base)
| Token | Size |
|---|---|
| `--kv-space-1` | 4px |
| `--kv-space-2` | 8px |
| `--kv-space-3` | 12px |
| `--kv-space-4` | 16px |
| `--kv-space-5` | 24px |

Use them like this:
- Inside a row: 4 to 8px.
- Row padding: 12px top and bottom, 16px at the sides.
- Card padding: 16px.
- Between cards in a column: 16px; between a list and its side panel: 24px.
- Between the page header and the content: 24px.
- Above a new section heading: 24px, more than below it.

#### Row heights
- Rows are 40px by default and 32px in compact mode.
- Header rows match the rows they head.
- Never mix row heights in one list.

#### Type
Use one sans family, the system stack already in `--kv-font`, which is Segoe UI on the centers' Windows machines. The scale steps up by about 1.2:

| Token | Size | Used for |
|---|---|---|
| `--kv-text-xs` | 0.75rem | counts on the grid, tags, labels |
| `--kv-text-sm` | 0.85rem | secondary lines, tables, small buttons |
| `--kv-text-md` | 1rem | body, card titles at weight 600 |
| `--kv-text-lg` | 1.2rem | panel titles and the page title at weight 600 |

- Line height is `--kv-leading-tight` (1.25) for headings and `--kv-leading` (1.45) for long text.
- Weights on screen are 400 and 600 only; 700 is for paper (the printed plan).
- Use tabular numerals where times and counts line up (`font-variant-numeric: tabular-nums` in that component; the shared file doesn't set it).
- Never go below 0.75rem.
- No all-caps labels, and no letter-spacing tricks.

#### Radii
- `--kv-radius` (12px) for cards and panels (D46).
- `--kv-radius-small` (8px) for buttons, inputs and chips.
- `--kv-radius-mark` (4px) for grid stretches and small marks.
- Fully round (999px) only for count badges and the Today pill.
- Nested shapes use a smaller radius than the shape around them.

#### Elevation
| Level | Look | Used for |
|---|---|---|
| 0, sunken | `--kv-well`, no shadow | the grid's background, the panel area, a segmented control's track |
| 1, surface | white with a 1px `--kv-line` border, no shadow (D46) | cards, columns |
| 2, lifted | `--kv-shadow-lift`: two soft layers with a real downward offset | hover on things that can be pressed, the chosen tab, the chosen stretch while it is open |
| 3, overlay | `--kv-shadow-overlay` | popovers, the narrow-screen panel drawer, a dragged item |

- No zero-offset glows.
- No hard shadows.
- Never raise something just to group it. Use spacing or a border instead.
- Hover uses either a tint or a lift, never both.

#### Colour roles
Every colour comes from the grey, the white or the blue.

| Role | Token | Value |
|---|---|---|
| canvas | `--kv-grey` | #f6f5f2 |
| sunken well | `--kv-well` | line 25% into grey (about #efeeea) |
| surface | `--kv-white` | #ffffff |
| line | `--kv-line` | #dcd9d2 |
| faint line | `--kv-line-faint` | #ecebe6 |
| text | `--kv-ink` | #2b2a27 |
| secondary text | `--kv-muted` | #6b6862 (AA on white, grey and well) |
| action, chosen outline | `--kv-blue` | #2f5d8a |
| problem ink and outline, focus ring | `--kv-blue-deep` | blue 70% into ink (about #2e4e6c) |

Blue tints, mixed from the one blue (never a fourth colour):
- `--kv-blue-tint` (blue at 10%, see-through): the cover mark, the no-lead fill, the alert hatch; never a chosen fill
- `--kv-blue-wash` (blue at 30%): the stripes of the under mark outside the grid
- `--kv-blue-50` (about #eef2f6): the one chosen fill, everywhere (rows, nav, sections, chips, the chosen grid stretch), and the problem tag
- `--kv-blue-200` (about #c1cedc): the stripes of a stretch under, on the grid

The one restrained accent for problems is deep blue plus the diagonal pattern plus an icon. D59 and D62 rule out a fourth colour.

#### Motion
| Token | Duration | Used for |
|---|---|---|
| `--kv-motion` | 160ms | hover, press, colour and routine state changes |
| `--kv-motion-panel` | 220ms | a panel, drawer or in-place expansion opening |
| `--kv-motion-sway` | 4s | the nap's moon on the board, swaying (still for reduced motion) |

- Ease out (decelerate). Never bounce.
- Exits are faster than entrances.
- Animate only transform and opacity.
- Things the admin does dozens of times an hour, like hovering stretches or moving through rows, change colour only and never move.
- Under reduced motion, drop movement but keep colour and opacity changes.

### Kvell's logo (D173)

Kvell's own logo, never a center's brand: the blue "k" mark beside "kvell", drawn as paths (no font), in
`--kv-blue` and `--kv-ink`, on a clear background.

- **Where it lives:** `core/brand/kvell-logo.svg` (the mark and the word), `core/brand/kvell-mark.svg` (the
  mark alone, square, for small places) and `core/brand/kvell.ico` (made from the mark). The screens draw it
  with `c-kvell-logo` (add `mark` for the mark alone), named "Kvell" for screen readers; its test fails if
  its paths and the files differ.
- **Where it shows:** small at the top of the list of screens (on a phone, atop the Menu sheet: the top bar keeps its
  room for the title); small at the top of the printed plan; the browser's tab on every part (the preview's build copies the
  mark beside it; the Windows program and Cloudflare serve `/kvell-mark.svg` and `/favicon.ico`); the
  Salesforce app's logo (`salesforce/force-app/main/default/contentassets/kvellLogo`). Nowhere else, and
  never larger than a heading.
- **To change the drawing:**
  1. Change both SVG files, then copy their `d` paths into `core/screens/lwc/kvellLogo/kvellLogo.html`.
  2. Run `npx sfdx-lwc-jest -- --maxWorkers=2 kvellLogo` until it passes.
  3. Make the icon sizes again, from the repository root: `node skills/design/visual-design/icons.mjs`. It
     draws the mark with the Chrome already on the computer (nothing to install) and writes
     `core/brand/kvell.ico` (16 to 256 pixels) and the Salesforce app's logo (256 pixels).
  4. For Salesforce, raise the version in `kvellLogo.asset-meta.xml` and `logoVersion` in
     `Kvell.app-meta.xml` by one, so an org takes the new picture.
  5. Look at it (Steps, step 7), at a computer's width and a phone's, and in the print preview.
- **Not done yet:** `Kvell.exe`'s own icon (the program file and its black window) is still Node's: setting
  it needs a tool that edits a Windows program's resources, which isn't on the builders' computers.

### Components

- **Button (D45):**
  - Main: solid blue with white text. Secondary: white with a blue outline.
  - Each panel or card has at most one main button.
  - Labels are a verb plus an object ("Assign cover", "Record absence").
  - Disabled: white with a grey border and muted text, no lift.
- **Link-style action:** going to another screen ("Open its week", "‹ All teachers") is a text link in blue with an arrow, never a button. Buttons do things; links go places.
- **Card (D46):**
  - White, headed by `kv-list-head` (the title on the left, the count or action on the right).
  - Never put a card inside a card.
  - A card that is a working surface does not lift (`.kv-surface`); a card that opens something (the whole card a button or link) lifts on hover and keyboard focus, shadow only under reduced motion (D189, SHOW-280).
- **Rows:**
  - One row component (`.kv-row`): name in bold, one secondary line in muted text, and at most one tag.
  - Secondary lines hold at most two facts. Long lists get a search and a group heading.
- **Tags and badges:**
  - A neutral tag is an outline pill with muted text.
  - A problem tag uses `--kv-blue-50` fill, `--kv-blue-deep` text and the problem icon.
  - Counts are a small filled pill.
  - Tags never open anything.
- **Tabs vs filter chips.** These are different jobs, so they get different looks.
  - Tabs switch the whole view: a segmented control on the sunken track, with the chosen tab in raised white.
  - Filter chips narrow a list: outline chips. A chosen chip is blue-50 with a blue outline and a tick.
  - Neither ever opens a panel.
- **Forms:**
  - The label sits above the control. Hints go below in muted text. Errors go below in deep blue with the icon.
  - On a failed save, a summary of the problems appears at the top.
  - Checkboxes and radios use `accent-color: var(--kv-blue)`.
- **Grid (D56, D61, D67, D69, D70):**
  - Time runs down the left, with a sticky gutter and header.
  - Hour lines are stronger and half-hour lines fainter.
  - One column per room. Each stretch shows "n of m" in tabular numerals on a white backing.
  - There is a current-time line on today.
  - No teacher names on the day's board, and no legend.

### Where details open: the one rule

**Choosing a thing opens its details in the right-hand panel. A quick question about one line is asked on that line. Going somewhere else is a link.**

- **The right-hand panel:**
  - One width (380px, `--kv-panel-width`), sticky, with its own scroll.
  - Its title names the chosen thing, and Close sits top right.
  - It holds the chosen item and the screen's own tools (D218), never the screen's name over a search box.
  - The list or grid beside it stays put, with the chosen item shaded and outlined.
  - Escape closes the panel and returns focus to the item.
- **On the line:** Remove/Keep, a yes/no, or a short expansion (D79) appears inside the row or stretch that was pressed. Never put it above the grid or somewhere else on the page.
- **On the day board (D184, D191, SHOW-32):** choosing a stretch that is under, or has a cover in it, opens the room's pop-up over the board, never inside it; the board keeps its columns and its scale.
- **Modal:** only for a blocking decision that can't be undone. Sending messages asks first on the line ("Send 5 messages?") rather than in a modal. Never for browsing.
- **Narrow windows:** below 1180px the panel becomes an overlay drawer from the right (overlay elevation). It never drops below a long list.
- **Setup's sections are tabs in its top bar** (`kv-tabs`, D226). Choosing a thing to change in a section, such as a message's wording, opens it in the side panel.

### States (every interactive thing)

- **Default.**
- **Hover:** a tint, or a lift for cards and buttons.
- **Focus-visible:** `--kv-focus-ring`, a deep blue halo standing off the item behind a 2px white gap (SHOW-93). In rows a card would clip, `--kv-focus-ring-inside`.
- **Active / pressed.**
- **Chosen:** blue-50 fill plus a full 2px blue outline (D73), and lifted if it is a grid stretch.
- **Disabled:** muted, with the reason in a hint.
- **Loading:** grey shapes laid out like the coming content (grid columns, rows), never a spinner in the middle. The text names the real operation and ends in "…".
- **Empty:** says what will appear and offers the one next step. Distinguish:
  - nothing yet ("No rooms yet. Add a room or import from Excel.")
  - nothing matches the filters ("Clear filters")
  - all clear ("Every room is covered today.")
- **Error:** says what failed and what to do, next to where the admin acted. The rest of the screen keeps working.
- **Saving / saved:** editors save themselves when left, with no Save button (D108, SHOW-134); where there is a button, saving disables only that one. Saved is a brief status line that is announced to screen readers.
- **Stress tests:**
  - 40-character room and teacher names
  - 30 rooms and 95 teachers (the preview's `?center=thirty-rooms`, a test fixture; the demo center has 10 rooms)
  - text 30% longer (a center's renamed words, D48)
  - 200% zoom

### Writing

- Use Kvell's words (D48): room, age group, ratio, nap, teacher, cover, under. Use the same word for the same thing on every screen. No synonyms.
- Buttons are a verb plus an object. Never OK, Submit or Yes. A destructive button names the thing and what happens to it.
- Errors say what happened and how to fix it. No "oops", "sorry", "invalid", or error codes first.
- Plain, short sentences. Use numerals for counts.
- No em-dash chains, no "Not X. Y." constructions, no marketing claims.
- No absence reasons on the grid or in Assign cover (D25).
- Kvell never suggests who should cover (D23).

### Anti-patterns (reject on sight)

- **Settled-rule violations:**
  - an accent bar on one edge of anything (D73)
  - a legend (D55)
  - a fourth colour, or red or amber for problems (D59)
  - teacher names on the day's board (D67, D184)
  - colour as the only sign
- **AI-looking tells:**
  - small all-caps "eyebrow" labels above headings
  - 01/02/03 section numbers
  - a row of big-number tiles
  - gradient text or gradient washes
  - glows or halos
  - glassmorphism
  - identical cards with matching shadows as the page structure
  - an icon tile above every heading
  - emoji or text symbols used as icons (use one drawn icon set)
  - pulsing dots
  - fade-up animation on every section
  - hover effects on things that can't be pressed
  - a cream-and-serif "warm" look
- **Craft faults:**
  - one spacing value everywhere
  - page title, card title and body nearly the same size
  - nested cards
  - a hairline border plus a big soft shadow on the same box
  - dashed borders used for emphasis (dashes read as "draft")
  - browser-default checkboxes, scrollbars or text selection
  - popovers clipped by a scrolling container
  - buttons that navigate, or links that act
  - the same kind of item opening in different places
  - a panel that drops below a long list
  - text touching an edge
  - click areas under 24px
  - more than one main button per card

### Review checklist (answer each with evidence: a screenshot or a test)

1. Is every settled rule above respected? Name each decision checked.
2. Does the squint test hold, with exactly one loudest element, and is it the right one?
3. Spacing: is there visible rhythm (tight inside groups, generous between them), with every value from the scale?
4. Type: are there three distinct levels (page, card or panel, body), with tabular numerals for times and counts?
5. Depth: are there only the three planes, with shadows only on lifted or overlay items?
6. Colour: is blue only on actions, focus, chosen items and coverage, with contrast at AA (4.5:1 for text, 3:1 for marks and rings)?
7. Do details open per the one rule, at every width tested?
8. Are all states present, including empty, loading and error?
9. Keyboard: is every control reachable, the focus ring visible, Escape closing panels and focus returning to the item?
10. Reduced motion respected? Nothing moves on actions the admin repeats all day?
11. Do the words match D48, with verb-plus-object buttons and fixable errors?
12. Is nothing on the anti-pattern list present?
13. Double loop: what did this review find that a rule or test should catch next time, and was it added?

Report what was checked, what failed and what was not checked. A check that didn't run is reported as not checked, never as a pass.

### Sources (read, adapted in Kvell's own words; nothing copied or installed)

- **Impeccable**, Paul Bakaus. https://github.com/pbakaus/impeccable and https://impeccable.style/slop. Apache License 2.0. Used for:
  - the Operate mode (familiarity, a signature move)
  - the 4px spacing rhythm and the type ratio
  - shadows with real offsets
  - the seven states
  - empty states that teach
  - the anti-pattern catalogue, including the edge-stripe ban
  - avoiding modals
- **Anthropic frontend-design skill.** https://github.com/anthropics/skills (skills/frontend-design). Licence per the repo's LICENSE.txt (terms not checked). Used for choosing on purpose, one memorable move, and its list of AI tells.
- **Vercel Web Interface Guidelines.** https://github.com/vercel-labs/web-interface-guidelines. MIT according to search results; not confirmed on the page. Used for focus, tabular numerals, transform-and-opacity motion, and specific labels.
- **interface-design**, Dammyjay93. https://github.com/Dammyjay93/interface-design. Licence not stated. Used for one depth approach, hierarchy by weight and colour, and states on every data view.
- **baseline-ui**, ibelick. https://github.com/ibelick/ui-skills. The repo is MIT. Used for placeholders shaped like the content, one accent per view, and empty states with one action.
- **ui-ux-pro-max.** https://github.com/nextlevelbuilder/ui-ux-pro-max-skill. MIT. Used for badges that never rely on colour and testing at several widths.
- **emil-design-eng**, Emil Kowalski. https://github.com/emilkowalski/skills. Licence not visible. Used for matching animation to how often an action happens, ease-out, and popovers growing from their trigger.
- **Atlassian Design System**, elevation and modal. https://atlassian.design/foundations/elevation. Licence not shown. Used for the sunken, default, raised and overlay planes.
- **Cloudscape split view**, https://cloudscape.design (© AWS); **PatternFly primary-detail and drawer**, https://www.patternfly.org (copyright only); **Carbon data table**, https://carbondesignsystem.com (copyright only). Used for the side-panel rule, push rather than overlay, and row heights.
- **GOV.UK Design System**, error summary and error message. https://design-system.service.gov.uk. Open Government Licence v3.0. Used for error wording and the error summary.
- **FullCalendar**, https://fullcalendar.io/docs (resource views marked Premium), and **Schedule-X**, https://github.com/schedule-x/schedule-x (MIT). Used for the now line, business-hours shading, and stronger hour lines.

## Verify

Drive the key task by touch and keyboard. Inspect empty, loading, error and success states at both widths.

## Recover

If the design obscures the next action, isolate the failing state and compare with the last accepted design.

## Hand back

Show the compared views, observed friction and design choices still open.
