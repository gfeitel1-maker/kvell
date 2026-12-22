# The dialog: `kv-dialog` (D284, D277)
One pop-up for the person's, Messages', Requests' and Time off's pop-ups over This week, the room's, Early breaks' and Switch hours'. Every one is alike in width and in title weight; a screen never rebuilds it (styles.test.js fails a `.scrim`, `.popup-head`, `.popup-title`, `.popup-sub` or `.popup-body` rule, or any local rule on the dialog's or scrim's layer, in a screen's CSS).
- Widths (tokens in `kvellStyles.css`; kept here, not in the sizes table, which has no room): `--kv-dialog-width` is 32 spaces (768px), `--kv-dialog-wide` 48 (1152px).
- **`kv-scrim`** is the ink over the page; its click closes the dialog. **`kv-dialog`** goes with `kv-card kv-surface` on the `role="dialog"` element: held at the top, `--kv-dialog-width` across, below any header the host keeps fixed over the page (`--kv-host-top`, SHOW-133), the whole screen at 900px and narrower (D192). **`kv-dialog_wide`** is `--kv-dialog-wide` across; **`kv-dialog_sheet`** is the whole screen at any width.
- **`kv-dialog-head`** holds the title, an h2 `kv-panel-title` (weight 600, wrapping anywhere), the optional **`kv-dialog-sub`** (a quiet line) and Close. **`kv-dialog-body`** is what the dialog holds, scrolling on its own. A screen's variation takes a name of its own (This week's `sheet-body`).
- Focus and Escape stay each screen's own (they differ: This week closes a chosen request first); the Tab loop is the shared `kvellKeepFocus`.

```html
<div class="kv-scrim" onclick={close}></div>
<section class="kv-card kv-surface kv-dialog" role="dialog" aria-modal="true" aria-labelledby="t">
    <header class="kv-dialog-head"><h2 id="t" class="kv-panel-title">{title}</h2><button class="kv-button kv-button_secondary kv-button_small kv-focus" onclick={close}>Close</button></header>
    <div class="kv-dialog-body">…</div>
</section>
```

