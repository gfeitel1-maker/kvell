/**
 * SHOW-167: the right column stays in view as one (SHOW-133) only while it fits. A screen's heading
 * card is pinned at the top, and the rest of the column under it; when that column is taller than the
 * window can show under the card, pinning it would let it slide up under the card at the page's end, a
 * row cut off above it. So it is measured: when the card and the column don't fit in the window, the
 * split is marked `data-side="tall"` and both scroll with the page as one; when they fit, "fits".
 * Plain JavaScript; a screen calls watchSide from renderedCallback and stopSide when it goes.
 */

/** Whether the heading card and the column under it fit in the window, all in pixels. */
export function sideFits({ top, headHeight, gap, sideHeight, bottom, viewport }) {
    return top + headHeight + gap + sideHeight + bottom <= viewport;
}

const px = (value) => {
    const n = parseFloat(value);
    return Number.isFinite(n) ? n : 0;
};

/**
 * Watch one screen's split: `parts` names the split, its heading card's place and the column under it
 * by selector. Returns the watch to keep (pass it back each time; the same elements are watched once).
 * Without ResizeObserver (tests, old browsers) nothing is watched and the column stays as the CSS has it.
 */
export function watchSide(root, watch, parts) {
    const split = root.querySelector(parts.split);
    const head = split?.querySelector(`:scope > ${parts.head}`);
    const side = split?.querySelector(`:scope > ${parts.side}`);
    if (watch && watch.split === split && watch.head === head && watch.side === side) return watch;
    stopSide(watch);
    if (!split || !head || !side || typeof ResizeObserver !== 'function' || typeof window === 'undefined') return null;
    const measure = () => {
        const style = window.getComputedStyle(split);
        // Where the card is pinned: below any header the host keeps over the page, one space down
        // (the same whether it is pinned now or not, so the answer never flips back and forth).
        const hostTop = px(style.getPropertyValue('--kv-host-top'));
        const space = px(style.getPropertyValue('--kv-space-4'));
        const fits = sideFits({
            top: hostTop + space,
            headHeight: head.getBoundingClientRect().height,
            gap: px(style.rowGap),
            sideHeight: side.getBoundingClientRect().height,
            bottom: space,
            viewport: window.innerHeight
        });
        const value = fits ? 'fits' : 'tall';
        if (split.getAttribute('data-side') !== value) split.setAttribute('data-side', value);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(head);
    observer.observe(side);
    window.addEventListener('resize', measure);
    measure();
    return { split, head, side, observer, measure };
}

/** Stop watching (the screen went, or its parts changed). */
export function stopSide(watch) {
    if (!watch) return;
    watch.observer.disconnect();
    window.removeEventListener('resize', watch.measure);
}
