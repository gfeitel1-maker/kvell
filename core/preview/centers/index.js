/**
 * Every example center (D95), by the key the preview's ?center= and the org loader take. All are
 * invented and all are built around the day they are given (the shown day, D255; DEMO_DATE in tests). "demo" is the default and is unchanged.
 */
import { demoCenter, DEMO_DATE } from '../syntheticCenter.js';
import { smallExampleCenter } from './small.js';
import { splitExampleCenter } from './split.js';
import { largeExampleCenter } from './large.js';
import { messyExampleCenter } from './messy.js';
import { emptyExampleCenter } from './empty.js';
import { cycleExampleCenter } from './cycle.js';

export const DEFAULT_CENTER = 'demo';

/** key: { label (for the picker), build(day) }. */
export const EXAMPLE_CENTERS = Object.freeze({
    demo: { label: 'Demo center', build: (day) => demoCenter(day) },
    small: { label: 'Small center', build: smallExampleCenter },
    split: { label: 'Split shifts', build: splitExampleCenter },
    large: { label: 'Large center', build: largeExampleCenter },
    messy: { label: 'Messy records', build: messyExampleCenter },
    cycle: { label: 'Two-week cycle', build: cycleExampleCenter },
    empty: { label: 'Empty (new Kvell)', build: emptyExampleCenter }
});

/** The key asked for, or the default when it is missing or unknown. */
export function centerKey(asked) {
    return Object.hasOwn(EXAMPLE_CENTERS, asked ?? '') ? asked : DEFAULT_CENTER;
}

/** A fresh copy of an example center's data, with its demo day. */
export function exampleCenter(key, day = DEMO_DATE) {
    return EXAMPLE_CENTERS[centerKey(key)].build(day);
}
