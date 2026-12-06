// Local preview: Kvell's screens with the synthetic center (preview/syntheticCenter.js), no
// Salesforce. It plays the part kvellSalesforceApp plays there: holds the records and answers
// kvellApp's events. Changes live only until the page is reloaded.
//
// ?screen=year shows the Calendar's school year (kvellSchoolYear) on its own, for looking at it
// before it is in the list of screens. preview/examples holds a school calendar to drop in.
import { createElement } from 'lwc';
import KvellApp from 'c/kvellApp';
import KvellSchoolYear from 'c/kvellSchoolYear';
import { demoCenter, DEMO_DATE } from './syntheticCenter';
import { saveChange } from './applyChange';

let data = demoCenter();
let next = 1;
const alone = new URLSearchParams(location.search).get('screen') === 'year';
const app = alone ? createElement('c-kvell-school-year', { is: KvellSchoolYear }) : createElement('c-kvell-app', { is: KvellApp });
if (alone) {
    // A few special days already on the calendar, so the year shows its marks (invented).
    data.center.specialDays = [
        ...data.center.specialDays,
        { id: 'sd-ex-1', date: '2026-09-07', label: 'Labor Day', closed: true, roomIds: [] },
        { id: 'sd-ex-2', date: '2026-11-26', label: 'Thanksgiving', closed: true, roomIds: [] },
        { id: 'sd-ex-3', date: '2026-12-24', label: 'Early close', closed: false, closeTime: '13:00', roomIds: [] },
        { id: 'sd-ex-4', date: '2027-01-11', label: 'Late start', closed: false, openTime: '09:30', roomIds: [] }
    ];
    app.addEventListener('navigate', (e) => {
        document.getElementById('status').textContent = `Would open ${e.detail.screen} (the Calendar is shown on its own here).`;
    });
}
app.data = data;
app.today = DEMO_DATE;
const status = document.getElementById('status');
app.addEventListener('needdata', (e) => {
    // The synthetic center's usual weeks cover every date already.
    status.textContent = `Showing ${e.detail.date}.`;
});
app.addEventListener('save', (e) => {
    const { token } = e.detail.change;
    try {
        data = saveChange(data, e.detail.change, `new-${next++}`, new Date().toISOString(), DEMO_DATE);
        app.data = data;
        status.textContent = `Saved (until reload): ${describe(e.detail.change)}.`;
        if (token) app.saved = { token, ok: true, error: null };
    } catch (error) {
        status.textContent = `Not saved: ${error.message}`;
        if (token) app.saved = { token, ok: false, error: error.message };
    }
});
document.getElementById('app').appendChild(app);

function describe(change) {
    if (change.type === 'addCover') {
        const teacher = data.teachers.find((t) => t.id === change.cover.teacherId);
        const room = data.rooms.find((r) => r.id === change.cover.roomId);
        return `${teacher.name} covers ${room.name}, ${change.cover.start} to ${change.cover.end}`;
    }
    if (change.type === 'saveRecords') return change.changes.map(describe).join('; ');
    if (change.type === 'sendMessages') return `${change.ids.length} message(s) marked sent; the preview never really sends`;
    return change.type === 'removeRecord' ? `removed a ${change.kind}` : `${change.kind} ${change.record.name ?? change.record.label ?? ''}`.trim();
}
