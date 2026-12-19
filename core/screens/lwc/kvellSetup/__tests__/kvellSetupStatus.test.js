/*
 * Setup's one status line while several saves are out: a section, a special day's editor, the saves
 * of editors since closed, and removals. In one editor session (kvellEditorSession), "Saved." never
 * stands while a save waits ("Saving…") or one isn't saved and isn't dealt with (its words), until it
 * is opened again (SHOW-134). Every name here is invented.
 */
import { createElement } from 'lwc';
import KvellSetup from 'c/kvellSetup';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, resetPage } from 'kvell-test/testSupport';
import { typeInto } from 'kvell-test/fieldDriver';

function center(fields = {}) {
    const data = smallCenter();
    data.center = {
        ...data.center,
        id: 'ctr',
        name: 'Maple Street Early Learning',
        timeZone: 'America/New_York',
        absenceReasons: ['Sick', 'Vacation', 'Training'],
        specialDays: [
            { id: 's-new', date: '2026-12-18', label: 'Staff training', closed: false, openTime: null, closeTime: '13:00', roomIds: ['r-pre'] },
            { id: 's-mid', date: MONDAY, label: 'Late start', closed: false, openTime: '09:00', closeTime: null, roomIds: [] }
        ],
        ...fields
    };
    return data;
}

const sentOf = new WeakMap();
function render(data = center()) {
    const el = createElement('c-kvell-setup', { is: KvellSetup });
    el.data = data;
    el.today = MONDAY;
    sentOf.set(el, []);
    el.addEventListener('save', (e) => sentOf.get(el).push(e.detail.change));
    document.body.appendChild(el);
    return el;
}
const sent = (el) => sentOf.get(el);
const roots = (el) => [el.shadowRoot, ...[...el.shadowRoot.querySelectorAll('c-kvell-special-day-editor, c-kvell-message-wording')].map((e) => e.shadowRoot)];
const $ = (el, s) => roots(el).map((r) => r.querySelector(s)).find(Boolean) ?? null;
const status = (el) => $(el, '[role="status"]').textContent;
async function click(el, s) {
    $(el, s).click();
    await flush();
}
/** A section opened, as its tab in the frame's top bar opens it (D226). */
async function open(el, section) {
    el.openSection(section);
    await flush();
}
/** A box typed in and left: the change is finished (SHOW-134). */
async function typeAndLeave(input, value) {
    await typeInto(input, value);
    input.dispatchEvent(new CustomEvent('change'));
    await flush();
}
/** The answer to the `i`th change sent, the records as they are then. */
async function answer(el, i, data, ok = true) {
    el.data = data;
    el.saved = { token: sent(el)[i].token, ok, error: ok ? null : 'Salesforce said no.' };
    await flush();
}
/** Staff training's name changed in its editor: sent. */
async function changeStaffTraining(el) {
    await open(el, 'special');
    await click(el, '[data-edit="s-new"]');
    await typeAndLeave($(el, '[data-special="label"]'), 'Staff day');
}
/** The center's name changed: sent; answered yes with the records holding it. */
async function saveCenterName(el, i, data) {
    await open(el, 'center');
    await typeAndLeave($(el, '[data-field="name"]'), 'Maple Street');
    expect(sent(el)).toHaveLength(i + 1);
    await answer(el, i, { ...data, center: { ...data.center, name: 'Maple Street' } });
}

afterEach(() => {
    resetPage();
});

describe('SHOW-134 Setup\'s status line while several saves are out', () => {
    test('SETUP-7 SHOW-134 a special day\'s save refused after its editor closed, then the center saved: the refusal stays until it is opened again', async () => {
        const el = render();
        await changeStaffTraining(el);
        await click(el, '[data-action="close-special"]');
        await answer(el, 0, center(), false);
        expect(status(el)).toBe("Staff day wasn't saved. Open it again to finish.");
        await saveCenterName(el, 1, center());
        expect(status(el)).toBe("Staff day wasn't saved. Open it again to finish.");
        await open(el, 'special');
        await click(el, '[data-edit="s-new"]');
        expect(status(el)).not.toBe("Staff day wasn't saved. Open it again to finish.");
    });

    test('SETUP-7 SHOW-134 a special day refused while open, then closed, then the center saved: the line says which wasn\'t saved', async () => {
        const el = render();
        await changeStaffTraining(el);
        await answer(el, 0, center(), false);
        expect(status(el)).toBe("Staff day wasn't saved.");
        await click(el, '[data-action="close-special"]');
        expect(status(el)).toBe("Staff day wasn't saved. Open it again to finish.");
        await saveCenterName(el, 1, center());
        expect(status(el)).toBe("Staff day wasn't saved. Open it again to finish.");
    });

    test('SETUP-7 SHOW-134 the center saved while a removal still waits: "Saving…"', async () => {
        const el = render();
        await open(el, 'special');
        await click(el, '[data-remove="s-mid"]');
        await click(el, '[data-confirm="s-mid"]');
        await saveCenterName(el, 1, center());
        expect(status(el)).toBe('Saving…');
    });

    test('SETUP-7 SHOW-134 the center saved while a closed editor\'s save still waits: "Saving…"', async () => {
        const el = render();
        await changeStaffTraining(el);
        await click(el, '[data-action="close-special"]');
        await saveCenterName(el, 1, center());
        expect(status(el)).toBe('Saving…');
    });
});

describe('SETUP-7 SHOW-134 every section on the one line: words, reasons, messages', () => {
    const withCenter = (data, fields) => ({ ...data, center: { ...data.center, ...fields } });

    test('SETUP-7 SHOW-134 the words refused, then the center saved: the line names the words until they are saved', async () => {
        const el = render();
        await open(el, 'words');
        await typeAndLeave($(el, '[data-key="room"]'), 'classroom');
        await answer(el, 0, center(), false);
        expect(status(el)).toBe("The list of words wasn't saved.");
        await saveCenterName(el, 1, center());
        expect(status(el)).toBe("The list of words wasn't saved.");
        await open(el, 'words');
        await click(el, '[data-action="try-again"]');
        expect(sent(el)).toHaveLength(3);
        const both = withCenter(center(), { name: 'Maple Street' });
        both.words = { room: 'classroom' };
        await answer(el, 2, both);
        expect(status(el)).toBe('Saved.');
    });

    test('SETUP-7 SHOW-134 a reason added waits while the center is saved: "Saving…", then "Saved."; a removal refused is named', async () => {
        const el = render();
        await open(el, 'reasons');
        await typeInto($(el, '.new-reason'), 'Appointment');
        await click(el, '[data-action="add-reason"]');
        expect(sent(el)).toHaveLength(1);
        await saveCenterName(el, 1, center());
        expect(status(el)).toBe('Saving…');
        const added = withCenter(center({ name: 'Maple Street' }), { absenceReasons: ['Sick', 'Vacation', 'Training', 'Appointment'] });
        await answer(el, 0, added);
        expect(status(el)).toBe('Saved.');
        await open(el, 'reasons');
        // D226: a reason is removed from its side panel, opened from its row.
        await click(el, '[data-reason="reason-0"]');
        await click(el, '[data-remove-reason="reason-0"]');
        await click(el, '[data-confirm-reason="reason-0"]');
        expect(sent(el)).toHaveLength(3);
        await answer(el, 2, added, false);
        expect(status(el)).toBe("The list of reasons wasn't saved.");
        await open(el, 'center');
        await typeAndLeave($(el, '[data-field="name"]'), 'Maple Street School');
        await answer(el, 3, withCenter(added, { name: 'Maple Street School' }));
        expect(status(el)).toBe("The list of reasons wasn't saved.");
    });

    test('SETUP-7 SHOW-134 the message settings refused, then the center saved: the line names them', async () => {
        const el = render();
        await open(el, 'channels');
        const copy = $(el, '[data-channel="copy"]');
        copy.checked = true;
        copy.dispatchEvent(new CustomEvent('change'));
        await flush();
        expect(sent(el)).toHaveLength(1);
        await answer(el, 0, center(), false);
        expect(status(el)).toBe("The list of message settings wasn't saved.");
        await saveCenterName(el, 1, center());
        expect(status(el)).toBe("The list of message settings wasn't saved.");
    });

    test('SETUP-7 SHOW-134 a refused section changed again to something that can\'t be saved: another save coming back doesn\'t say "Saved."', async () => {
        const el = render();
        await open(el, 'center');
        await typeAndLeave($(el, '[data-field="name"]'), 'Maple Street');
        await answer(el, 0, center(), false);
        expect(status(el)).toBe("The center wasn't saved.");
        await typeAndLeave($(el, '[data-field="name"]'), '');
        await open(el, 'words');
        await typeAndLeave($(el, '[data-key="room"]'), 'classroom');
        const words = center();
        words.words = { room: 'classroom' };
        await answer(el, sent(el).length - 1, words);
        expect(status(el)).toBe('Not saved yet');
    });
});

describe('SETUP-7 SHOW-134 a new special day made after its editor closed, with a change kept after it', () => {
    test('SETUP-7 SHOW-134 "Your last change … isn\'t saved yet" is said, and goes once the day made is opened and saved', async () => {
        const el = render();
        await open(el, 'special');
        await click(el, '.add-special');
        await typeInto($(el, '[data-special="label"]'), 'Snow');
        await typeInto($(el, '[data-special="date"]'), '2026-12-21');
        el.shadowRoot.querySelector('c-kvell-special-day-editor').dispatchEvent(new CustomEvent('finish', { detail: { focus: true, byHand: true } }));
        await flush();
        expect(sent(el)).toHaveLength(1);
        await typeAndLeave($(el, '[data-special="label"]'), 'Snow day');
        await click(el, '[data-action="close-special"]');
        const made = center();
        made.center.specialDays.push({ ...sent(el)[0].record, id: 's-snow' });
        await answer(el, 0, made);
        expect(status(el)).toBe("Your last change to Snow isn't saved yet. Open it again to finish.");
        await click(el, '[data-edit="s-snow"]');
        expect($(el, '[data-special="label"]').value).toBe('Snow day');
        expect(sent(el)).toHaveLength(2);
        made.center.specialDays = made.center.specialDays.map((x) => (x.id === 's-snow' ? { ...x, label: 'Snow day' } : x));
        await answer(el, 1, made);
        expect(status(el)).toBe('Saved.');
    });
});

