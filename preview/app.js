// Local preview: Kvell's screens with the synthetic center (preview/syntheticCenter.js), no
// Salesforce. It plays the part kvellSalesforceApp plays there: holds the records and answers
// kvellApp's events, keeps the history (R16) and takes changes back with Undo (R15). Changes live
// only until the page is reloaded.
import { createElement } from 'lwc';
import KvellApp from 'c/kvellApp';
import { describeChange, noticeOf } from 'c/kvellRecords';
import { demoCenter, DEMO_DATE } from './syntheticCenter';
import { saveChange, historyEntry, undoChange } from './applyChange';

const ME = 'preview-you';
let data = demoCenter();
let next = 1;
const history = earlierToday(data); // newest first
const undoStack = []; // this page's own changes, newest last
const app = createElement('c-kvell-app', { is: KvellApp });
app.data = data;
app.today = DEMO_DATE;
const status = document.getElementById('status');
app.addEventListener('needdata', (e) => {
    // The synthetic center's usual weeks cover every date already.
    status.textContent = `Showing ${e.detail.date}.`;
});
app.addEventListener('needhistory', (e) => {
    const { day, area } = e.detail;
    const entries = history.filter((h) => h.day === day && (!area || h.area === area));
    app.history = { day, area, entries: entries.slice(0, 200), more: entries.length > 200, me: ME, loading: false };
});
app.addEventListener('save', (e) => {
    const { change } = e.detail;
    if (change.type === 'undo') {
        undo(change.token);
        return;
    }
    try {
        const id = `new-${next++}`;
        const entry = change.type === 'sendMessages' ? { ...describeChange(change, data), records: [] } : historyEntry(data, change, id);
        data = saveChange(data, change, id, new Date().toISOString(), DEMO_DATE);
        app.data = data;
        const kept = keep(entry);
        if (change.type !== 'sendMessages') undoStack.push(kept);
        app.undoable = { label: kept.label };
        status.textContent = `Saved (until reload): ${entry.label}.`;
        if (change.token) app.saved = { token: change.token, ok: true, error: null };
    } catch (error) {
        status.textContent = `Not saved: ${error.message}`;
        if (change.token) app.saved = { token: change.token, ok: false, error: error.message };
    }
});
document.getElementById('app').appendChild(app);

// Preview only: ?other=1 plays a second admin, Jordan, adding two covers a few seconds after the
// page opens, so the notice for changes made elsewhere (D93) can be seen.
if (new URLSearchParams(window.location.search).get('other')) {
    setTimeout(() => {
        const plan = data.covers.length;
        const free = data.teachers.filter((t) => t.role === 'float').slice(0, 2);
        const room = data.rooms[3];
        const arrived = free.map((t, i) => {
            const change = { type: 'addCover', cover: { teacherId: t.id, roomId: room.id, date: DEMO_DATE, start: i ? '13:00' : '09:00', end: i ? '14:00' : '10:00' } };
            const entry = { ...historyEntry(data, change, `jordan-${plan + i}`), byId: 'preview-jordan', by: 'Jordan' };
            data = saveChange(data, change, `jordan-${plan + i}`, new Date().toISOString(), DEMO_DATE);
            return keep(entry);
        });
        app.data = data;
        app.notice = { text: noticeOf(arrived, ME, data.words) };
    }, 3000);
}

/** An entry added to the history, newest first, made today in the preview's center. */
function keep(entry) {
    const kept = { id: `h-${history.length + 1}`, byId: ME, by: 'You', at: new Date().toISOString(), day: DEMO_DATE, undone: false, ...entry };
    history.unshift(kept);
    return kept;
}

/** Undo in the preview: the last of this page's own changes, taken back and said (HIST-9). */
function undo(token) {
    const entry = undoStack.pop();
    if (!entry) {
        app.saved = { token, ok: false, error: 'Nothing to undo since you opened Kvell.' };
        return;
    }
    const label = entry.label.charAt(0).toLowerCase() + entry.label.slice(1);
    data = saveChange(data, undoChange(entry), `new-${next++}`, new Date().toISOString(), DEMO_DATE);
    app.data = data;
    entry.undone = true;
    keep({ label: `Undid: ${label}`, area: entry.area, action: 'Undone', records: [], isUndo: true });
    app.undoable = undoStack.length ? { label: undoStack.at(-1).label } : null;
    app.saved = { token, ok: true, error: null, said: `Undone: ${label}.` };
    status.textContent = `Undone (until reload): ${entry.label}.`;
}

/** A few changes made earlier on the demo day by another admin, so History has something to show. */
function earlierToday(center) {
    const cover = center.covers.find((c) => c.date === DEMO_DATE);
    const absence = center.absences.find((a) => a.date === DEMO_DATE);
    const at = (clock) => new Date(`${DEMO_DATE}T${clock}:00-05:00`).toISOString();
    const made = [
        absence && { change: { type: 'saveRecord', kind: 'absence', record: { ...absence, id: undefined } }, at: at('07:12') },
        cover && { change: { type: 'addCover', cover }, at: at('07:41') },
        { change: { type: 'saveRecord', kind: 'room', record: { id: center.rooms[0].id, childCount: center.rooms[0].childCount } }, at: at('08:05') }
    ].filter(Boolean);
    return made.map((m, i) => ({ id: `h-early-${i}`, byId: 'preview-jordan', by: 'Jordan', day: DEMO_DATE, at: m.at, undone: false, ...describeChange(m.change, center), records: [] })).reverse();
}
