import { createElement } from 'lwc';
import KvellLeave from 'c/kvellLeave';
import { forgetKept } from 'c/kvellDraft';
import { forgetOrphans, frameHeard } from 'c/kvellAutosave';
import { smallCenter, MONDAY } from '../../../../../../preview/testCenters';

// Every name and address here is invented. MONDAY is 2026-12-07; smallCenter's Toddlers needs both
// Ana and Ben (8 children at 1 to 4), and Pre-K needs Dov alone.
function data(overrides = {}) {
    const d = smallCenter();
    d.center = { ...d.center, absenceReasons: ['Sick'] };
    return { ...d, requests: [], range: { from: '2026-12-01', to: '2026-12-31' }, ...overrides };
}

function render(d = data()) {
    const el = createElement('c-kvell-leave', { is: KvellLeave });
    el.data = d;
    el.today = MONDAY;
    document.body.appendChild(el);
    return el;
}

const flush = () => Promise.resolve();
const $ = (el, sel) => el.shadowRoot.querySelector(sel);
const $$ = (el, sel) => [...el.shadowRoot.querySelectorAll(sel)];
const text = (node) => node.textContent.replace(/\s+/g, ' ').trim();
const saves = (el) => {
    const handler = jest.fn();
    el.addEventListener('save', handler);
    return () => handler.mock.calls.map((c) => c[0].detail.change);
};
async function click(el, sel) {
    $(el, sel).click();
    await flush();
}
/** Set a field as the admin does: Kvell's own fields (date, time and teacher: components) are typed into, in the box inside them, then left. */
async function setField(root, sel, value, type = 'change') {
    const host = root.querySelector(sel);
    const node = host.shadowRoot ? host.shadowRoot.querySelector('input') : host;
    if (node.type === 'checkbox') node.checked = value;
    else node.value = value;
    if (host.shadowRoot && type === 'change') node.dispatchEvent(new CustomEvent('input'));
    node.dispatchEvent(new CustomEvent(type));
    await flush();
}
/** The matches a teacher field (kvellTeacherPicker) lists, and one of them. */
const options = (root) => [...root.querySelectorAll('c-kvell-teacher-picker')].flatMap((p) => [...p.shadowRoot.querySelectorAll('[role="option"]')]);
const option = (root, sel) => options(root).find((o) => o.matches(sel));
async function record(el, teacherId, date = MONDAY) {
    await click(el, '[role="tab"][data-section="absences"]');
    await click(el, '[data-action="record"]');
    const form = $(el, '[data-panel="record"]');
    await setField(form, '[data-field="teacherId"]', '', 'input');
    option(form, `[data-id="${teacherId}"]`).click();
    await flush();
    await setField(form, '[data-field="date"]', date);
    // Recording is an action: only the press makes it (LEAVE-16).
    await click(el, '[data-action="save-absence"]');
}

afterEach(() => {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
    jest.restoreAllMocks();
    forgetKept();
    forgetOrphans();
});

describe('LEAVE-60 after recording an absence, Kvell says what it does to that day', () => {
    test('LEAVE-60 SHOW-134 the new absence saves once Record absence is pressed, says so once answered and counts the rooms under, with the way to Coverage; the editor stays on it', async () => {
        const el = render();
        const sent = saves(el);
        const opened = jest.fn();
        el.addEventListener('openday', opened);
        await record(el, 't-ben');
        expect([text($(el, '[data-status="record"]')), $(el, '[data-status="record"]').getAttribute('role'), $(el, '.note')]).toEqual(['Saving…', 'status', null]);
        // A press of Record absence meanwhile sends nothing more.
        await click(el, '[data-action="save-absence"]');
        expect(sent()).toHaveLength(1);
        // An answer to another change settles nothing.
        el.saved = { token: 'other', ok: true };
        await flush();
        expect($(el, '[data-panel="record"]')).not.toBeNull();
        // The records arrive with the absence, then the answer.
        el.data = data({ absences: [{ id: 'a-new', teacherId: 't-ben', date: MONDAY, start: null, end: null, reason: null }] });
        el.saved = { token: sent()[0].token, ok: true };
        await flush();
        await flush();
        expect(text($(el, '.note span'))).toBe('Saved: Ben Sample, Mon, Dec 7, whole day. 1 room is under on Mon, Dec 7.');
        expect([text($(el, '[data-panel="record"] .kv-panel-kind')), text($(el, '[data-status="record"]')), el.shadowRoot.activeElement === $(el, '.note')]).toEqual(['Change absence · Mon, Dec 7', 'Saved.', false]);
        expect(sent()).toHaveLength(1); // the Save pressed meanwhile changed nothing, so nothing more goes
        const link = $(el, '[data-action="openday"]');
        expect([link.className, text(link)]).toEqual(['kv-link kv-link_forward kv-focus', 'Open Mon, Dec 7 in Coverage']);
        link.click();
        expect(opened.mock.calls[0][0].detail).toEqual({ date: MONDAY });
    });

    test('LEAVE-60 several rooms under, none under, a closed day, and the center\'s words', async () => {
        const words = { room: 'classroom', rooms: 'classrooms', under: 'short' };
        const both = render(data({ words }));
        const sent = saves(both);
        await record(both, 't-dov');
        both.data = data({ words, absences: [{ id: 'x1', teacherId: 't-dov', date: MONDAY }, { id: 'x2', teacherId: 't-ana', date: MONDAY }] });
        both.saved = { token: sent()[0].token, ok: true };
        await flush();
        expect(text($(both, '.note span'))).toBe('Saved: Dov Test, Mon, Dec 7, whole day. 2 classrooms are short on Mon, Dec 7.');

        const fine = render();
        const fineSent = saves(fine);
        await record(fine, 't-cara');
        fine.data = data({ absences: [{ id: 'c1', teacherId: 't-cara', date: MONDAY }] });
        fine.saved = { token: fineSent()[0].token, ok: true };
        await flush();
        expect(text($(fine, '.note span'))).toBe('Saved: Cara Float, Mon, Dec 7, whole day. Every room is covered on Mon, Dec 7.');

        const closedData = data();
        closedData.center = { ...closedData.center, specialDays: [{ id: 's1', date: MONDAY, label: 'Snow day', closed: true, roomIds: [] }] };
        const closed = render(closedData);
        const closedSent = saves(closed);
        await record(closed, 't-cara');
        closed.data = { ...closedData, absences: [{ id: 'c1', teacherId: 't-cara', date: MONDAY }] };
        closed.saved = { token: closedSent()[0].token, ok: true };
        await flush();
        expect(text($(closed, '.note span'))).toBe('Saved: Cara Float, Mon, Dec 7, whole day. The center is closed on Mon, Dec 7.');
    });

    test('LEAVE-60 SHOW-134 a refusal keeps the form as typed, says it wasn\'t saved (Salesforce\'s words are the frame\'s), and Record absence tries again', async () => {
        const el = render();
        const sent = saves(el);
        await record(el, 't-ben');
        el.saved = { token: sent()[0].token, ok: false, error: 'Salesforce was busy.' };
        await flush();
        expect(text($(el, '[data-status="record"]'))).toBe("Ben Sample's absence on Mon, Dec 7 wasn't saved. What you typed is still here.");
        expect([$(el, '.note'), text(el.shadowRoot).includes('Salesforce was busy')]).toEqual([null, false]);
        const form = $(el, '[data-panel="record"]');
        expect([form.querySelector('[data-field="teacherId"]').dataset.chosen, text(form.querySelector('[data-note="held"]'))]).toEqual(['t-ben', 'Not saved yet']);
        await click(el, '[data-action="save-absence"]');
        expect(sent()).toHaveLength(2);
        el.saved = { token: sent()[1].token, ok: false };
        await flush();
        expect(text($(el, '[data-status="record"]'))).toBe("Ben Sample's absence on Mon, Dec 7 wasn't saved. What you typed is still here.");
    });

    test('LEAVE-16 SHOW-134 a new absence not recorded yet survives leaving the screen and coming back, and is never made until pressed', async () => {
        const el = render();
        const sent = saves(el);
        await click(el, '[role="tab"][data-section="absences"]');
        await click(el, '[data-action="record"]');
        let form = $(el, '[data-panel="record"]');
        await setField(form, 'input[data-field="wholeDay"]', false);
        await setField(form, '[data-field="start"]', '10:00');
        expect(sent()).toEqual([]);
        // The screen goes (another screen chosen) and comes back: what was typed is there.
        document.body.removeChild(el);
        const again = render();
        const againSent = saves(again);
        await click(again, '[role="tab"][data-section="absences"]');
        await click(again, '[data-action="record"]');
        form = $(again, '[data-panel="record"]');
        expect([form.querySelector('input[data-field="wholeDay"]').checked, form.querySelector('[data-field="start"]').value]).toEqual([false, '10:00']);
        // Never pressed, so nothing is marked wrong yet.
        expect(form.querySelector('[data-field="start"]').shadowRoot.querySelector('input').getAttribute('aria-invalid')).toBe('false');
        await setField(form, '[data-field="end"]', '11:00');
        await setField(form, '[data-field="teacherId"]', '', 'input');
        option(form, '[data-id="t-cara"]').click();
        await flush();
        expect(againSent()).toEqual([]);
        await click(again, '[data-action="save-absence"]');
        expect(againSent().map((c) => c.record)).toEqual([{ teacherId: 't-cara', date: MONDAY, start: '10:00', end: '11:00', reason: null }]);
    });
});

describe('SHOW-134 a change made while a new absence is being recorded is never lost', () => {
    const MADE = { id: 'a-new', teacherId: 't-ben', date: MONDAY, start: null, end: null, reason: null };
    async function pickReason(el, reason) {
        const select = $(el, '[data-panel="record"] select[data-field="reason"]');
        select.value = reason;
        select.dispatchEvent(new CustomEvent('change'));
        select.dispatchEvent(new CustomEvent('blur'));
        await flush();
    }
    const closeForm = () => (el) => click(el, '[data-panel="record"] [data-action="close-panel"]');

    test('SHOW-134 LEAVE-16 changed after the press and closed before the answer: once made, the change goes to the absence made, never a second absence', async () => {
        const el = render();
        const sent = saves(el);
        await record(el, 't-ben');
        await pickReason(el, 'Sick');
        expect(sent()).toHaveLength(1);
        await closeForm()(el);
        el.data = data({ absences: [MADE] });
        el.saved = { token: sent()[0].token, ok: true };
        await flush();
        await flush();
        expect(sent()).toHaveLength(2);
        expect(sent()[1]).toMatchObject({ type: 'saveRecord', kind: 'absence', record: { id: 'a-new', teacherId: 't-ben', date: MONDAY, reason: 'Sick' } });
        // Its answer is still said where the admin is.
        el.data = data({ absences: [{ ...MADE, reason: 'Sick' }] });
        el.saved = { token: sent()[1].token, ok: true };
        await flush();
        expect(text($(el, '.note span'))).toMatch(/^Changed: Ben Sample, Mon, Dec 7/);
        expect(sent()).toHaveLength(2);
    });

    test('SHOW-134 LEAVE-16 changed after the press and closed: refused, everything typed comes back in Record absence, made only by the press', async () => {
        const el = render();
        const sent = saves(el);
        await record(el, 't-ben');
        await pickReason(el, 'Sick');
        await closeForm()(el);
        el.saved = { token: sent()[0].token, ok: false, error: 'No.' };
        await flush();
        await click(el, '[data-action="record"]');
        const form = $(el, '[data-panel="record"]');
        expect([form.querySelector('[data-field="teacherId"]').dataset.chosen, form.querySelector('select[data-field="reason"]').value]).toEqual(['t-ben', 'Sick']);
        expect(sent()).toHaveLength(1);
        await click(el, '[data-action="save-absence"]');
        expect(sent()[1].record).toMatchObject({ teacherId: 't-ben', reason: 'Sick' });
        expect(sent()[1].record.id).toBeUndefined();
    });

    test('SHOW-134 LEAVE-16 Record absence opened again while the new one is still being made takes that save back: pressing again makes nothing twice', async () => {
        const el = render();
        const sent = saves(el);
        await record(el, 't-ben');
        await pickReason(el, 'Sick');
        await closeForm()(el);
        await click(el, '[data-action="record"]');
        const form = $(el, '[data-panel="record"]');
        expect([form.querySelector('select[data-field="reason"]').value, text($(el, '[data-status="record"]'))]).toEqual(['Sick', 'Saving…']);
        await click(el, '[data-action="save-absence"]');
        expect(sent()).toHaveLength(1);
        el.data = data({ absences: [MADE] });
        el.saved = { token: sent()[0].token, ok: true };
        await flush();
        await flush();
        expect(sent()).toHaveLength(2);
        expect(sent()[1].record).toMatchObject({ id: 'a-new', reason: 'Sick' });
    });
});

describe('SHOW-134 a new absence whose answer is late, refused or unknown is adopted once it appears', () => {
    const MADE = { id: 'a-new', teacherId: 't-ben', date: MONDAY, start: null, end: null, reason: null };
    const UNKNOWN = "Kvell can't tell whether that saved; check it, then Try again.";
    const heading = (el) => text($(el, '[data-panel="record"] h2'));

    test('SHOW-134 LEAVE-16 a slow Record absence answered late becomes its Change editor: no second absence', async () => {
        const el = render();
        const sent = saves(el);
        await record(el, 't-ben');
        expect(sent()).toHaveLength(1);
        // Records for other changes arrive first; then the records holding it, then its late answer.
        el.data = data();
        await flush();
        el.data = data({ absences: [MADE] });
        el.saved = { token: sent()[0].token, ok: true };
        await flush();
        await flush();
        expect($(el, '[data-action="save-absence"]')).toBeNull();
        expect(heading(el)).toBe('Ben Sample');
        expect(sent()).toHaveLength(1);
    });

    test('SHOW-134 LEAVE-16 an outcome that can\'t be told, then the absence appears on a reload: adopted, never offered to record again', async () => {
        const el = render();
        const sent = saves(el);
        await record(el, 't-ben');
        el.saved = { token: sent()[0].token, ok: false, error: UNKNOWN };
        await flush();
        expect($(el, '[data-action="save-absence"]')).not.toBeNull();
        // A later reload holds it after all.
        el.data = data({ absences: [MADE] });
        await flush();
        await flush();
        expect($(el, '[data-action="save-absence"]')).toBeNull();
        expect(heading(el)).toBe('Ben Sample');
        expect(sent()).toHaveLength(1);
        // Changes now go to it, as a change.
        const select = $(el, '[data-panel="record"] select[data-field="reason"]');
        select.value = 'Sick';
        select.dispatchEvent(new CustomEvent('change'));
        select.dispatchEvent(new CustomEvent('blur'));
        await flush();
        expect(sent()[1].record).toMatchObject({ id: 'a-new', reason: 'Sick' });
    });

    test('D93 LEAVE-16 Record absence refused clearly made nothing: an absence another admin records for that day is never adopted, nothing sent', async () => {
        const el = render();
        const sent = saves(el);
        await record(el, 't-ben');
        el.saved = { token: sent()[0].token, ok: false, error: 'Ben Sample is already absent then.' };
        await flush();
        el.data = data({ absences: [MADE] });
        await flush();
        await flush();
        expect($(el, '[data-action="save-absence"]')).not.toBeNull();
        expect(sent()).toHaveLength(1);
    });

    test('SHOW-134 LEAVE-16 refused, its form put away, then the absence appears: said, and Record absence starts afresh', async () => {
        const el = render();
        const sent = saves(el);
        await record(el, 't-ben');
        await click(el, '[data-panel="record"] [data-action="close-panel"]');
        el.saved = { token: sent()[0].token, ok: false, error: UNKNOWN };
        await flush();
        el.data = data({ absences: [MADE] });
        await flush();
        expect(text($(el, '.note span'))).toMatch(/^Ben Sample's absence on Mon, Dec 7 is recorded after all/);
        // Record absence starts afresh: it never offers that absence to record again.
        await click(el, '[data-action="record"]');
        expect($(el, '[data-panel="record"] [data-field="teacherId"]').dataset.chosen ?? '').toBe('');
        expect(sent()).toHaveLength(1);
    });
});

describe('SHOW-134 saves outlive the Time off screen; a new absence is never recorded twice', () => {
    const MADE = { id: 'a-new', teacherId: 't-ben', date: MONDAY, start: null, end: null, reason: null };
    async function pickReason(el, reason) {
        const select = $(el, '[data-panel="record"] select[data-field="reason"]');
        select.value = reason;
        select.dispatchEvent(new CustomEvent('change'));
        select.dispatchEvent(new CustomEvent('blur'));
        await flush();
    }
    async function openRecord(el) {
        await click(el, '[role="tab"][data-section="absences"]');
        await click(el, '[data-action="record"]');
    }

    test('SHOW-134 LEAVE-16 the screen goes while a new absence is being made, back before its answer: Record absence takes that save back, never a second absence', async () => {
        const el = render();
        const sent = saves(el);
        await record(el, 't-ben');
        await pickReason(el, 'Sick');
        document.body.removeChild(el);
        const back = render();
        const sentBack = saves(back);
        await openRecord(back);
        expect([$(back, '[data-panel="record"] select[data-field="reason"]').value, text($(back, '[data-status="record"]'))]).toEqual(['Sick', 'Saving…']);
        await click(back, '[data-action="save-absence"]');
        expect(sentBack()).toEqual([]);
        back.data = data({ absences: [MADE] });
        back.saved = { token: sent()[0].token, ok: true };
        await flush();
        await flush();
        expect(sentBack()).toEqual([expect.objectContaining({ type: 'saveRecord', kind: 'absence', record: expect.objectContaining({ id: 'a-new', reason: 'Sick' }) })]);
    });

    test('SHOW-134 LEAVE-16 the screen goes while a new absence is being made, the frame hears yes: back, the change goes to the absence made, never a second one', async () => {
        const el = render();
        const sent = saves(el);
        await record(el, 't-ben');
        await pickReason(el, 'Sick');
        document.body.removeChild(el);
        expect(frameHeard({ token: sent()[0].token, ok: true })).not.toBeNull();
        const back = render(data({ absences: [MADE] }));
        const sentBack = saves(back);
        await openRecord(back);
        // The absence made, opened: its own editor, not a fresh Record absence to press again.
        expect($(back, '[data-action="save-absence"]')).toBeNull();
        expect(sentBack().filter((c) => !c.record?.id)).toEqual([]);
        expect(sentBack()).toEqual([expect.objectContaining({ record: expect.objectContaining({ id: 'a-new', reason: 'Sick' }) })]);
    });

    test('SHOW-134 an absence\'s change refused while the screen was gone comes back refused: nothing sent on opening it', async () => {
        const el = render(data({ absences: [MADE] }));
        const sent = saves(el);
        await click(el, '[role="tab"][data-section="absences"]');
        $(el, 'tr[data-id="a-new"]').click();
        await flush();
        await pickReason(el, 'Sick');
        expect(sent()).toHaveLength(1);
        document.body.removeChild(el);
        frameHeard({ token: sent()[0].token, ok: false, error: 'No.' });
        const back = render(data({ absences: [MADE] }));
        const sentBack = saves(back);
        await click(back, '[role="tab"][data-section="absences"]');
        $(back, 'tr[data-id="a-new"]').click();
        await flush();
        expect([$(back, '[data-panel="record"] select[data-field="reason"]').value, sentBack(), Boolean($(back, '[data-panel="record"] [data-action="try-again"]'))]).toEqual(['Sick', [], true]);
    });
});

describe('LEAVE-61 Kvell\'s own address shown where requests are chosen and added', () => {
    test('LEAVE-61 with the address set in Setup, the note says to forward to it, shows it and copies it', async () => {
        const writeText = jest.fn(() => Promise.resolve());
        Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
        const d = data();
        d.center = { ...d.center, kvellEmail: ' kvell@requests.example.invalid ' };
        const el = render(d);
        expect(text($(el, '[data-note="not-built"]'))).toBe("Forward a teacher's email to Kvell's own address, below, and it arrives here as a new request. The teacher form isn't turned on yet.");
        expect(text($(el, '[data-note="address"] .address'))).toBe('kvell@requests.example.invalid');
        await click(el, '[data-action="copy-address"]');
        await flush();
        expect(writeText).toHaveBeenCalledWith('kvell@requests.example.invalid');
        expect(text($(el, '[data-note="address"] [role="status"]'))).toBe('Copied.');
        // Add request shows it too.
        await click(el, '[data-action="add"]');
        expect($$(el, '[data-note="address"]')).toHaveLength(1);
        expect(text($(el, '[data-panel="add"] [data-note="address"] .address'))).toBe('kvell@requests.example.invalid');
    });

    test('LEAVE-61 when the browser won\'t copy it says to select it; with no address the note says forwarding isn\'t set up, and no address shows', async () => {
        Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('no')) }, configurable: true });
        const d = data();
        d.center = { ...d.center, kvellEmail: 'kvell@requests.example.invalid' };
        const el = render(d);
        await click(el, '[data-action="copy-address"]');
        await flush();
        expect(text($(el, '[data-note="address"] [role="status"]'))).toBe("Couldn't copy here. Select the address and copy it.");
        const none = render(data());
        expect($(none, '[data-note="address"]')).toBeNull();
        expect(text($(none, '[data-note="not-built"]'))).toMatch(/^Forwarding emails to Kvell isn't set up yet/);
    });

    test('SHOW-134 an absence closed while it is being recorded is still answered: "Saved", or the form as typed back again', async () => {
        const el = render();
        const sent = saves(el);
        await record(el, 't-ben');
        await click(el, '[data-panel="record"] [data-action="close-panel"]');
        expect($(el, '[data-panel="record"]')).toBeNull();
        el.data = data({ absences: [{ id: 'a-new', teacherId: 't-ben', date: MONDAY, start: null, end: null, reason: null }] });
        el.saved = { token: sent()[0].token, ok: true };
        await flush();
        expect(text($(el, '.note span'))).toBe('Saved: Ben Sample, Mon, Dec 7, whole day. 1 room is under on Mon, Dec 7.');

        const no = render();
        const noSent = saves(no);
        await record(no, 't-cara');
        await click(no, '[data-panel="record"] [data-action="close-panel"]');
        no.saved = { token: noSent()[0].token, ok: false, error: 'Salesforce was busy.' };
        await flush();
        expect(text($(no, '.note span'))).toBe("Cara Float's absence on Mon, Dec 7 wasn't saved. What you typed is kept; open it again to finish.");
        await click(no, '[data-action="record"]');
        const form = $(no, '[data-panel="record"]');
        expect([form.querySelector('[data-field="teacherId"]').dataset.chosen, text(form.querySelector('[data-note="held"]'))]).toEqual(['t-cara', 'Not saved yet']);
        await click(no, '[data-action="save-absence"]');
        expect(noSent()).toHaveLength(2);
    });
});
