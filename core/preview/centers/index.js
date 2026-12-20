/**
 * Every example center (D95), by the key the preview's ?center= and the org loader take. All are
 * invented and all are built around the day they are given (the shown day, D255; DEMO_DATE in tests).
 * "demo" is the default: the 10-room school with its demo day (demo.js, D274). The old 30-room demo
 * (syntheticCenter.js) is no longer offered; it stays only as a test fixture.
 */
import { DEMO_DATE } from '../syntheticCenter.js';
import { demoExampleCenter } from './demo.js';
import { splitExampleCenter } from './split.js';
import { largeExampleCenter } from './large.js';
import { messyExampleCenter } from './messy.js';
import { emptyExampleCenter } from './empty.js';
import { cycleExampleCenter } from './cycle.js';

export const DEFAULT_CENTER = 'demo';

/** key: { label (for the picker), build(day) }. */
export const EXAMPLE_CENTERS = Object.freeze({
    demo: { label: 'Demo center', build: demoExampleCenter },
    split: { label: 'Split shifts', build: splitExampleCenter },
    large: { label: 'Large center', build: largeExampleCenter },
    messy: { label: 'Messy records', build: messyExampleCenter },
    cycle: { label: 'Two-week cycle', build: cycleExampleCenter },
    empty: { label: 'Empty (new Kvell)', build: emptyExampleCenter }
});

/** Keys links and commands used before, and the center each opens now: the small school became the demo (D274). */
export const OLD_KEYS = Object.freeze({ small: 'demo' });

/** The center a key names (an old key's center now), or null when it names none. */
export function knownKey(asked) {
    const key = Object.hasOwn(OLD_KEYS, asked ?? '') ? OLD_KEYS[asked] : asked;
    return Object.hasOwn(EXAMPLE_CENTERS, key ?? '') ? key : null;
}

/** The key asked for (an old key's center now), or the default when it is missing or unknown. */
export function centerKey(asked) {
    return knownKey(asked) ?? DEFAULT_CENTER;
}

/** A fresh copy of an example center's data, with its demo day. */
export function exampleCenter(key, day = DEMO_DATE) {
    return EXAMPLE_CENTERS[centerKey(key)].build(day);
}
