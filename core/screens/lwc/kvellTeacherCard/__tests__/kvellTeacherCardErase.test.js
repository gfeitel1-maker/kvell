import { createElement } from 'lwc';
import KvellTeacherCard from 'c/kvellTeacherCard';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, resetPage } from 'kvell-test/testSupport';

// "Erase this person" on a teacher's card (D282, D291). Invented names only.
const ERIN = { id: 't-erin', name: 'Erin Leftwood', role: 'assistant', active: false, employeeNumber: '14' };
const FORMER = { id: 't-erin', name: 'Former teacher', role: 'assistant', active: false, erased: true, employeeNumber: null };
const center = (more = {}) => {
    const data = smallCenter();
    return { ...data, teachers: [...data.teachers, ERIN], requests: [], meetings: [], dayChanges: [], ...more };
};

function render(data) {
    const el = createElement('c-kvell-teacher-card', { is: KvellTeacherCard });
    el.data = data;
    el.today = MONDAY;
    el.focusBack = jest.fn(() => null);
    document.body.appendChild(el);
    return el;
}
const $ = (el, s) => el.shadowRoot.querySelector(s);
const sections = (el) => [...el.shadowRoot.querySelectorAll('[data-panel="details"] > section')].map((s) => s.getAttribute('aria-label'));

afterEach(() => {
    resetPage();
});

describe('TEACH-668 the card ends with "Erase this person", only for someone who may erase, on an inactive person\'s card', () => {
    test('TEACH-668 D282 on an active teacher\'s card it is not there at all, nor while their "inactive from" day is still to come', async () => {
        for (const who of [{ id: 't-erin', name: 'Erin Leftwood', role: 'assistant' }, { id: 't-erin', name: 'Erin Leftwood', role: 'assistant', active: true, inactiveFrom: '2026-12-08' }]) {
            const el = render(center({ canErase: true, teachers: [...smallCenter().teachers, who] }));
            el.open('t-erin');
            await flush();
            expect($(el, '[data-fold-section="erase"]')).toBeNull();
            expect($(el, 'c-kvell-erase-person')).toBeNull();
            resetPage();
        }
    });

    test('TEACH-668 HIST-25 inactive from a day on or before today counts, as the door counts it', async () => {
        const el = render(center({ canErase: true, teachers: [...smallCenter().teachers, { ...ERIN, active: true, inactiveFrom: MONDAY }] }));
        el.open('t-erin');
        await flush();
        expect(sections(el).at(-1)).toBe('Erase this person');
    });

    test('TEACH-668 an inactive person with something still planned is told what is in the way', async () => {
        const el = render(center({ canErase: true, usualBlocks: [...smallCenter().usualBlocks, { id: 'ub-erin', teacherId: 't-erin', kind: 'room', roomId: 'r-tod', weekday: 2, start: '07:00', end: '12:00' }] }));
        el.open('t-erin');
        await flush();
        $(el, '[data-fold="erase"]').click();
        await flush();
        const section = $(el, 'c-kvell-erase-person');
        expect([...section.shadowRoot.querySelectorAll('[data-in-the-way]')].map((p) => p.textContent)).toEqual(['Erin Leftwood still has a usual schedule block. Take those off first.']);
        expect(section.shadowRoot.querySelector('[data-action="erase"]')).toBeNull();
    });

    test('TEACH-668 ACCESS-52 without canErase the section is not there at all', async () => {
        for (const canErase of [undefined, false]) {
            const el = render(center({ canErase }));
            el.open('t-erin');
            await flush();
            expect($(el, '[data-fold-section="erase"]')).toBeNull();
            expect($(el, 'c-kvell-erase-person')).toBeNull();
            resetPage();
        }
    });

    test('TEACH-668 D224 for an access manager it is the last section, folded as the others are', async () => {
        const el = render(center({ canErase: true }));
        el.open('t-erin');
        await flush();
        expect(sections(el).at(-1)).toBe('Erase this person');
        const head = $(el, '[data-fold="erase"]');
        expect(head.textContent).toBe('Erase this person');
        expect(head.getAttribute('aria-expanded')).toBe('false');
        expect($(el, '[data-fold-section="erase"] .kv-fold-body').hidden).toBe(true);
        head.click();
        await flush();
        expect($(el, '[data-fold-section="erase"] .kv-fold-body').hidden).toBe(false);
        expect($(el, 'c-kvell-erase-person').teacherId).toBe('t-erin');
    });

    test('TEACH-668 not on a new teacher\'s card', async () => {
        const el = render(center({ canErase: true }));
        el.add();
        await flush();
        expect($(el, '[data-fold-section="erase"]')).toBeNull();
    });
});

describe('TEACH-669 the erasure goes as one change, and its answer comes back to it', () => {
    test('TEACH-669 HIST-25 the section\'s erasure is sent by the card as a change with its token, and its answer handed back', async () => {
        const el = render(center({ canErase: true }));
        const saves = [];
        el.addEventListener('save', (e) => saves.push(e.detail.change));
        el.open('t-erin');
        await flush();
        const section = $(el, 'c-kvell-erase-person');
        section.dispatchEvent(new CustomEvent('erase', { detail: { change: { type: 'erase', teacherId: 't-erin', name: 'Erin Leftwood', token: 'erase-9' } } }));
        expect(saves).toEqual([{ type: 'erase', teacherId: 't-erin', name: 'Erin Leftwood', token: 'erase-9' }]);
        el.saved = { token: 'erase-9', ok: true, error: null, said: "Erased a person's details." };
        await flush();
        expect(section.saved).toEqual({ token: 'erase-9', ok: true, error: null, said: "Erased a person's details." });
    });
});

describe('TEACH-670 once erased, the card reads "Former teacher" with nothing that edits them', () => {
    test('TEACH-670 TEACH-4 TEACH-59 TEACH-667 no Schedule, Contact, Role or Erase, so no name, Active or ID number box; one line says so', async () => {
        const el = render(center({ canErase: true, teachers: [...smallCenter().teachers, FORMER] }));
        el.open('t-erin');
        await flush();
        expect($(el, '[data-editor-title]').textContent).toBe('Former teacher');
        expect($(el, '[data-erased]').textContent).toBe("This person's details were erased.");
        expect(el.shadowRoot.querySelectorAll('[data-erased]').length).toBe(1);
        expect(sections(el)).toEqual(['Week']);
        for (const field of ['name', 'role', 'employeeNumber', 'email', 'mobile', 'active', 'qualifiedLead']) expect($(el, `[data-field="${field}"]`)).toBeNull();
        expect($(el, '[data-action="add-block"]')).toBeNull();
    });

    test('TEACH-670 for someone who may not erase, only Week is left', async () => {
        const el = render(center({ teachers: [...smallCenter().teachers, FORMER] }));
        el.open('t-erin');
        await flush();
        expect(sections(el)).toEqual(['Week']);
    });

    test('TEACH-670 HIST-29 the erasure arriving while their card is open takes its fields away, and nothing is sent', async () => {
        const el = render(center({ canErase: true }));
        const saves = [];
        el.addEventListener('save', (e) => saves.push(e.detail.change));
        el.open('t-erin');
        await flush();
        expect($(el, '[data-field="employeeNumber"]')).not.toBeNull();
        el.data = center({ canErase: true, teachers: [...smallCenter().teachers, FORMER] });
        await flush();
        expect($(el, '[data-editor-title]').textContent).toBe('Former teacher');
        expect($(el, '[data-field="employeeNumber"]')).toBeNull();
        expect(saves).toEqual([]);
        // Erased elsewhere: said, but the focus stays where it was.
        expect(el.shadowRoot.activeElement).not.toBe($(el, '[data-erased]'));
    });

    test('TEACH-670 erased here: the section goes, one line under "Former teacher" says so with what more the door said, and takes the focus', async () => {
        const el = render(center({ canErase: true }));
        el.addEventListener('save', () => {});
        el.open('t-erin');
        await flush();
        $(el, '[data-fold="erase"]').click();
        await flush();
        $(el, 'c-kvell-erase-person').dispatchEvent(new CustomEvent('erase', { detail: { change: { type: 'erase', teacherId: 't-erin', name: 'Erin Leftwood', token: 'erase-7' } } }));
        el.data = center({ canErase: true, teachers: [...smallCenter().teachers, FORMER] });
        el.saved = { token: 'erase-7', ok: true, error: null, said: "Erased a person's details. Their name was left in messages, notes and history lines: another teacher here had the same name." };
        await flush();
        expect($(el, '[data-fold-section="erase"]')).toBeNull();
        const line = $(el, '[data-erased]');
        expect(line.textContent).toBe("This person's details were erased. Their name was left in messages, notes and history lines: another teacher here had the same name.");
        expect(line.getAttribute('tabindex')).toBe('-1');
        expect(el.shadowRoot.activeElement).toBe(line);
        expect(el.shadowRoot.textContent).not.toContain("Erased a person's details");
    });
});
