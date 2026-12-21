/*
 * The Calendar's one status line while several saves are out: a special day's editor, the saves of
 * editors since closed, and removals. In one editor session (kvellEditorSession), a save done is the
 * frame's saved line's to say: the Calendar's line says "Saving…" while a save waits, or what isn't saved
 * and isn't dealt with (its words), and nothing once neither is (SHOW-134).
 * Every name here is invented.
 */
import { createElement } from 'lwc';
import KvellSchoolYear from 'c/kvellSchoolYear';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flushTask as flush, resetPage } from 'kvell-test/testSupport';
import { typeInto } from 'kvell-test/fieldDriver';

function center(days) {
    const data = smallCenter();
    data.center = {
        ...data.center,
        id: 'ctr',
        timeZone: 'America/New_York',
        specialDays: days ?? [
            { id: 's-pre', date: '2026-12-18', label: 'Pre-K trip', closed: true, roomIds: ['r-pre'] },
            { id: 's-early', date: '2026-12-24', label: 'Early close', closed: false, openTime: null, closeTime: '13:00', roomIds: [] },
            { id: 's-late', date: '2027-01-11', label: 'Late start', closed: false, openTime: '09:30', closeTime: null, roomIds: [] }
        ]
    };
    return data;
}
const withDay = (data, id, fields) => ({ ...data, center: { ...data.center, specialDays: data.center.specialDays.map((x) => (x.id === id ? { ...x, ...fields } : x)) } });

const sentOf = new WeakMap();
function render(data = center()) {
    const el = createElement('c-kvell-school-year', { is: KvellSchoolYear });
    el.data = data;
    el.today = MONDAY;
    sentOf.set(el, []);
    el.addEventListener('save', (e) => sentOf.get(el).push(e.detail.change));
    document.body.appendChild(el);
    return el;
}
const sent = (el) => sentOf.get(el);
const PARTS = 'c-kvell-special-day-editor';
const roots = (el) => [el.shadowRoot, ...[...el.shadowRoot.querySelectorAll(PARTS)].map((e) => e.shadowRoot)];
const $ = (el, s) => roots(el).map((r) => r.querySelector(s)).find(Boolean) ?? null;
const status = (el) => $(el, '.kv-status').textContent;
async function click(el, s) {
    if (s === '[data-save="special"]') el.shadowRoot.querySelector('c-kvell-special-day-editor').dispatchEvent(new CustomEvent('finish', { detail: { focus: true, byHand: true } }));
    else $(el, s).click();
    await flush();
}
const type = (input, value, kind = 'change') => typeInto(input, value, { native: [kind], settle: flush });
/** The answer to the `i`th change sent, the records as they are then. */
async function answer(el, i, data, ok = true, error = null) {
    el.data = data;
    el.saved = { token: sent(el)[i].token, ok, error };
    await flush();
}
/** Late start opened and its opening time changed: sent. */
async function changeLateStart(el) {
    await click(el, '.day[data-date="2027-01-11"]');
    await click(el, '[data-change="s-late"]');
    await type($(el, '[data-special="openTime"]'), '10:00');
}
const LATE_SAVED = withDay(center(), 's-late', { openTime: '10:00' });

afterEach(() => {
    resetPage();
});

describe('SHOW-134 the Calendar\'s status line while several saves are out', () => {
    test('SETUP-42 SHOW-134 a special day saved while a removal still waits: "Saving…", then nothing once the removal is answered', async () => {
        const el = render();
        await click(el, '.day[data-date="2026-12-24"]');
        await click(el, '[data-remove="s-early"]');
        await click(el, '[data-confirm="s-early"]');
        await changeLateStart(el);
        expect(sent(el)).toHaveLength(2);
        await answer(el, 1, LATE_SAVED);
        expect(status(el)).toBe('Saving…');
        const gone = { ...LATE_SAVED, center: { ...LATE_SAVED.center, specialDays: LATE_SAVED.center.specialDays.filter((x) => x.id !== 's-early') } };
        await answer(el, 0, gone);
        expect(status(el)).toBe(''); // said by the frame's saved line (SHOW-134)
    });

    test('SETUP-42 SHOW-134 a closed editor\'s save refused, then another special day saved: the refusal stays until it is opened again', async () => {
        const el = render();
        await click(el, '.day[data-date="2026-12-24"]');
        await click(el, '[data-change="s-early"]');
        await type($(el, '[data-special="label"]'), 'Early');
        await click(el, '[data-action="close-special"]');
        await answer(el, 0, center(), false, 'No.');
        expect(status(el)).toBe("Early wasn't saved. Open it again to finish.");
        await changeLateStart(el);
        await answer(el, 1, LATE_SAVED);
        expect(status(el)).toBe("Early wasn't saved. Open it again to finish.");
        await click(el, '[data-action="close-special"]');
        await click(el, '.day[data-date="2026-12-24"]');
        await click(el, '[data-change="s-early"]');
        expect(status(el)).not.toBe("Early wasn't saved. Open it again to finish.");
    });

    test('SETUP-42 SHOW-134 a special day refused while open, then closed, then another saved: the line says which wasn\'t saved', async () => {
        const el = render();
        await click(el, '.day[data-date="2026-12-24"]');
        await click(el, '[data-change="s-early"]');
        await type($(el, '[data-special="label"]'), 'Early');
        await answer(el, 0, center(), false, 'No.');
        expect(status(el)).toBe('');
        await click(el, '[data-action="close-special"]');
        expect(status(el)).toBe("Early wasn't saved. Open it again to finish.");
        await changeLateStart(el);
        await answer(el, 1, LATE_SAVED);
        expect(status(el)).toBe("Early wasn't saved. Open it again to finish.");
    });

    test('SETUP-42 SHOW-134 a special day saved while a closed editor\'s save still waits: "Saving…", then nothing', async () => {
        const el = render();
        await click(el, '.day[data-date="2026-12-24"]');
        await click(el, '[data-change="s-early"]');
        await type($(el, '[data-special="label"]'), 'Early');
        await click(el, '[data-action="close-special"]');
        await changeLateStart(el);
        await answer(el, 1, LATE_SAVED);
        expect(status(el)).toBe('Saving…');
        await answer(el, 0, withDay(LATE_SAVED, 's-early', { label: 'Early' }));
        expect(status(el)).toBe(''); // said by the frame's saved line (SHOW-134)
    });
});

describe('SETUP-42 SHOW-134 a new special day made after its editor closed, with a change kept after it', () => {
    test('SETUP-42 SHOW-134 "Your last change … isn\'t saved yet" is said, and goes once the day made is opened and saved', async () => {
        const el = render();
        await click(el, '.day[data-date="2026-12-08"]');
        await click(el, '[data-action="add-special"]');
        await type($(el, '[data-special="label"]'), 'Snow');
        await click(el, '[data-save="special"]');
        expect(sent(el)).toHaveLength(1);
        // Changed while the add waits, then closed: the change is kept for the day once made.
        await type($(el, '[data-special="label"]'), 'Snow day');
        await click(el, '[data-action="close-special"]');
        const made = center();
        made.center.specialDays.push({ id: 's-snow', date: '2026-12-08', label: 'Snow', closed: true, openTime: null, closeTime: null, roomIds: [] });
        await answer(el, 0, made);
        expect(status(el)).toBe("Your last change to Snow isn't saved yet. Open it again to finish.");
        await click(el, '[data-change="s-snow"]');
        expect($(el, '[data-special="label"]').value).toBe('Snow day');
        // Opened, the change kept goes to the day made; once saved, nothing is left unsaved.
        expect(sent(el)).toHaveLength(2);
        made.center.specialDays = made.center.specialDays.map((x) => (x.id === 's-snow' ? { ...x, label: 'Snow day' } : x));
        await answer(el, 1, made);
        expect(status(el)).toBe(''); // said by the frame's saved line (SHOW-134)
    });
});
