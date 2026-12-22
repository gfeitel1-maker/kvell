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

describe('TEACH-668 the card ends with "Erase this person", only for someone who may erase', () => {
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

    test('TEACH-668 D224 for an overseer it is the last section, folded as the others are', async () => {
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
    test('TEACH-670 TEACH-4 TEACH-59 TEACH-667 no Schedule, Contact or Role, so no name, Active or ID number box', async () => {
        const el = render(center({ canErase: true, teachers: [...smallCenter().teachers, FORMER] }));
        el.open('t-erin');
        await flush();
        expect($(el, '[data-editor-title]').textContent).toBe('Former teacher');
        expect(sections(el)).toEqual(['Week', 'Erase this person']);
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
    });
});
