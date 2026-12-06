// Local preview: Kvell's screens with the synthetic center (preview/syntheticCenter.js), no
// Salesforce. It plays the part kvellSalesforceApp plays there: holds the records and answers
// kvellApp's events. Changes live only until the page is reloaded.
import { createElement } from 'lwc';
import KvellApp from 'c/kvellApp';
import KvellTimeOffForm from 'c/kvellTimeOffForm';
import { demoCenter, DEMO_DATE } from './syntheticCenter';
import { saveChange } from './applyChange';

let data = demoCenter();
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
// ?form=1 shows the teacher's time-off form as a teacher sees it from the link (FORM-1). Nothing is
// sent; busy@example.invalid plays an address that has reached today's limit (FORM-9).
if (new URLSearchParams(location.search).has('form')) {
    document.querySelector('header p').textContent = "The teacher's time-off form, as a teacher sees it from the link. Nothing is sent.";
    const form = createElement('c-kvell-time-off-form', { is: KvellTimeOffForm });
    form.today = DEMO_DATE;
    form.sendRequest = (request) =>
        new Promise((resolve) => setTimeout(() => resolve({ outcome: request.email === 'busy@example.invalid' ? 'tooMany' : 'sent', errors: {} }), 300));
    document.getElementById('app').appendChild(form);
} else {
    document.getElementById('app').appendChild(app);
}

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
