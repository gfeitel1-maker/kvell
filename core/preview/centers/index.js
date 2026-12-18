/**
 * Every example center (D95), by the key the preview's ?center= and the org loader take. All are
 * invented and all are on the same demo Monday. "demo" is the default and is unchanged.
 */
import { demoCenter, DEMO_DATE } from '../syntheticCenter.js';
import { smallExampleCenter } from './small.js';
import { splitExampleCenter } from './split.js';
import { largeExampleCenter } from './large.js';
import { messyExampleCenter } from './messy.js';
import { emptyExampleCenter } from './empty.js';
import { cycleExampleCenter } from './cycle.js';

export const DEFAULT_CENTER = 'demo';

/** key: { label (for the picker), about (one line for the banner), build(day) }. */
export const EXAMPLE_CENTERS = Object.freeze({
    demo: { label: 'Demo center', about: '30 rooms, 97 teachers (a substitute and an admin among them), all full days, two leads and an assistant in every room.', build: () => demoCenter() },
    small: { label: 'Small center', about: '6 rooms, 14 teachers: part-timers on mornings only, a float who covers lunches.', build: smallExampleCenter },
    split: { label: 'Split shifts', about: '6 rooms: split shifts, a teacher in two rooms, a Twos and Threes room, an early room and a late room.', build: splitExampleCenter },
    large: { label: 'Large center', about: '60 rooms in two buildings, 140 teachers with substitutes, short Fridays, one room shut on Wednesday afternoons.', build: largeExampleCenter },
    messy: { label: 'Messy records', about: 'Missing emails, an inactive room still in use, overlapping blocks, a teacher leaving and one starting.', build: messyExampleCenter },
    cycle: { label: 'Two-week schedules', about: 'The small center on a two-week schedule (D197): a float in a different room each week, and a meeting in week 2 only.', build: cycleExampleCenter },
    empty: { label: 'Empty (new Kvell)', about: 'No records at all, as a new org opens for the first time: the first setup.', build: emptyExampleCenter }
});

/** The key asked for, or the default when it is missing or unknown. */
export function centerKey(asked) {
    return Object.hasOwn(EXAMPLE_CENTERS, asked ?? '') ? asked : DEFAULT_CENTER;
}

/** A fresh copy of an example center's data, with its demo day. */
export function exampleCenter(key, day = DEMO_DATE) {
    return EXAMPLE_CENTERS[centerKey(key)].build(day);
}
