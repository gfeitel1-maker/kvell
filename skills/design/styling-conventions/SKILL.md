---
name: styling-conventions
description: The concrete catalogue of Kvell's styling, as the code has it today. Every token with its value, every shared kv-* class with its states and markup, the layout patterns and which classes build them, naming rules, what a component's own CSS may contain, and a checklist to run before adding any style. Use when writing or changing any Kvell template (.html) or stylesheet (.css), when a class name or value from a component's JS needs choosing, and when reviewing a change for consistency. It goes with skills/design/visual-design (the principles and the review). This skill says which class or token to use for each job.
---

# Kvell styling conventions

First read [the rules for every skill](../../README.md#rules-for-every-section) and [this section's](../README.md#rules).

The rules come in this order of authority:
1. The project owner's decisions in `wiki/decisions.md`. For looks these are D15, D18, D20, D45-D47, D55-D56, D59, D61-D63, D67-D73, D79-D81, D89-D90 and D96.
2. `core/screens/lwc/kvellStyles/kvellStyles.css`, the one shared style file.
3. `scripts/styles.test.js`, which enforces part of the rules, and `scripts/lockedLook.test.js`, which holds the look still ("The locked look", below).
4. `skills/design/visual-design/SKILL.md`, the principles (why things look the way they do).
5. This file, the catalogue (which class to use and how).

If this file disagrees with kvellStyles.css, the CSS is the truth. Fix this file in the same change. If the CSS disagrees with a decision, the decision wins: fix the CSS and this file.

## How the styles are wired

- Kvell is Lightning Web Components. Each component's CSS is scoped to that component (shadow DOM), so a class defined in one component's CSS does nothing in another.
- Every component CSS file starts with `@import 'c/kvellStyles';`. That brings in the tokens (set on `:host`) and every `kv-*` class. styles.test.js fails a file that leaves it out.
- Tokens are CSS custom properties on `:host`. They are written as `var(--kv-…)`. `:host` also sets `font-family: var(--kv-font)` and `color: var(--kv-ink)`.
- Classes are often built in JS, not only in templates (`className: \`kv-row kv-focus${chosen ? ' kv-selected' : ''}\``). When you change a shared class name, search the `.js` files too. The coverage marks (`kv-mark-*`) and the stretch size classes are built in JS in several places (kvellGrid, kvellRoundUp, kvellDailyView, kvellRoomWeek, kvellTeacherWeek, kvellWhere, kvellCalendar): search all `.js`.
- Colours never appear outside kvellStyles.css: no hex, `rgb()`, `hsl()` or colour name in any other CSS, JS or HTML file (the test enforces this).

## The locked look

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

## Tokens

All tokens are defined on `:host` at the top of kvellStyles.css. There are no others (styles.test.js fails a token used but not defined, or defined but never used). visual-design's tables name only these tokens; nothing else is defined (no 32px or 48px space, no extra-large type, no separate header band, button-hover or fast-motion token), so don't invent one. To add one, follow the checklist at the end.

### Colour
| Token | Value | Use it for |
|---|---|---|
| `--kv-grey` | #f6f5f2 | The canvas behind everything (`.app`). Hover tint on rows, nav items and table rows. Closed hours (`kv-mark-closed`). The grey well beside a widened grid column. |
| `--kv-white` | #ffffff | Cards, inputs, the drawer, secondary buttons, covered stretches, and the white backing behind words on a mark. |
| `--kv-blue` | #2f5d8a | Main buttons, the secondary button's outline and words, links, the chosen item's outline, the Today pill's outline and words, the now line, problem words. |
| `--kv-ink` | #2b2a27 | Body text. |
| `--kv-muted` | #6b6862 | Secondary text, labels, placeholders, disabled button text, tab words when not chosen. AA on white, on grey and on the well. |
| `--kv-line` | #dcd9d2 | Card borders, input borders, table head rule, hour lines, list-head rules. |
| `--kv-line-faint` | #ecebe6 | Lines between rows, half-hour lines, column separators, time away (`kv-mark-away`). |
| `--kv-blue-tint` | rgba(47,93,138,0.1) | `kv-mark-cover`, the `kv-mark-nolead` fill, the alert hatch; never a chosen fill (that is `--kv-blue-50`, SHOW-187). |
| `--kv-blue-wash` | rgba(47,93,138,0.3) | The stripes of `kv-mark-under` outside the grid (home marks, calendar). |
| `--kv-blue-50` | blue 8% into white (about #eef2f6) | The one chosen fill (SHOW-187): `kv-selected` (rows, nav, sections, blocks, table rows, a chosen location, a day), the chosen grid stretch, a chosen chip, the problem tag fill. |
| `--kv-blue-200` | blue 30% into white (about #c1cedc) | The stripes of a stretch under, on the grid. |
| `--kv-blue-deep` | blue 70% into ink (about #2e4e6c) | The outline and words of a stretch under on the grid; the board's staffing dots (D184): `kv-dots` holding one `kv-dot` (8px ring) for each person a stretch needs, `kv-dot_there` when someone is there, the same on the board, the room pop-up and Usual rooms; a screen only places them. |
| `--kv-well` | line 25% into grey (about #efeeea) | The sunken well: the tabs' track, a closed day on the calendar, the Calendar's drop zone. |

The blue-50/100/200, deep and well values are mixed with `color-mix()` from the three colours, so they are never a fourth colour (D20, D59, D62). The hex values given here are approximate.

### Shape and depth
| Token | Value | Use it for |
|---|---|---|
| `--kv-radius` | 12px | Cards, the tabs' track, the scroll cue's corner (D46). |
| `--kv-radius-small` | 8px | Buttons, inputs, tabs, nav items, inner boxes, combobox options, calendar day tiles. |
| `--kv-radius-mark` | 4px | Small marks: the grid's stretches, a day in the Calendar's months, a link's focus rounding. |
| `--kv-radius-pill` | 999px | Pills: `kv-today`, `kv-tag`, `kv-count`, the now-time pill, a round dot. Never a raw 999px in a screen (SHOW-781). |
| `--kv-shadow-lift` | two layers, ink 10% and 16% | The one lifted plane: hover lift on a card that opens something and on `kv-button`, the chosen tab, and on the grid an under stretch on hover, the chosen stretch, a tiny stretch's label shown. |
| `--kv-shadow-overlay` | two layers, ink 8% and 28% | The drawer (`kv-panel-open` below 1180px) and `kv-popover`. Use it for anything floating. |

`--kv-ring-chosen` (inset 0 0 0 2px blue) is the chosen outline, drawn inside the edge (D73): `kv-selected` has it, and a rule that sets it beside a lift or the keyboard halo writes `var(--kv-ring-chosen)`, never the shadow again (SHOW-781). `--kv-faded` (0.5) is what is being dragged, left in its place while its copy travels (`kv-dragging`, below); the Usual rooms' card keeps its own 0.4. Use `--kv-shadow-lift` for anything that lifts and `--kv-shadow-overlay` for anything that floats over the page. There are no other shadows (styles.test.js fails any other value) except the two edges that show a scroller has more (`--kv-shadow-more-below` and `--kv-shadow-more-above`, ink at 45% fading over 10px), which only the shared file draws, on the side panel and `kv-scrolls`, shown while there is more to scroll to in that direction.

### Spacing, type and motion (D68)
| Token | Value | Typical use |
|---|---|---|
| `--kv-space-1` | 4px | Gaps inside a row or between small buttons; inner padding of the tabs' track; small button padding (vertical). |
| `--kv-space-2` | 8px | Gaps in an action row; small button padding (horizontal); table cell padding (vertical); field input padding (vertical). |
| `--kv-space-3` | 12px | Row padding (vertical); gaps inside a panel or form; table cell padding (horizontal); list-head padding (vertical). |
| `--kv-space-4` | 16px | A screen root's padding; card body padding; row padding (horizontal); gaps between cards in a column. |
| `--kv-space-5` | 24px | The gap between a list and its side panel; padding of a whole-screen message; the heading's scroll margin. |
| `--kv-text-xs` | 0.75rem | Labels (`kv-label`), tags, pills, grid counts, table heads, field errors. The floor: never smaller. |
| `--kv-text-sm` | 0.85rem | Secondary lines, fields, tables, small buttons, hints in panels. |
| `--kv-text-md` | 1rem | Body; `kv-title` (weight 600); whole-screen messages. |
| `--kv-text-lg` | 1.2rem | `kv-panel-title` (weight 600, `--kv-leading-tight`); the page title (`kvellApp .title`). `--kv-text-display` (1.5 times this) is the big number of a count (`kv-figure`), the only display size. |
| `--kv-leading-tight` | 1.25 | Titles (`kv-panel-title`), a month's notes on the Calendar. |
| `--kv-leading` | 1.45 | Long message text (To send's texts and notes). |
| `--kv-font` | -apple-system, 'Segoe UI', system-ui, sans-serif | Set once on `:host`. Controls use `font: inherit`. |
| `--kv-motion` | 160ms cubic-bezier(0.2,0.8,0.2,1) | Every routine transition: hover, colour, lift, `kv-enter`. |
| `--kv-motion-panel` | 220ms, same curve | A panel, drawer or in-place expansion opening (`kv-drawer`, `.expand`'s `grow`). |
| `--kv-motion-sway`, `--kv-motion-dissolve` | 4s, ease-in-out; 600ms ease | The nap's moon on the board swaying back and forth (D182, D184; `animation: none` for reduced motion); the first setup's box fading away to setup beneath it (D190, SETUP-171). |
| `--kv-focus-ring`, `--kv-focus-ring-inside` | 2px white gap, then deep blue to 5px | The keyboard focus ring (`kv-focus`); `-inside` for rows a card would clip (SHOW-93). |
| `--kv-scrim` | the ink at a third | What an open drawer covers below 1180px (SHOW-94). |
| `--kv-icon-warning`, `--kv-icon-tick`, `--kv-icon-back`, `--kv-icon-forward` | drawn shapes (SVG masks) | The warning and tick icons; the top bar's arrows (D193, D218); the Today button is a word, not an icon (D222). The list of screens has its own line icons, drawn inline in `kvellNav` (D206). Painted in the words' colour, never a text symbol; drawn alone by the shared `kv-icon` class with one `kv-icon_<name>` (`<span class="kv-icon kv-icon_back" aria-hidden="true">`), 1em. |
| `--kv-icon-stroke` | 1.5 | The stroke of a line icon drawn in CSS (D277), the one stroke styles.test.js allows there; the menu's and location mark's 1.7 and First setup's 1.9 stay until Greg decides. `--kv-icon-shape` is set by `kv-link_back` and `kv-link_forward` themselves, not set elsewhere. |

Font weights in use, as tokens (SHOW-781): `--kv-weight-strong` (600) for every emphasis (titles, buttons, labels in fields, chosen nav, problem words); `--kv-weight-regular` (400) to quiet something inside a bold context. Never a raw number in a screen, and avoid 500 and 700 on screen: 700 appears on paper (`kvellPrintPlan`) and, still, on the room pop-up's two "gap" labels.

Line heights: body is the browser default. Titles, quiet lines under a link and a stretch's words use `--kv-leading-tight` and long message text `--kv-leading`; nothing else (SHOW-187: a raw line height fails the test; 0 or 1 is allowed for a mark with no line of its own).

### Widths and breakpoints (breakpoints written raw; CSS can't use tokens in media queries)
- The side panel and drawer are **380px** wide: `--kv-panel-width` (D72). Use it wherever that width is written (`kv-split`, the drawer, the frame keeping a note clear of the drawer).
- Every width and height a screen sets is a token (D186, SHOW-187), a share of the window or column (`%`, `vh`, `vw`, `fr`) or `1em` (an icon following its words); a 1px line and a 2px ring or gap stay raw. A new job with no size here gets a token added (checklist below), never a raw number. The sizes, by job:

| Token | Value | Use it for |
|---|---|---|
| `--kv-side-width` | 280px | Every screen's right column (`kv-side`, Setup's, This week's actions column, Coverage's) between 900px and 1180px; the frame's search in the title row. |
| `--kv-nav-width`, `--kv-nav-folded` | 220px, 56px | The frame's screens list beside the screen, until its width is changed; folded to icons only (D206). |
| `--kv-measure` | 36rem | A readable line of words (Setup's intro, Import's summary), a one-column form (the public time-off form, Setup's add row). |
| `--kv-field-wide` | 20rem | A choice of long names (the location list, a time zone), a filter, the growing part of a row, the date picker. |
| `--kv-field` | 14rem | A date, a short choice, a location button. |
| `--kv-column` | 12.5rem | The narrowest a column of fields, cards or months may get (`minmax(var(--kv-column), 1fr)`); a list's names, so its facts line up. |
| `--kv-field-short` | 9rem | A time, a number, a column of times (History). |
| `--kv-list-height` | 240px | A list or a quoted text that scrolls inside a form (rooms to tick, teachers to choose, a request's message). |
| `--kv-popover-height` | 360px | The most a floating list shows before it scrolls, written `min(var(--kv-popover-height), 60vh)`. |
| `--kv-message-height` | 12rem | The message box (`kv-textarea_message`, SHOW-184); a plain `kv-textarea` is half of it. |
| `--kv-day-height` | 72px | A day in Coverage's month; a day in its week is two of them. |
| `--kv-day-cell` | 2rem | A day's number in a month of days (the Calendar's year, the date picker) and the picker's month arrows. |
| `--kv-control`, `--kv-day-mark` | 28px, 2.5rem | One small control's height: a chip, a row's mark on This week, a day in the year, the date field's calendar button. Every day mark's one width (SHOW-764): "Wed" whole in a wide font, so "Fri" is as wide; a board card's small marks share the card's width instead. |
| `--kv-target`, `--kv-target-touch` | 24px, 44px | The smallest thing to press (WCAG 2.2, 2.5.8: `kv-link`, `kv-button_text`, a grid stretch's area); on a phone, everything pressable (SHOW-71). |
| `--kv-gutter` | 64px | The time down the left of a time grid (`kvellGrid`'s `GUTTER_PX` is the same 64). |
- **1180px** is the main break. At 1180px and wider the panel sits beside the list. Write the narrow side as `@media (max-width: 1179.98px)`, the same as the shared `kv-panel`.
- **900px**: the home drops to one column; wider, there is no title row and every screen opens under the frame's top bar (D218, SHOW-740), This week's dates and arrows in it too; at 900px and below the title row comes back over the screen with one row under it for the way back, the dates and the main actions (SHOW-744), `kv-split` is one column, what needs the admin there (`kv-side-needs`, D155) right after them, and the Calendar's year list (`kv-side-summary`) is left out. **720px** (`max-width: 720px`, or `min-width: 721px` for the side above): the frame stacks the screens list over the screen (WCAG 1.4.10 reflow). **599.98px** (`max-width: 599.98px`): the phone (D94, SHOW-68), where the screens list folds into a top bar.
- Use `@media print` to hide the frame (`kvellApp`, `kvellHome`). `kvellPrintPlan` uses pt and `@page` because it is paper.

### Stacking order (z-index), so new layers fit
grid lines 0; grid column 1; a stretch button 1; an under stretch on hover 2; the now line 2; the chosen stretch 3; a tiny stretch's label 3; the gutter 3; the grid head 4; the in-place expansion 4; the skip button 5; the scroll cue 5; a combobox list 2 (inside its field); the drawer 100. Above the page's own 0 to 7, a layer is a token (SHOW-781): `--kv-layer-popover` 2 (a list under its field), `--kv-layer-bar` 50 (the preview and trial pages' bar), `--kv-layer-drawer` 100, `--kv-layer-scrim` 100 (behind a dialog), `--kv-layer-dialog` 101, `--kv-layer-drag` 102 (a card being dragged), `--kv-layer-calendar` 200 (the date picker's month).

## Shared classes (kvellStyles.css)

Each class has a job. Use the class that matches the job. Don't restyle it locally to get a different look; if a job has no class, see the checklist.

### Surfaces
**`kv-card`**: a white card with a thin line border and 12px corners. It lifts only when the whole card opens something (D46, D189, SHOW-280). **`kv-surface`**: add it to every card that is a working surface (a list, a form, a panel, a message). It stays flat: a lift would promise a click that does nothing.
**A card that opens something** (a setup step, a place to go): make the card itself the `<button>` or `<a href>` (or give it `role="button"`/`"link"`), with `kv-card kv-focus` and never `kv-surface`. Pointed at or tabbed to, it rises 1px onto `--kv-shadow-lift` by `--kv-motion`, keeping the keyboard ring; with reduced motion it doesn't move, the shadow alone shows. The shared rule, kept light (`:where`) so a screen's own class can still style it, makes it a block and resets the button's font, colour and alignment, with the pointer. No screen's own CSS lifts or moves a card. styles.test.js fails a plain card without `kv-surface`, and a card that opens something with it.
```html
<section class="kv-card kv-surface list" aria-label="Rooms">…</section>
<button class="kv-card kv-focus step" onclick={open}>…</button>
```
Never put a card inside a card. For an inner grouping inside a card, use a bordered box (see "Inner boxes").

**`kv-enter`**: on a screen's root element. The screen settles in (fades and rises 4px over `--kv-motion`). Every screen root has it. There is none under reduced motion.

### Buttons (D45)
| Class | Look | When |
|---|---|---|
| `kv-button` | solid blue, white words, 600, padding 8px 12px (`--kv-space-2` `--kv-space-3`, on the spacing scale, SHOW-187), 8px corners, lifts on hover | the one main action of a card or panel (Save, Accept, Send, Make inactive, the yes of an ask-first) |
| `kv-button kv-button_secondary` | white, blue outline and words | every other action (Add, Cancel, Change, Choose a file, Close) |
| `+ kv-button_small` | padding 4px 8px, `--kv-text-sm` | actions inside a row, a table cell, a panel head (Close), and toggles |
| `kv-button kv-button_text` | blue words, no outline, no fill, underline on hover, at least 24px tall | a quiet action in a row: Remove, Don't send, "Add to Monday" |
| `kv-button … kv-selected` | the chosen shade plus a 1px inset blue ring that completes the outline (D73) | a toggle that is on: History's Today. Pair it with `aria-pressed` or `aria-checked`. |
| `kv-chip` | a small white chip (8px corners, sm 600 words, 1px line); chosen: blue-50, a full blue outline and the drawn tick, by `aria-checked` or `aria-pressed` (D73) | a filter's choice that narrows a list (History, choosing a message's teachers and wording). Carries its own focus ring. |
| `[disabled]` or `[aria-disabled='true']` | white, grey border, muted words, no lift, default cursor | can't be used now. The reason goes in a hint (`kv-label`) or `title`. "You are here" is shown as chosen, not as disabled. |

Every button also gets **`kv-focus`** (the keyboard ring). Labels are a verb plus an object. One `kv-button` without `_secondary` per card or panel.
```html
<!-- Editors save as the admin works (D108, SHOW-134): no Save button. The row shows only while
     changes are held unsaved; Try again only after a refusal. -->
<div lwc:if={isHeld} class="kv-actions">
    <button lwc:if={isRefused} type="button" class="kv-button kv-focus" data-action="try-again" onclick={tryAgain}>Try again</button>
    <button type="button" class="kv-button kv-button_secondary kv-focus" data-action="cancel" onclick={cancel}>Cancel</button>
    <span class="kv-label">Not saved yet</span>
</div>
```
Toggle (class from JS):
```js
get todayClass() { return `kv-button kv-button_secondary kv-button_small kv-focus${this.todayInView ? ' kv-selected' : ''}`; }
```
```html
<button class={todayClass} data-nav="today" onclick={goToday}>Today</button>  <!-- History's day -->
```

### Links: going somewhere else
**`kv-link`**: blue 600 words, no box, at least 24px tall, underlined on hover, with its own focus ring. Use it for anything that goes to another screen, week or day. It may stay a `<button>` element for routing. Add **`kv-link_back`** for an opening ‹ or **`kv-link_forward`** for a closing ›. The arrow is drawn by CSS with empty alt text, so screen readers don't read it. Don't type ‹ or › into the words.
```html
<button class="kv-link kv-link_back kv-focus" data-nav="previous" onclick={previousWeek}>Previous week</button>
<button class="kv-link kv-link_forward kv-focus" data-nav="next" onclick={nextWeek}>Next week</button>
```
**`kv-panel-link`**: the same link under a panel's title ("Open its week"). It only places and sizes the shared link: write `<a href="#" class="kv-link kv-link_forward kv-focus kv-panel-link">Open its week</a>` (`--kv-text-sm`, as wide as its words). Never type the arrow. **`kv-fold`**: one open-and-close section of a details card (the teacher card's Week, Schedule, Contact and Role, D211, D224, TEACH-660; Rooms' lists, D219): a faint line above, its heading (`kv-fold-title`, an h3, or the h2 of a list card such as Rooms' lists, ROOMS-740) a button in the section-title look, never a blue link (`kv-fold-head kv-focus`, `aria-expanded`, `aria-controls`), whose own arrow points right while folded and down while open (D224); a heading that can't fold is the plain title with no button and no arrow, what it holds in `kv-fold-body`, closed with `hidden`. Every section of a card uses it; none gets a look of its own.

### Tabs: switching the whole view
**`kv-tabs`** (the track) holds **`kv-tab`** buttons. It is a segmented control on the sunken well with no border. The chosen tab is raised white with ink words and `--kv-shadow-lift`, chosen **by `aria-selected="true"`, never by `kv-selected`**, so it never looks like a chosen item or filter chip. Use the ARIA tabs pattern with roving tabindex and arrow keys.
```html
<div class="kv-tabs" role="tablist" aria-label="Show" onkeydown={moveChoice}>
    <template for:each={tabs} for:item="t">
        <button key={t.key} id={t.id} role="tab" class={t.className} aria-selected={t.selected}
            aria-controls={t.controls} tabindex={t.tabIndex} aria-label={t.name} data-tab={t.key} onclick={chooseTab}>
            {t.label}<span lwc:if={t.count} class="kv-count" aria-hidden="true">{t.count}</span>
        </button>
    </template>
</div>
<div id="panel-requests" role="tabpanel" aria-labelledby={requestsTabId}>…</div>
```
**`kv-count`** is the count on a tab: a small outline pill, `aria-hidden`, with the number said in the tab's name. The reference is `kvellLeave` (a tab's className from JS is `kv-tab`, never with `kv-selected`; the test checks). **A screen's views in its top bar** (Coverage's Day, Week and Month; Setup's sections, D226): the same `kv-tabs`, put in the frame's top bar after the title (`c-kvell-heading bar`, `slot="start"`), the arrow keys, Home and End moving between them and opening each. At 900px and narrower, or where the bar has no room for them beside the search (Setup's nine), they sit on the line under the bar (`view-bar`). A tab whose section holds a change not saved yet carries a `kv-tag` "Not saved yet", said in its name too (SHOW-760). **Day marks** (`day-marks` holding `day-mark` buttons, D215, SHOW-762): a choice of weekdays (the usual-rooms board's days, Setup's open days). Each is a real button with `aria-pressed` and the day's full name as its `aria-label`, its short name shown: filled deep blue with white letters when pressed (or `day-mark_filled` for a mark that only shows), white with a blue outline when not, no tick.

### Words
| Class | Look | When |
|---|---|---|
| `kv-title` | `--kv-text-md`, 600, margin 0 | card titles, list heads, group heads (h2/h3) |
| `kv-panel-title` | `--kv-text-lg`, 600, line-height 1.25, wraps anywhere | the title of a side panel |
| `kv-label` | `--kv-text-xs`, muted | quiet lines: hints, counts, kind lines, dates beside a title, "Not saved yet", table and fact labels |
| `kv-muted` | muted colour only, size unchanged | a muted line at the size it already has (facts in Assign cover, a count beside a title) |
| `kv-warning` | blue 600 with the drawn warning icon before it (`--kv-icon-warning`) | one calm line saying a consequence or warning: what choosing a teacher would do, "It didn't send" |
| `kv-error` | `--kv-text-xs`, 600, blue; takes no room while empty | a field's error under it, and items in an error summary |
| `kv-today` | white pill, thin blue outline, blue 600 xs words: a tag, never solid like a button, since it can't be pressed (SHOW-187) | "Today", wherever a day is named in a week, month or grid. Among a month's numbers (the Calendar's year, the date picker, Coverage's month) today is a bold blue number instead: `kv-today-number` (blue 600, no fill or pill; on a day button or cell, with any chosen or disabled state its own class beside it; never built by hand). The grid's now-time pill has the same look. |
| `kv-tag` | outline pill with muted xs words | one neutral fact at the end of a row (Inactive, Changed, a status) |
| `kv-tag kv-tag_problem` | blue-50 fill, deep blue border and 600 words, the drawn warning icon before | a problem fact (failed, changed since edited) |
| `kv-on-mark` | white backing, `--kv-space-1` padding, `--kv-radius-mark` corners; no backing when empty | words placed on stripes or hatching (grid counts, calendar facts) so they read at AA |

### Status and empty
**`kv-status`**: a screen's or panel's status line. Put it on a `<p role="status">` that is **always in the page**. When it is empty it takes no space (it is visually hidden) but is still announced when it fills. In a closed panel below 1180px it is the only thing left, moved first.
```html
<p class="kv-status kv-label" role="status">{status}</p>
```
**`kv-empty`**: what a list or editor says when it has nothing yet (16px padding, sm, muted). Use it for every empty list, the same on every screen.
```html
<p lwc:else class="kv-empty" role="status">{emptyText}</p>
```
**`kv-notice`**: a message that fills the screen (closed today, an unknown room, nobody working): `<p class="kv-card kv-surface kv-notice">`, `margin: 0`, `--kv-space-5` padding, `--kv-text-md`. A room's week uses it.

**`kv-alert`**: a hatched blue box with a 2px dashed blue border and blue 600 words, kept for a problem that is a room under. A failure is never hatched (SHOW-190): Salesforce's blocking failure box is `kv-card kv-surface kv-warning`; a status line saying a failure is `kv-status kv-warning`, never `kv-label`, only while it still says it; a list that couldn't load is `kv-empty kv-warning`. A guess is neither (a solid blue border, Leave's `fields_guessed`).

### Chosen, pressable and coverage marks
**`kv-selected`**: the item being worked on. A blue-50 fill (the one chosen shade, SHOW-187; never the see-through `--kv-blue-tint`) plus a 2px inset blue outline all round (D73). It works on rows, nav items, sections, blocks, table rows (drawn on the cells, since Safari won't draw it on a row), grid stretches (blue-50 fill, outline and lift) and buttons (see above). Never draw a bar on one edge. The test fails a 2px+ one-side border or a one-side inset shadow.

**`kv-target`**: anything that can be chosen in a grid, a track or a calendar. On hover it darkens slightly, never with the chosen outline (D73, SHOW-187). Pair it with `kv-focus`. Grid stretch buttons override the hover (see the grid).

**Coverage marks** (D62, D63, D80, D81). One set for every screen, so a mark means the same thing everywhere:
| Class | Means | Look |
|---|---|---|
| `kv-mark-ok` | covered | white with a 1px line ring (quiet) |
| `kv-mark-empty` | nothing there, or a teacher on shift in no room | plain white |
| `kv-mark-under` | under ratio: the loudest thing | diagonal blue stripes plus a blue ring. On the grid: blue-200 stripes, a 2px blue-deep ring and blue-deep words. |
| `kv-mark-nolead` | no lead, only while a center's lead check is on (D74 turned it off; SHOW-91: never shown while off) | blue tint with a 2px dashed blue border |
| `kv-mark-unknown` | need not known or not loaded | muted dots on white |
| `kv-mark-closed` | closed | plain grey (no hatch, D63) |
| `kv-mark-away` | time away (break, planning) | faint line grey |
| `kv-mark-cover` | a cover placed | blue tint plus a 1px blue ring |

Where a teacher is, on a teacher's time grid (a teacher's week; U13), with `kv-mark-ok` (in a room) and `kv-mark-cover` (covering):

| Class | Means | Look |
|---|---|---|
| `kv-mark-shift` | on shift, in no room | white with a 1px line ring |
| `kv-mark-break` | break or planning time | white with a 1px line ring, its words muted at 400 |
| `kv-mark-absent` | absent (never the reason, D25) | grey with a 1px muted ring, its words muted |
| `kv-mark-double` | double-booked: a problem | white, a 2px deep blue ring, deep blue words and the drawn warning icon before them (D59, D62) |

The words go on `<span class="seg-label kv-on-mark">`. A teacher's week (`kvellTeacherWeek`) uses these marks.

The hatch only ever means under. Every mark also carries words: a visible count on `kv-on-mark`, a `title` for hover, and screen-reader text (`.sr` or `aria-label`), so colour is never the only sign (D55, D61).

### Forms (D68)
| Class | On | Does |
|---|---|---|
| `kv-field` | the `<label>` (or a `<div>`) wrapping one field | a grid with a 4px gap, sm text. Label over control, then hint, then error. Its first `<span>` child, or its first `<label>` child (a `<label for>`), is bolded. |
| `kv-input`, `kv-select`, `kv-textarea` | the control | full width, line border, 8px corners, white. On focus: blue border plus a 2px blue ring (including `:focus-within` for date and time pickers). Placeholder muted. Textarea at least 96px tall, resizes vertically. |
| `kv-check` | the `<label>` around a checkbox or radio and its words | inline-flex, 8px gap, sm. The input itself gets `kv-focus`. |
| `kv-error` | a `<span>` under the control, given an `id` | the error. Point `aria-describedby` at it and set `aria-invalid` on the control. Empty, it takes no room. |
| `kv-fieldset` | a `<fieldset>` of checkboxes or radios | no frame, a grid with an 8px gap; its `<legend>` (no class) is a bold sm label inside the group; a `<p>` hint in it has no margins. Add `kv-box` after it for a framed group (Time off's "What it asks for"). |
| `kv-pair` | a `<div>` around two fields | side by side in two `--kv-pair-col` (12rem) columns, every box filling its column (a time's too, through `--kv-time-box`), `--kv-gap-fields` (12px, the one gap between fields side by side, Setup's grid of fields too) apart, tops in line; an error wraps in its column; narrower, the two share the room (SHOW-765) |
| `kv-actions` | the action row | flex, wrap, 8px gap, centred: the main button first (Try again, after a refusal), then Cancel, then "Not saved yet" |

```html
<label class="kv-field">
    <span>Name (required)</span>
    <input class="kv-input" data-field="name" aria-required="true" value={draft.name}
        aria-invalid={nameInvalid} aria-describedby="name-hint name-error" onchange={edit} />
    <span id="name-hint" class="kv-label">As staff know it</span>
    <span lwc:if={nameError} id="name-error" class="kv-error">{nameError}</span>
</label>
<label class="kv-check">
    <input type="checkbox" class="kv-focus" data-field="active" checked={draft.active} aria-describedby="active-hint" onchange={edit} />
    <span>Active</span>
</label>
```
- Render an error `<span>` only when there is an error (`lwc:if`) where you can; an empty one takes no room either way.
- A field whose hints or tags must not join the control's name is a `<div class="kv-field">` holding `<label for="…">Words</label>`, the control with that `id`, then the hints and error (Rooms, Setup, Calendar). A wrapping `<label class="kv-field">` reads everything inside it as the name.
- Don't nest `kv-field` inside `kv-field`, and don't put `kv-field` on a `<legend>` (use `kv-fieldset`).
- A required field says "(required)" in its label and has `aria-required="true"`.
- One error summary (SHOW-190): right under the form's head, `<p class="kv-error kv-error-summary">` (or Time off's `<ul class="errors kv-error-summary">` of `kv-error` items) with the shared words (`kvellFieldErrors`: "One thing to fix before saving."), announced as the form's own statements say. A side panel's one status line sits at its top, over its card.

### Tables
**`kv-table`**: flat rows on a card. The head is xs, 600 and muted, with a line under it; cells have faint lines between them; rows tint grey on hover; a chosen row (`tr.kv-selected`) is shaded with its outline drawn on the cells. Give it a `<caption class="sr">` and a last actions column headed `<span class="sr">Actions</span>`. Wrap it in a `div` with `overflow-x: auto` (Leave's `.table-wrap`) so a narrow window scrolls it.
```html
<div class="table-wrap">
<table class="kv-table">
    <caption class="sr">Absences, latest first</caption>
    <thead><tr><th scope="col">Date</th><th scope="col">Teacher</th><th scope="col"><span class="sr">Actions</span></th></tr></thead>
    <tbody>
        <template for:each={rows} for:item="row">
            <tr key={row.id} class={row.className} data-id={row.id}>
                <td class="kv-nowrap">{row.date}</td><td class="name">{row.teacher}</td>
                <td class="kv-nowrap end">
                    <button class="kv-button kv-button_secondary kv-button_small kv-focus" aria-label={row.changeLabel}>Change</button>
                    <button class="kv-button kv-button_text kv-focus" aria-label={row.removeLabel}>Remove</button>
                </td>
            </tr>
        </template>
    </tbody>
</table>
</div>
```

### List rows and tags
**`kv-row`**: one list row on a card. It is a full-width `<button>` (or a still `<div>` with **`kv-row_still`**, which has no hover or pointer). It is a flex row with 12px gap, padding 12px 16px and a faint line on top. Hover tints grey; chosen (`kv-selected`) shades with the outline. Its focus ring sits 5px inside, so the card doesn't clip it. Inside it: an optional mark, then **`kv-row-what`** (`<b>` is the name, each `<span>` a muted sm line, at most two), then at most one `kv-tag`. Rows use `aria-pressed` for chosen.
```html
<button key={row.id} class={row.className} aria-pressed={row.pressed} data-id={row.id} onclick={choose}>
    <span class="kv-row-what"><b>{row.name}</b><span>{row.facts}</span></span>
    <span lwc:if={row.tag} class="kv-tag">{row.tag}</span>
</button>
```
```js
className: `kv-row kv-focus${chosen ? ' kv-selected' : ''}`
```

### The time grid: `kv-grid` (D31, D56, D61, D67, D69, D70, D80, D81)
Put `kv-card kv-surface kv-grid` on the scrolling element (class `scroller` is a hook). The shared rules style these inner hook classes. **Use exactly these names**:
- `.head`: a sticky grid header, set by `style={gridStyle}`, z 4.
- `.gutter`: sticky left, z 3. It holds `.hour` labels (`hour kv-label`, and `hour_hidden` under the now pill) and `.now-time`.
- `.body`: the positioned area. It holds:
  - `.lines`, which holds `.line` with `line_hour` or `line_half` (half-hour lines are fainter);
  - `ul.column` with `role="list"` (the list styling is already removed);
  - `li` or `button.seg`;
  - `.now-line`.
- `.seg`: a stretch with a 2px top gap, 4px corners, xs 600 words, and the coverage mark classes. Its words go in `<span class="seg-label kv-on-mark">`. A `button.seg` is a target at least 24px tall through an invisible `::before`, so keep its content inside. Size class from kvellGrid: `seg_tiny` (label shown only on hover or focus).
- Hover: a covered stretch tints grey; an under stretch lifts. Never both.
- Chosen (`kv-selected`): blue-50 fill, blue outline, lifted, z 3.
- Sideways scrolling snaps to whole columns.

Also:
- No line under a room's name on the board (D184): its whole day is said on hover (`title`) and to a screen reader (the column's `aria-label`).
- `kv-scroll-cue` and `kv-scroll-cue_right` (on the frame around the grid, added from JS when more columns lie to the right): a soft shade at the right edge.

Each screen's own CSS styles only its own parts: `room-head` and `day-head` (with a faint left line and sm text), and `column_wide` / `room-head_wide` (the in-place widening, which uses `--kv-col` set from JS). The pop-up (`kv-scrim`, `kv-dialog` and its parts, its widths `--kv-dialog-width` and `--kv-dialog-wide`, D284) is in `dialog.md` beside this file.

### Side panel and drawer: `kv-panel` (D72, the visual-design side-panel rule)
- `kv-panel` goes on the right-hand `<aside>`. It is a one-column grid of its cards (16px apart, never wider than the column, U1). At 1180px and wider it sits beside the list: sticky at 16px, with its own scroll. Below that it is a 380px drawer fixed to the right, using `--kv-shadow-overlay` and sliding in over `--kv-motion-panel`, **only while `kv-panel-open` is on**. While closed, only its `kv-status` child shows, moved to the top of the screen.
- Cards inside the drawer lose their border and corners, with a line between two cards. The card a panel opens is `kv-card kv-surface kv-panel-card` (16px in, its parts 12px apart); a foot that stays in view while it scrolls is `kv-panel-foot` (SHOW-188).
- **`kv-panel-head`** is the head row. **`kv-panel-heading`** is a grid holding **`kv-panel-title`** (an h2 with `tabindex="-1"` and `kv-focus`, which takes focus on open), the optional **`kv-panel-kind`** (a muted sm kind line) and the optional `kv-panel-link`.
- **`kv-panel-close`** is the Close button. It shows only in the drawer, unless you add **`kv-panel-close_always`**.
- Escape closes the panel and focus returns to the row that opened it.

```html
<aside class={panelClass} aria-label={panelLabel} onkeydown={panelKey}>
    <p class="kv-status kv-label" role="status">{status}</p>
    <section lwc:if={editor} class="kv-card kv-surface panel" aria-label={editor.title}>
        <div class="kv-panel-head">
            <div class="kv-panel-heading">
                <h2 class="kv-panel-title kv-focus" tabindex="-1">{editor.title}</h2>
                <p lwc:if={editor.kind} class="kv-panel-kind">{editor.kind}</p>
            </div>
            <button class="kv-button kv-button_secondary kv-button_small kv-focus kv-panel-close kv-panel-close_always"
                aria-label={editor.closeLabel} onclick={closePanel}>Close</button>
        </div>
        …
    </section>
    <p lwc:else class="kv-card kv-surface kv-empty">Choose a room to change it, or add one.</p>
</aside>
```
```js
get panelClass() { return `side kv-panel${this.chosen ? ' kv-panel-open' : ''}`; }
```
The component CSS must not set `position` or `display` on the `kv-panel` element. The shared rule decides both.

### Accessibility helpers
- **`sr`**: words for screen readers only. Use it for hidden captions, an "Actions" table head, count words ("3 teachers") beside an `aria-hidden` number, and grid stretch descriptions. Any template using `class="sr"` must import the shared file (tested).
- **`kv-focus`**: the keyboard focus ring, `--kv-focus-ring` (a deep blue halo behind a 2px white gap, SHOW-93), on `:focus-visible` only. Put it on every button, every checkbox and radio, and any element given `tabindex`. Inputs, selects and textareas have their own focus style; `kv-link`, `kv-tab` and `kv-panel-link` carry their own ring.
- Headings with `tabindex="-1"` (focus targets) show no ring and keep 24px of scroll margin.

## Layout patterns and what composes them

**The frame** (`kvellApp`, D68). `.app` is a grid: the screens list (`c-kvell-nav`), then `main`. Wider than 720px the screens list is a rail the full height of Kvell's area (D206, SHOW-600), pinned below any host header, edge to edge on the left: 220px by default, folded to icons only (`--kv-nav-folded`) by the icon button at its top, its width changed by dragging its right edge or with the arrow keys there (180px to 360px), all remembered in the browser (SHOW-602). Wider than 900px (`.app_wide`, D151) there is no title row. Every screen opens under one top bar from the frame (D218, SHOW-740), Coverage's: `.screen-head` holding a `c-kvell-heading bar`, with the way back (`slot="back"`, "‹ Rooms"), the title, the dates between square arrows and the Today button (SHOW-741), the screen's main actions (`slot="actions"`, SHOW-742), the location and the search, and the saved line with Undo under it (D194). A screen tells the frame what goes there through `c/kvellBar`: `tellBar(this, { kind, dates, actions })` from its `renderedCallback`, and an `@api barAction(key)` the frame calls with an action's key or `previous`, `next`, `today`; `focusBar(this, key)` hands focus back to one of its actions in the bar. No screen draws a heading of its own; This week's dates, arrows and Today are in the bar too (SHOW-741). At 900px and below `main` spans both of its rows as a subgrid: the `header.toolbar` in the first, the screen (`.screen`) in the second; the rail beside them still runs the full height (SHOW-143). The app pads 16px on the grey canvas. The `header.toolbar` holds the `h1.title.kv-focus` (`tabindex="-1"`), the date (muted, not on Coverage) and the search; the saved line comes under it. Coverage's views sit in the bar's `start` slot; at 900px and below its views and date sit under the title row. History and Print day are the screens list's `tools`, at its foot (D194). Below 720px the screens list moves on top; below 600px it folds into a top bar (SHOW-68).

**A screen's root.** One element with the screen's own class plus `kv-enter`. It is a grid with `gap: var(--kv-space-4)` and `padding: var(--kv-space-4)`.

**List plus side panel plus drawer** (the house pattern: Rooms, Teachers, Time off, To send, Calendar): put **`kv-split`** on the element holding the list and the right column (a 1fr column and the 380px column, 24px apart; 280px below 1180px; one column at 900px and below). Don't write the grid locally.
- Left: one or more `kv-card kv-surface list` sections (`display: grid; overflow: hidden; overflow-wrap: anywhere`).
- Right: a `kv-side` column (D151, D218, SHOW-743) holding only the chosen item and the screen's own tools: the tools in `kv-card kv-surface kv-side-actions` (the Calendar's Add special program, Time off's address; never the main actions, which are in the top bar), then, only while nothing is picked and there is something, what needs the admin there in `kv-card kv-surface kv-side-card kv-side-needs` (Rooms, Teachers, the Calendar; never left out, D155), then the `kv-panel` aside (above), which takes its place. It lays out its own cards; don't add a `.side` rule. With no card in it the column takes no room and the list takes the width (the shared `kv-split:not(:has(> .kv-side .kv-card, …))` rule). A card held in a component of its own (the teacher's card) counts by Teachers' open `kv-panel-open`, or, beside a teacher's week, by `data-holds="card"` on the column (TEACH-664).
- Inside the panel card: `.panel { display: grid; gap: var(--kv-space-3); padding: var(--kv-space-4); }`.

**A list card.**
- **`kv-list-head`**: flex, wrap, space-between, padding 12px 16px (16px on top from 721px up, so a card's title starts where the nav's first item's words do, SHOW-168; a card whose first thing is a row of `kv-tabs` has 4px all round it for the same reason). It holds an h2 `kv-title` (name and count) on the left and the secondary "Add …" button on the right. Solid blue is kept for the panel's Save or Accept.
- Optional search or filters under it.
- Optional group heads: **`kv-group-head`**, a line above, an h3 `kv-title` and the count as a `kv-label` (number `aria-hidden`, words in `.sr` or the heading's `aria-label`), padding 12px 16px 8px.
- Then `kv-row`s, or `kv-empty` when there are none.

**Filters that narrow a list** (History's areas). Each filter is a row with its label in view (`.filter-label`, sm 600). Its choices are a `role="radiogroup"` of `kv-chip`s that use `role="radio"`, `aria-checked` and roving tabindex. The chosen one shows the drawn tick from `aria-checked`; no tick is written in the template. Filters never open a panel, and they never look like tabs.

**Forms.**
- Fields are `kv-field`s in a grid. Two side by side go in `kv-pair`. Many go in an auto-fill grid (Setup `.fields`, `minmax(var(--kv-column), 1fr)`). A field that spans the row is `.wide`. A form's parts one under another, 12px apart: `kv-form`.
- A group of checkboxes or radios is a `<fieldset class="kv-fieldset">` with a plain `<legend>`; its row of choices, wrapping, is `kv-choices`.
- The action row is `kv-actions`: the main button first, then Cancel, then the "Not saved yet" `kv-label`. An editor that saves as the admin works (SHOW-134) has no Save: its row shows only while changes are held unsaved, with Try again after a refusal; the saving status ("Saving…", "Saved.") goes in the screen's `role="status"` line.

**Asking first, on the line** (never a modal: "Remove it?", "Send 5 messages?", "Make inactive?"). The question and its two answers appear where the admin acted.
- In a row or table cell: the question as a `kv-label` span, then a small `kv-button` (the yes) and a small secondary "Keep".
- As its own block: **`kv-ask`**, a grey inner box at `--kv-text-sm`: the question in a `<p>` on a line of its own, then the yes (`kv-button kv-button_small`, named for what it does) and "Keep" (`kv-button_secondary kv-button_small`), the only no (SHOW-181); Keep and Escape put focus back on what asked. Anything else inside it (a list of what will happen, a `kv-actions` row) also takes a full line. Teachers, Setup, To send, Time off and Calendar use it.
- Escape answers no and returns focus.

**Inner boxes.** **`kv-box`**: a box inside a card or panel (padding 12px, 1px `--kv-line` border, `--kv-radius-small`, white). Add **`kv-box_quiet`** for the grey of something quoted or changed (Time off's message as it came, To send's "changed since you edited", Import's questions). Examples: Teachers `.block-form`, a message's text `<pre class="kv-message-text">` (the body font at `--kv-text-sm`, its line breaks kept; To send, Write a message, Message wording), the shared special-day editor's `.editor` (`kvellSpecialDayEditor`, shown by Setup and the Calendar, D109), the school year's `.placing` (kvellSchoolYear), Import's sheets. It is not a card (no `kv-card`); layout inside it (grid, gap) stays local.

**Floating lists.** **`kv-popover`**: something floating over the page under what opened it (the teacher type-ahead, `kvellTeacherPicker`, on Time off): white, line border, 8px corners, `--kv-shadow-overlay`. It is not a card, so a popover inside a list card is no card in a card. **`kv-popover_below`** places one right under what opened it: absolute, `top` one `--kv-space-1` below the parent's bottom edge, `left: 0`, on `--kv-layer-popover`. The parent is `position: relative`; the screen adds only the width (`right: 0` to span the field, or `min-width: 100%`) and the height (`max-height: min(var(--kv-popover-height), 60vh)`). The location lists, the teacher picker and the search use it; a screen never writes the position again (styles.test.js). **Drag and drop** (SHOW-781, D277). Cards are picked up by pointer events, never the browser's own drag. The copy that follows the pointer is a clone with **`kv-drag-ghost`** (fixed, on `--kv-layer-drag`, `--kv-shadow-overlay`, never catching the pointer), appended to a `kv-drag-layer` (`display: contents`) the screen holds with `lwc:dom="manual"`. What was picked up stays where it was, with **`kv-dragging`** (`--kv-faded`); a screen adds only its own grab cursor. Where it would land takes `kv-selected` (a refusal does not). The room pop-up, Usual rooms, the teacher's week and the teacher's card use them; a screen writes none of these rules again (styles.test.js). The Usual rooms' card keeps its own 0.4 fade (`card_lifted`) until Greg decides. **The location picker.** **`kv-location`** (with `kv-location-button`, `-name`, `-mark`, `-list` on a `kv-popover`, `-choice`; the chosen one is `kv-selected`): the location shown, quiet, and the list to another, used by the frame's title row and the top bar's card (`kvellApp`, `kvellHeading`). By default it is as wide as its place; add **`kv-location_toolbar`** to size it to its words up to a field wide (and the whole row on a phone, with 44px touch targets). A screen's own class sets only where it sits (`order`, a width cap), never its look; no screen's CSS names `.location*`. Its open, close and Escape code is still in both components.
**Time grids.** `kv-grid` (above), for the day by room (`kvellDailyView`), a room's week (`kvellRoomWeek`) and a teacher's week (`kvellTeacherWeek`). Their way back, dates, arrows and Today are in the frame's top bar (D216, D218, D223); they draw no week bar of their own.

**The room's pop-up** (D184, D187, D188). On the Coverage board, choosing a room at a time opens `c-kvell-room-popup` over the board (and a room short chosen on This week opens it over This week, D236): a `kv-card kv-surface` dialog (`kv-dialog`, see `dialog.md`) on a `kv-scrim`, centred, with its own scroll; on a phone it is the whole screen (`kv-dialog_sheet`). People are square-cornered cards (`.card`, never a pill); a gap is striped with `kv-mark-under`; who covers and "It's fine" are `kv-box` rows with a shared `kv-ask` before anything is removed.

**Statuses.**
- A line under a screen or panel: `kv-status` (always in the page, `role="status"`).
- A screen-wide note that stays: `kv-card kv-surface kv-status` (App `.leave-status`, Leave `.note`).
- "Saving" disables only the button pressed (`aria-disabled` while waiting).
- "Saved" is a status line.

**Empty states.** A list: `kv-empty`. A whole panel with nothing chosen: `<p class="kv-card kv-surface kv-empty">` (beside the list only, since the drawer hides it). A group with nothing in it: its title and a `kv-label` on one line (home `.group-head_empty`).

**Whole-screen messages** (closed today, no rooms yet, loading, unknown teacher). One `kv-card kv-surface kv-notice` paragraph, with `role="status"` when it changes. Loading text names the operation and ends in "…". The home and a teacher's week use it (the week's `.missing` only lays out its words and the way back). The frame's loading line is one too, placed by its own `.loading`.

**This week** (D207, D214, D236, D237, SHOW-630 to SHOW-646). The short start place, all pictures and numbers: first a row of four tiles for the week (Coverage, Messages and Requests each a `kv-card tile` button with a big `.num`, its words and a `kv-link kv-link_forward` name; Time off a `kv-card kv-surface tile` of small square `.who` initials marks over its link), then a `kv-card kv-surface week` card of the school week's days (one chosen, `aria-current`; a closed day is no button; `kv-today` on today; one Tab stop, the arrow keys moving between days), right under it one `kv-card kv-surface school` card of the rooms short on the chosen day: a `kv-title` (a focus target) over one wrapping `.rooms` list of `.room` buttons, each the board's `kv-mark-under` with the full deep blue outline and its `.room-name` on a white pill, as the board's gaps are, or a `kv-label` calm line when none is short; a room opens `c-kvell-room-popup` over This week (SHOW-70); then one quiet `start-foot` row: the day's plan, whose choice (All rooms, Daily summary) is a `kv-fieldset` of `kv-check` radios, its legend `sr`, over Print, Email and Text: small secondary buttons, Email and Text being `<a>` (mailto:, sms:) with the button's classes. A mark opens the person's pop-up over This week, the room pop-up's own look (D187): `kv-scrim` and `kv-dialog` with `kv-dialog-head`, `kv-panel-title`, `kv-dialog-sub` and `kv-dialog-body`; Messages and Requests open the same pop-up, wider (`kv-dialog_wide`), holding `c-kvell-to-send` or `c-kvell-leave` with `in-popup` set: the screen's own code, its root marked `kv-in-popup`, so below 1180px what is chosen opens under its list instead of as a drawer (kvellStyles), the list's main action and "Open To send" in `.sheet-head-actions` beside Close. Two tiles across at 900px and narrower, where the pop-up fills the screen (D192).

**The calendar** (D58). Week and month cards. A day is a `kv-target kv-focus` button tile with the coverage marks; its facts are `kv-label`s on one `kv-on-mark` backing. Today is `kv-today` on Coverage's week and month tiles; on the Calendar (the school year) today is a bold blue number, never a filled tile, so it never looks chosen. On the school year, a special day other than a whole-center closure is a light blue fill with a blue dot under the number, and a special program placed on the day (D106, SETUP-88) is a short blue bar under it (the dot moves left and the bar right when both); a weekday the center never opens is a quiet number, and a button only when a special program runs on it. **The month of days** (`kvellMonthDays`, A5, D277): one component draws a month to choose a day from: the month's name between its two arrows (`step`, `--kv-day-cell` square), the weekday letters, then the days, Monday first; today a bold blue number said as "today", the chosen day shaded with the ring (D73), a day outside `min` and `max` faded and not pressable. It holds no dialog, place or Escape: Coverage's date (`kvellMonth`, the dialog under the top bar) and every date field (`kvellDateField`, the dialog floating under its box) hold it in their own `kv-popover` and close it on Escape. Inputs `value`, `today`, `start`, `min`, `max`; event `pick`; method `focusDay()`. A screen never builds its own month head, weekday table or day buttons (`scripts/styles.test.js`, "the month of days is one component").

**The Calendar's drop box** (`kvellCalendarFileDrop`, D112: show, don't tell). It sits in the right column's action card under "Add special program" (D217, `place="panel"`: `import_panel`, no card of its own), and the list read opens in its own card atop the middle; the Calendar draws the part in one place or the other as its `listed` event says, handing over what it holds. The whole box takes a file; in it, a sunken `--kv-well` box with a solid line holds one line of words and a secondary "Choose a file". No explainer: what a file may be goes in the picker's `accept` and in the button's `aria-describedby` (an `.sr` span), and that it isn't uploaded is said there and on the list read. Once the year holds a special day for the whole center, the box is one slim line (`import_small`, `drop_small`: "Drop a calendar here" in muted sm words, a small button). A file held over the card shades the box with the chosen look (`drop_over`: blue-50 fill, 2px inset blue ring, D73), and over a list read the whole card (`replace-over`, the same look laid over the list, "Drop to replace this list"); the shade counts drag enters and leaves, since Safari gives drag events no reliable `relatedTarget`; a file being read is named in the box; the list read takes the box's place, its title an h2 focus target with "Choose another file" and "Clear the list" beside it; a refusal is a `kv-warning` with `role="alert"` under the box.

## Naming rules
- Shared classes start with **`kv-`** and live only in kvellStyles.css. A component never defines a `kv-` class. Today it may write `.its-own-thing .kv-x { … }` to place one; for anything more, see the checklist.
- A **variant** is the base name plus **`_word`**: `kv-button_secondary`, `kv-button_small`, `kv-button_text`, `kv-row_still`, `kv-tag_problem`, `kv-link_back`, `kv-panel-close_always`, `kv-scroll-cue_right`, `kv-box_quiet`; locally `seg_tiny`, `group-head_empty`, `room-head_wide`, `fields_guessed`, `hour_hidden`.
- A **part** is the base name plus **`-word`**: `kv-row-what`, `kv-panel-head`, `kv-panel-title`, `kv-mark-under`, `kv-list-head`, `kv-group-head`; locally `seg-label`, `day-name`, `block-actions`.
- A **state** is a separate class: `kv-selected` (chosen) or `kv-panel-open` (open). Also use ARIA (`aria-selected`, `aria-pressed`, `aria-current`, `aria-expanded`, `[disabled]`, `[hidden]`). Style ARIA state where the shared file does (tabs, disabled). Don't invent `is-*` classes.
- A coverage mark is `kv-mark-<kind>`, built from data.
- Local class names describe the job in plain words (`list`, `panel`, `editor`, `facts`), are lowercase with hyphens, and use camelCase only when built from data (`seg_onShift`). Don't give one name two meanings across screens: `.wide` already means two things (see drift).
- Classes kept only as hooks for JS or tests (`scroller`, `seg`, `nav-label`, `option-text`) may have no rule. List them in the styles test's hook set when the test covers that component.

## What a component's CSS may and may not contain

**Enforced by `scripts/styles.test.js`:**
1. Every component CSS imports `c/kvellStyles`.
2. Only kvellStyles.css names a colour (hex, rgb/rgba, hsl/hsla). Component CSS, JS and HTML name none.
3. kvellStyles.css uses only the seven allowed hexes and rgba of the blue (47,93,138) or the ink (43,42,39).
4. No CSS, JS or HTML uses a CSS colour name as a value (`transparent` and `currentColor` are fine).
5. No single-edge highlight: no `border-left/right/inline-start/inline-end` of 2px or more unless transparent, and no inset box-shadow that draws one side only (D73).
6. The shared rules `.sr`, `.kv-row`, `.kv-row-what`, `.kv-tag`, `.kv-on-mark`, `.kv-grid`, `.kv-panel`, `.kv-tabs` and `.kv-tab` exist in the shared file. No other CSS file starts a rule with `.sr`, `.kv-row`, `.kv-tag`, `.kv-on-mark`, `.kv-grid`, `.kv-panel`, `.kv-tab(s)` or `.kv-button[disabled]`.
7. A template using `class="sr"` has a CSS file that imports the shared file.
8. The frame's screens (App, Nav, Home, Calendar, DailyView, RoomPopup) use only classes defined in their own CSS or the shared file, a hook in the test's list, or `kv-mark-*`.

SHOW-80 (one pattern for one job, D96). Its `PENDING` lists name the other screens whose drift is being fixed apart; a file comes off its list when fixed, and none is ever added:

9. Every `var(--kv-…)` used in any CSS, JS or HTML, and every backticked `--kv-…` in this file (outside the "not defined" line), is declared on `:host`; every declared token is used. (`--kv-col`, set from code, is allowed.)
10. Every size in a screen's CSS (not the print plan) is a token (SHOW-187): padding, margin, gap, corners, type, line heights, widths and heights, offsets, grid and flex sizes. A raw px, rem, em, ch or pt other than 0, 1px, 2px, 999px or 1em fails (media conditions are checked in 15). The shared file's own rules are held the same way outside its token list. No screen sets `--kv-blue-tint` (the chosen shade is blue-50), and no hover draws the chosen outline.
11. No screen starts a rule with `.tab`/`.tabs`, `.panel-head`/`-title`/`-name`/`-kind`, `.quiet`, a shared piece's class or its bare name (`.panel`, `.lines`, `.part`, `.box`, `.ask`, `.actions`, `.pair`, `.fieldset`, `.notice`, `.count`, `.list-head`, `.group-head`, `.popover`, `.split`, `.side-card`: SHOW-188; a local variation takes a name of its own); no screen resets a grid's `.column` list.
12. Every `role="tab"` gets `kv-tab` (in the template or its JS className), never with `kv-selected`.
13. Every `kv-card` in a template also has `kv-surface`, unless the card itself opens something (a `<button>` or `<a href>`, with `kv-focus` and never `kv-surface`, SHOW-280); no `kv-card` sits inside another in the same template.
14. Every box-shadow in a screen's CSS is `none`, a shadow token or an inset ring. A text box being typed in takes the focus halo (`--kv-focus-ring`), like every control.
15. Every media width is `max-width: 1179.98px`, `900px`, `720px`, `599.98px` or `min-width: 721px`.
16. Every button, link, checkbox, radio and element with a tabindex (other than -1) carries `kv-focus` or a shared class with its own ring (`kv-link`, `kv-tab`, `kv-chip`, `kv-button`, `kv-row`), in its template or in the JS (or an imported module) that builds its class; every CSS file with an animation turns it off under `prefers-reduced-motion: reduce`.
17. Every class in every template has a rule in its own CSS or the shared file, is `kv-mark-*`, a hook in the test's list, or is looked for by the component's own code or tests.
18. Checkboxes and radios are Kvell's blue, set once in the shared file (U4); every tab list is `kv-tabs`/`kv-tab` (U5); icons are drawn, never a text symbol such as ⚠ or ✓ (U6, U17).
19. Focus is the deep blue halo with a white gap (SHOW-93); an open drawer below 1180px dims what it covers with `--kv-scrim` (SHOW-94); sticky things stay below the header Salesforce keeps over the page (SHOW-133).
20. No component uses a class name Salesforce itself styles on the Kvell page.

**House rules not yet enforced (follow them anyway):**
- Motion uses `var(--kv-motion)` or `var(--kv-motion-panel)` (the nap's moon alone `var(--kv-motion-sway)`, the first setup's box alone `var(--kv-motion-dissolve)`). It animates transform, opacity, background-color, box-shadow or filter only.
- A component never restyles the look of a shared class: no new colour, border, padding or weight on `.kv-button`, `.kv-tab`, `.kv-tag`, `.kv-error` and the rest. It may place one: margin, flex, `justify-self`, `grid-column`, `display: none` for its own responsive switch. Write such a rule under the screen's own class (`.end > .kv-button_text`), never starting with `.kv-`.
- Don't set `position` or `display` on a `kv-panel` element.
- Remove in a row is `kv-button kv-button_text kv-focus` (never a small outlined button); its question's answers are a small `kv-button` "Remove" and a small secondary "Keep".
- No `style=""` with fixed values in templates. `style={…}` is only for positions computed from data (grid tops, heights, `--kv-col`).
- Write a comment above each component rule saying what it is for and, where it applies, the decision it serves (the files already do this). The panel layout comment names where details open.

## How words and labels are styled
- Kvell's own words (D48), and the center's renamed words, come from `kvellWords`. Never hard-code a word a center can rename ("room", "absence", "reason", "lead"). Leave room for 30% longer words: wrap, don't truncate, except month cells (cut with an ellipsis, the whole day on hover).
- Long names wrap anywhere (`overflow-wrap: anywhere`) in rows, panel titles, table name cells and facts. Times and dates don't wrap (`kv-nowrap`).
- Hierarchy by weight: titles are 600 ink, labels xs muted, secondary lines sm muted. No all-caps, no letter-spacing, no eyebrows.
- Counts (SHOW-189): a count after a title is `Title <span class="kv-title-count">· N</span>`, the title's size, regular and quiet (This week, Rooms, History). A count on a tab is the shared `kv-count` pill (`aria-hidden`), with the number said in the tab's name.
- Problem words are blue (`kv-warning`, `kv-error`, `kv-tag_problem`), never another colour, and always have a symbol or pattern too.
- Buttons are a verb plus an object. Links name where they go, with the arrow drawn by `kv-link_forward` or `kv-link_back`.
- Words on a mark sit on `kv-on-mark`.

## Accessibility conventions in use
- Focus ring: `--kv-focus-ring`, deep blue behind a 2px white gap, `:focus-visible` only. Rows use `--kv-focus-ring-inside`. Inputs show a blue border plus a 2px ring.
- Focus moves on purpose: an opened panel focuses its `kv-panel-title` (`tabindex="-1"`). Closing it returns focus to the row (JS `focusNext`). A screen change focuses the page h1.
- Screen-reader text: `.sr` for words; `aria-hidden="true"` on visual-only numbers, arrows, ticks and duplicated labels; drawn symbols use CSS `content: '…' / ''`.
- Live regions: status lines are `role="status"` (always present). Failure summaries are `role="alert"`. The week label uses `aria-live="polite"`.
- Patterns:
  - tabs: `role="tablist/tab/tabpanel"`, `aria-selected`, `aria-controls`, roving tabindex, arrow keys;
  - filter chips: `role="radiogroup/radio"` with `aria-checked`;
  - toggles: `aria-pressed`;
  - list rows: `aria-pressed`;
  - current screen, section or day: `aria-current`;
  - grid stretch that opens in place: `aria-expanded`;
  - teacher type-ahead: `role="combobox"` with `aria-autocomplete="list"`, `aria-expanded`, `aria-controls`, `aria-activedescendant`, and options `role="option"` with `aria-selected`;
  - fields: `aria-invalid`, `aria-required`, `aria-describedby` pointing at hint and error ids;
  - groups of buttons: `role="group"` with `aria-label`.
- Grid columns are `ul role="list"` with `aria-label`, and each stretch's meaning is in `aria-label` or `.sr`.
- Targets are at least 24px (WCAG 2.2, 2.5.8): `kv-link`, `kv-button_text`, and grid stretch buttons through `::before`.
- Contrast: muted on white, grey and well is AA. Words on stripes use `kv-on-mark`.
- Reduced motion: lifts, `kv-enter`, the drawer and `.expand` animations are off.
- The link to the rooms under (`kvellDailyView .skip`, a `kv-link` above the grid) is shown to everyone, not only to keyboard users (SHOW-87).

## Not to copy (drift being fixed)
Nothing at the moment. When a screen is found doing a shared job its own way, add a line here, and
delete it once fixed.

## Before you add a style
1. **Name the job** in one sentence ("a quiet action in a row", "a count beside a tab name").
2. **Search this catalogue and kvellStyles.css** for a class that does that job. If one exists, use it as it is. Don't restyle it.
3. **Search the other components' CSS** for the same job done locally. If two screens already do it, don't make a third copy: move it into kvellStyles.css as a `kv-` class (with a comment naming the decision it serves), switch the existing copies to it, and remove the local rules in the same change. Add it to the test's shared-rule list if a copy would be easy to make.
4. **If you need a value**, use a token. If no token fits, ask whether the design really needs a new value. If it does, that is the owner's decision ("The locked look", above). Then add the token to `:host` in kvellStyles.css with a comment and the decision's number, record it, and add it to this file's tables. Colours only ever come from mixing the grey, white and blue.
5. **If it is chosen, pressable or a problem**, reuse `kv-selected`, `kv-target` and the `kv-mark-*` set. Never an edge bar, never a new colour, never colour alone.
6. **Give it every state**: hover (tint or lift, not both), `:focus-visible`, chosen, disabled with a reason, empty, error, and reduced motion.
7. **Check it at 1440, 1180, 1179, 900, 720px and 200% zoom** with the demo center (visual-design step 7, `shoot.mjs`). Check that the panel sits beside the list at 1180 and is a drawer at 1179.
8. **Run `npx sfdx-lwc-jest -- --maxWorkers=2 scripts/styles.test.js scripts/lockedLook.test.js`**, and the component's own tests if you changed class names that JS or tests look for (`.kv-row[data-id=…]`, `data-*` hooks).
9. **Update this file** if you added, renamed or removed a shared class or token, or found a new convention. If you hit a mistake for the second time, propose a check in styles.test.js (visual-design step 9).
