// Local preview: Kvell's screens with the synthetic center (preview/syntheticCenter.js), no
// Salesforce. It plays the part kvellSalesforceApp plays there: holds the records and answers
// kvellApp's events. Changes live only until the page is reloaded.
import { createElement } from 'lwc';
import KvellApp from 'c/kvellApp';
import { demoCenter, DEMO_DATE } from './syntheticCenter';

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
    const { change } = e.detail;
    if (change.type === 'addCover') {
        data = { ...data, covers: [...data.covers, { id: `cv-new-${next++}`, ...change.cover }] };
        app.data = data;
        const teacher = data.teachers.find((t) => t.id === change.cover.teacherId);
        const room = data.rooms.find((r) => r.id === change.cover.roomId);
        status.textContent = `Saved: ${teacher.name} covers ${room.name}, ${change.cover.start} to ${change.cover.end} (until reload).`;
    }
});
document.getElementById('app').appendChild(app);
