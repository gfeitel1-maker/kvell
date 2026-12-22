// "Erase this person" (D282, D291). Every name here is invented.
import KvellErasePerson, { inTheWay, nameLeft, sameName } from 'c/kvellErasePerson';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, clearPage, mount } from 'kvell-test/testSupport';

const $ = (el, s) => el.shadowRoot.querySelector(s);
const $$ = (el, s) => [...el.shadowRoot.querySelectorAll(s)];
// Erin Leftwood left: inactive, nothing planned from today on.
const ERIN = { id: 't-erin', name: 'Erin Leftwood', role: 'assistant', active: false };
const center = (more = {}) => {
    const data = smallCenter();
    return { ...data, teachers: [...data.teachers, ERIN], requests: [], meetings: [], dayChanges: [], canErase: true, ...more };
};
let sent;
const render = (props = {}) => {
    const el = mount('c-kvell-erase-person', KvellErasePerson, { data: center(), teacherId: 't-erin', today: MONDAY, ...props });
    sent = [];
    el.addEventListener('erase', (e) => sent.push(e.detail.change));
    return el;
};
const type = async (el, text) => {
    const field = $(el, '[data-field="erase-name"]');
    field.value = text;
    field.dispatchEvent(new CustomEvent('input'));
    await flush();
};
const open = async (el) => {
    $(el, '[data-action="erase"]').click();
    await flush();
};

afterEach(() => {
    clearPage();
});

describe('TEACH-668 what stands in the way of erasing, in the door\'s words', () => {
    test('TEACH-668 HIST-25 someone still active is told to be made inactive first, and nothing is offered', () => {
        const el = render({ teacherId: 't-dov', data: center({ usualBlocks: [] }) });
        expect($$(el, '[data-in-the-way]').map((p) => p.textContent)).toEqual(['Dov Test is still active. Make them inactive first.']);
        expect($(el, '[data-action="erase"]')).toBeNull();
    });

    test('TEACH-668 HIST-25 an "inactive from" day still to come counts as active; one passed does not', () => {
        const data = smallCenter();
        expect(inTheWay({ ...data, usualBlocks: [] }, { id: 'x', name: 'Fay Later', active: true, inactiveFrom: '2026-12-08' }, MONDAY)).toEqual(['Fay Later is still active. Make them inactive first.']);
        expect(inTheWay({ ...data, usualBlocks: [] }, { id: 'x', name: 'Fay Later', active: true, inactiveFrom: MONDAY }, MONDAY)).toEqual([]);
    });

    test('TEACH-668 HIST-25 what is planned from today on, each kind counted, in the door\'s order', () => {
        const data = center({
            covers: [
                { id: 'c1', teacherId: 't-erin', roomId: 'r-tod', date: MONDAY, start: '09:00', end: '10:00' },
                { id: 'c2', teacherId: 't-ana', roomId: 'r-tod', date: '2026-12-08', start: '09:00', end: '10:00', standsInFor: 't-erin' },
                { id: 'c-old', teacherId: 't-erin', roomId: 'r-tod', date: '2026-12-04', start: '09:00', end: '10:00' }
            ],
            usualBlocks: [
                { id: 'ub-ended', teacherId: 't-erin', kind: 'room', roomId: 'r-tod', weekday: 1, start: '07:00', end: '12:00', effectiveUntil: '2026-12-06' },
                { id: 'ub-on', teacherId: 't-erin', kind: 'room', roomId: 'r-tod', weekday: 2, start: '07:00', end: '12:00', effectiveUntil: MONDAY }
            ],
            requests: [{ id: 'q1', teacherId: 't-erin', status: 'new' }, { id: 'q2', teacherId: 't-erin', status: 'accepted' }],
            meetings: [{ id: 'm1', teacherId: 't-erin', weekday: 3, start: '13:00', end: '14:00' }],
            dayChanges: [{ id: 'd1', teacherId: 't-erin', date: '2026-12-09' }, { id: 'd2', teacherId: 't-erin', date: '2026-12-10' }]
        });
        const el = render({ data });
        expect($$(el, '[data-in-the-way]').map((p) => p.textContent)).toEqual([
            'Erin Leftwood still has 2 covers from today on, a usual schedule block, an open time-off request, a meeting place and 2 one-day changes. Take those off first.'
        ]);
        expect($(el, '[data-action="erase"]')).toBeNull();
        expect(inTheWay(center({ usualBlocks: [{ id: 'u', teacherId: 't-erin', weekday: 1 }] }), ERIN, MONDAY)).toEqual(['Erin Leftwood still has a usual schedule block. Take those off first.']);
    });

    test('TEACH-668 someone erased is said to be so, with nothing to press', () => {
        const el = render({ data: center({ teachers: [...smallCenter().teachers, { id: 't-erin', name: 'Former teacher', active: false, erased: true }] }) });
        expect($(el, '[data-erased]').textContent).toBe("This person's details were erased.");
        expect($(el, '[data-action="erase"]')).toBeNull();
        expect($(el, '[data-in-the-way]')).toBeNull();
    });
});

describe('TEACH-669 the warning, the name typed, and one erasure sent', () => {
    test('TEACH-669 the warning says what goes, what stays, what Kvell can\'t reach, that it can\'t be undone, and the hours first', async () => {
        const el = render();
        await open(el);
        const ask = $(el, '.kv-ask');
        expect(ask.getAttribute('aria-label')).toBe('Erase this person');
        expect($(el, '[data-part="goes"]').textContent).toBe("Erasing takes away Erin Leftwood's name, email, mobile and ID number, the reasons for their time out, what they wrote in requests and the messages to them, and their name in the history, messages and notes.");
        expect($(el, '[data-part="stays"]').textContent).toBe('Their schedule, covers and time out dates stay, so past weeks and ratios still add up, shown as "Former teacher".');
        expect($(el, '[data-part="unreached"]').textContent).toBe("Kvell can't reach Kvell files, spreadsheets and pages already downloaded or printed, which bring the person back when opened, messages already sent, or the copies its host keeps for a while (backups kept by whoever runs Kvell).");
        expect($(el, '[data-part="undone"]').textContent).toBe("This can't be undone.");
        expect($(el, '[data-part="hours"]').textContent).toBe('Keep whatever your center must keep for payroll first.');
        expect($(el, '[data-part="name-left"]')).toBeNull();
        expect(el.shadowRoot.activeElement).toBe($(el, '[data-field="erase-name"]'));
        const payroll = render({ data: center({ center: { ...smallCenter().center, payrollHours: true } }) });
        await open(payroll);
        expect($(payroll, '[data-part="hours"]').textContent).toBe('Download the hours for payroll first (Time off, Hours), in case they must be kept.');
    });

    test('TEACH-669 HIST-30 another teacher here with the same full name is warned of before going on', async () => {
        const data = center({ teachers: [...smallCenter().teachers, ERIN, { id: 't-erin2', name: ' erin   LEFTWOOD', active: true }] });
        const el = render({ data });
        await open(el);
        expect($(el, '[data-part="name-left"]').textContent).toBe("Another teacher here has the same name, so it will be left in other people's messages and notes.");
        expect($(el, '[data-part="name-left"]').className).toBe('kv-warning');
    });

    test('TEACH-669 HIST-30 a name of one word is warned of in its own sentence', async () => {
        const one = { id: 't-erin', name: 'Erin', active: false };
        const el = render({ data: center({ teachers: [...smallCenter().teachers, one] }) });
        await open(el);
        expect($(el, '[data-part="name-left"]').textContent).toBe("This name is one word, so it will be left in other people's messages and notes.");
        expect(nameLeft(center(), ERIN)).toBe('');
    });

    test('TEACH-669 the button stays unavailable until the name typed matches, ignoring letter case and extra spaces', async () => {
        const el = render();
        await open(el);
        const yes = $(el, '[data-action="erase-yes"]');
        expect(yes.textContent).toBe("Erase Erin Leftwood's details");
        expect(yes.disabled).toBe(true);
        await type(el, 'Erin Leftwoo');
        expect(yes.disabled).toBe(true);
        yes.click();
        expect(sent).toEqual([]);
        await type(el, '  erin   LEFTWOOD ');
        expect(yes.disabled).toBe(false);
        expect(sameName('Ana Examples', 'Ana Example')).toBe(false);
    });

    test('TEACH-669 HIST-25 pressed twice it is sent once, with a token, saying "Erasing…"; only its own answer settles it', async () => {
        const el = render();
        await open(el);
        await type(el, 'erin leftwood');
        const yes = $(el, '[data-action="erase-yes"]');
        yes.click();
        yes.click();
        $(el, '[data-field="erase-name"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
        await flush();
        expect(sent).toEqual([{ type: 'erase', teacherId: 't-erin', name: 'erin leftwood', token: expect.stringMatching(/^erase-\d+$/) }]);
        expect($(el, '[data-erase-status]').textContent).toBe('Erasing…');
        expect(yes.disabled).toBe(true);
        expect($(el, '[data-action="erase-keep"]').disabled).toBe(true);
        el.saved = { token: 'another', ok: true, said: 'Changed Ana Example.' };
        await flush();
        expect($(el, '[data-erase-status]').textContent).toBe('Erasing…');
        el.saved = { token: sent[0].token, ok: true, error: null, said: "Erased a person's details." };
        await flush();
        expect($(el, '[data-erase-status]').textContent).toBe("Erased a person's details.");
        expect($(el, '.kv-ask')).toBeNull();
    });

    test('TEACH-669 a refusal is said in the door\'s words, and leaves the question as it was to try again', async () => {
        const el = render();
        await open(el);
        await type(el, 'Erin Leftwood');
        $(el, '[data-action="erase-yes"]').click();
        el.saved = { token: sent[0].token, ok: false, error: 'Erin Leftwood still has a cover from today on. Take those off first. Nothing was erased.', said: null };
        await flush();
        expect($(el, '[data-erase-status]').textContent).toBe('Erin Leftwood still has a cover from today on. Take those off first. Nothing was erased.');
        expect($(el, '.kv-ask')).not.toBeNull();
        expect($(el, '[data-action="erase-yes"]').disabled).toBe(false);
    });

    test('TEACH-669 Keep and Escape send nothing and give focus back to "Erase this person"', async () => {
        const el = render();
        for (const keep of [() => $(el, '[data-action="erase-keep"]').click(), () => $(el, '.kv-ask').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))]) {
            await open(el);
            await type(el, 'Erin Leftwood');
            keep();
            await flush();
            expect($(el, '.kv-ask')).toBeNull();
            expect(el.shadowRoot.activeElement).toBe($(el, '[data-action="erase"]'));
        }
        expect(sent).toEqual([]);
    });
});
