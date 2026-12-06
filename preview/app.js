// Local preview: Kvell's screens with an example center (preview/centers, D95), no Salesforce.
// ?center=small (or split, large, messy, empty) picks one; the demo center is the default. It plays
// the part kvellSalesforceApp plays there: holds the records and answers kvellApp's events.
// Changes live only until the page is reloaded.
import { createElement } from 'lwc';
import KvellApp from 'c/kvellApp';
import { DEMO_DATE } from './syntheticCenter';
import { EXAMPLE_CENTERS, centerKey, exampleCenter } from './centers/index';
import { saveChange } from './applyChange';

const key = centerKey(new URLSearchParams(window.location.search).get('center'));
showPicker(key);
const started = performance.now();
let data = exampleCenter(key);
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
// How long the chosen center took to build and show, for checking the large one (D95).
requestAnimationFrame(() => {
    window.kvellPreviewLoadMs = Math.round(performance.now() - started);
});

/** The banner's line about the center, and a picker that reloads the preview with another one. */
function showPicker(chosen) {
    const header = document.querySelector('header');
    header.querySelector('p').textContent = `${EXAMPLE_CENTERS[chosen].about} Invented, no Salesforce, no real people. Opens on Monday 7 December 2026; changes last until reload.`;
    const style = document.createElement('style');
    style.textContent = `.picker { display: flex; align-items: center; gap: 8px; margin-top: 8px; font-size: 14px; }
.picker select { font: inherit; padding: 4px 8px; border: 1px solid #dcd9d2; border-radius: 8px; background: #ffffff; color: #2b2a27; }
.picker select:focus-visible { outline: 2px solid #2f5d8a; outline-offset: 2px; }`;
    document.head.appendChild(style);
    const label = document.createElement('label');
    label.className = 'picker';
    label.append('Example center');
    const select = document.createElement('select');
    for (const [k, c] of Object.entries(EXAMPLE_CENTERS)) select.append(new Option(c.label, k, false, k === chosen));
    select.addEventListener('change', () => {
        const url = new URL(window.location.href);
        url.searchParams.set('center', select.value);
        window.location.assign(url);
    });
    label.append(select);
    header.append(label);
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
