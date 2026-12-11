/**
 * A new location (D119, SETUP-98) as a change for Kvell's door: a center record with the name the
 * admin gave it and, to start from, the hours, open days and time zone of the one they are at.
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
