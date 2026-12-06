// Local preview: Kvell's screens with the synthetic center (preview/syntheticCenter.js), no
// Salesforce. It plays the part kvellSalesforceApp plays there: holds the records and answers
// kvellApp's events. Changes live only until the page is reloaded.
import { createElement } from 'lwc';
import KvellApp from 'c/kvellApp';
import { demoCenter, DEMO_DATE } from './syntheticCenter';
import { saveChange } from './applyChange';

// ?center=empty: a center whose details are saved but that has no age groups, rooms or teachers yet,
// so Kvell opens on the first setup (SETUP-60); the example files in preview/examples load it.
const empty = new URLSearchParams(window.location.search).get('center') === 'empty';
let data = empty ? emptyCenter() : demoCenter();
let next = 1;
const app = createElement('c-kvell-app', { is: KvellApp });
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

function emptyCenter() {
    const { center, words } = demoCenter();
    return { center: { ...center, specialDays: [] }, words, ageGroups: [], rooms: [], dailyCounts: [], teachers: [], usualBlocks: [], absences: [], covers: [], requests: [], messages: [] };
}

function describe(change) {
    if (change.type === 'addCover') {
        const teacher = data.teachers.find((t) => t.id === change.cover.teacherId);
        const room = data.rooms.find((r) => r.id === change.cover.roomId);
        return `${teacher.name} covers ${room.name}, ${change.cover.start} to ${change.cover.end}`;
    }
    if (change.type === 'saveRecords') return change.changes.length > 3 ? `${change.changes.length} records (${[...new Set(change.changes.map((c) => c.kind))].join(', ')})` : change.changes.map(describe).join('; ');
    if (change.type === 'sendMessages') return `${change.ids.length} message(s) marked sent; the preview never really sends`;
    return change.type === 'removeRecord' ? `removed a ${change.kind}` : `${change.kind} ${change.record.name ?? change.record.label ?? ''}`.trim();
}
