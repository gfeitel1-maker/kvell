/**
 * A new location (D119, SETUP-98) as a change for Kvell's door: a center record with the name the
 * admin gave it and, to start from, the hours, open days and time zone of the one they are at.
 * And one removed while it is empty (SETUP-103).
 * Plain TypeScript with no Salesforce import.
 *
 * Types: written in TypeScript (`npm run types`), from core/types/kvell.d.ts.
 */
import { toDoorSteps } from 'c/kvellRecords';
import { openWeekdays } from 'c/kvellRules';
import type { Records, Center } from 'kvell/types';

/** name: the new location's; data: the records held, of the location shown; seen: when they were read. */
export function newLocationChange(name: string, data: Records | null | undefined, seen: unknown) {
    const held: Records = data ?? {};
    const { center = {}, words = {} } = held;
    const record = {
        name,
        openTime: center.openTime ?? '07:00',
        closeTime: center.closeTime ?? '18:00',
        openWeekdays: openWeekdays(center),
        timeZone: center.timeZone ?? 'America/New_York',
        // Its center is in, and its first setup started: it holds until all four are done (SETUP-180),
        // never ending as a center set up before D190 would once someone is placed.
        setupDone: ['center', 'started'] // 'started': kvellFirstSetup's STARTED
    };
    return { label: `Added ${name}`, area: 'Setup', action: 'Added', seen, words, steps: toDoorSteps({ type: 'saveRecord', kind: 'center', record }, data) };
}

/**
 * The location shown, removed (SETUP-103); refused by the door unless it is empty or an untouched copy (ACCESS-48, FILE-10).
 * Asked only with a location shown, so its center is there.
 */
export function removeLocationChange(data: Records, seen: unknown) {
    const { words = {} } = data;
    const center = data.center as Center;
    return { label: `Removed ${center.name}`, area: 'Setup', action: 'Removed', seen, words, steps: [{ op: 'removeLocation', o: 'Kvell_Center__c', id: center.id, name: center.name }] };
}
