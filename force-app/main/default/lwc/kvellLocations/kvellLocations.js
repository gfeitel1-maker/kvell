/**
 * A new location (D119, SETUP-98) as a change for Kvell's door: a center record with the name the
 * admin gave it and, to start from, the hours, open days and time zone of the one they are at.
 * And one removed while it is empty (SETUP-103).
 * Plain JavaScript with no Salesforce import.
 */
import { toDoorSteps } from 'c/kvellRecords';
import { openWeekdays } from 'c/coverageRules';

/** name: the new location's; data: the records held, of the location shown; seen: when they were read. */
export function newLocationChange(name, data, seen) {
    const { center = {}, words = {} } = data ?? {};
    const record = {
        name,
        openTime: center.openTime ?? '07:00',
        closeTime: center.closeTime ?? '18:00',
        openWeekdays: openWeekdays(center),
        timeZone: center.timeZone ?? 'America/New_York'
    };
    return { label: `Added ${name}`, area: 'Setup', action: 'Added', seen, words, steps: toDoorSteps({ type: 'saveRecord', kind: 'center', record }, data) };
}

/** The location shown, removed (SETUP-103); refused by the door unless it is empty or an untouched copy (ACCESS-48, FILE-10). */
export function removeLocationChange(data, seen) {
    const { center, words = {} } = data;
    return { label: `Removed ${center.name}`, area: 'Setup', action: 'Removed', seen, words, steps: [{ op: 'removeLocation', o: 'Kvell_Center__c', id: center.id, name: center.name }] };
}
