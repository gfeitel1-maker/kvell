/**
 * Three locations in one Salesforce (D119, D126), of different shapes: Birch, a small center with
 * part-timers; Maple, split shifts, other hours, ratios and time zone; and Willow, just added, with
 * one room and nobody yet (it opens on the first setup). Birch and Maple each have teachers of the
 * same names, who are different people (D128). Willow is kept to the people chosen (ACCESS-44). Every name is invented.
 */
import { smallExampleCenter } from './small.js';
import { splitExampleCenter } from './split.js';
import { emptyExampleCenter } from './empty.js';

/** The preview's ?center= for these. */
export const LOCATIONS_KEY = 'locations';

/** A center's data with every id its own, so nothing in two locations shares one. */
export function withOwnIds(data, prefix) {
    const ids = new Set();
    const collect = (v) => {
        if (Array.isArray(v)) v.forEach(collect);
        else if (v && typeof v === 'object') {
            if (typeof v.id === 'string') ids.add(v.id);
            Object.values(v).forEach(collect);
        }
    };
    collect(data);
    const rename = (v) => {
        if (typeof v === 'string') return ids.has(v) ? `${prefix}-${v}` : v;
        if (Array.isArray(v)) return v.map(rename);
        if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, rename(x)]));
        return v;
    };
    return rename(data);
}

/** [{ id, data, chosenOnly? }], each location's id and records in the rules' shape. */
export function exampleLocations(day) {
    const birch = withOwnIds(smallExampleCenter(day), 'birch');
    const maple = withOwnIds(splitExampleCenter(day), 'maple');
    const willow = emptyExampleCenter();
    return [
        { id: 'birch', data: { ...birch, center: { ...birch.center, name: 'Birch Example', timeZone: 'America/New_York' } } },
        {
            id: 'maple',
            data: {
                ...maple,
                center: { ...maple.center, name: 'Maple Example', openTime: '06:30', closeTime: '18:30', timeZone: 'America/Los_Angeles' },
                ageGroups: maple.ageGroups.map((g) => ({ ...g, childrenPerTeacher: g.childrenPerTeacher + 2 }))
            }
        },
        {
            id: 'willow',
            chosenOnly: true,
            data: {
                ...willow,
                center: { ...willow.center, name: 'Willow Example', openTime: '09:00', closeTime: '13:00', openWeekdays: [1, 3, 5], timeZone: 'America/Chicago' },
                ageGroups: [{ id: 'willow-ag', name: 'Mixed ages', childrenPerTeacher: 5 }],
                rooms: [{ id: 'willow-room', name: 'The Den', displayOrder: 1, active: true, childCount: 4, ageGroupIds: ['willow-ag'] }]
            }
        }
    ];
}
