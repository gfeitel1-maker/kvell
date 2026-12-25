// Two cards side by side (docs/engineering/access-one-person.md, D320), before anyone says they are one person. Invented names only.
import { createElement } from 'lwc';
import KvellOnePerson, { usualWeek } from 'c/kvellOnePerson';
import { NOBODY_YET } from 'c/kvellPersonDesk';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, resetPage, listen } from 'kvell-test/testSupport';

const ALL = [{ id: 'early', name: 'Early childhood' }, { id: 'camp', name: 'Camp' }, { id: 'pre', name: 'Preschool' }];
const week = (days, more = {}) => days.map((weekday) => ({ id: `w${weekday}`, teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday, start: '08:00', end: '12:00', ...more }));
function records(more = {}) {
    const base = smallCenter();
    return { ...base, teachers: base.teachers.map((t) => (t.id === 't-ana' ? { ...t, employeeNumber: '7', mobile: '555-0100', ...more } : t)), usualBlocks: week([1, 2, 3, 4, 5]) };
}
const theirs = () => records({ employeeNumber: '4471', role: 'assistant', mobile: '' });
const person = (more = {}) => ({ ...NOBODY_YET, job: 't-ana', jobs: [], other: { location: 'camp', reading: false, error: '', data: theirs(), today: MONDAY, now: '' }, comparing: { other: 't-ana', jobs: [] }, ...more });

async function render(held = person()) {
    const el = createElement('c-kvell-one-person', { is: KvellOnePerson });
    // The same made-up center in both, the other card's id its own.
    held.other.data.teachers = held.other.data.teachers.map((t) => (t.id === 't-ana' ? { ...t, id: 'c1' } : t));
    held.comparing.other = 'c1';
    Object.assign(el, { data: { ...records(), departments: { here: 'early', all: ALL } }, today: MONDAY, teacherId: 't-ana', person: held });
    const join = listen(el, 'join');
    const cancel = listen(el, 'cancel');
    document.body.appendChild(el);
    await flush();
    return { el, join, cancel };
}
const $ = (el, selector) => el.shadowRoot.querySelector(selector);
const $$ = (el, selector) => [...el.shadowRoot.querySelectorAll(selector)];

afterEach(() => resetPage());

describe('SHOW-852 two cards side by side', () => {
    test('SHOW-852 each says who, where, how to reach them, their ID number and usual week, and nothing says what matches', async () => {
        const { el } = await render();
        expect($$(el, '[data-card]').map((c) => [c.querySelector('h3').textContent, c.querySelector('p').textContent])).toEqual([['Ana Example', 'Early childhood · Lead'], ['Ana Example', 'Camp · Assistant']]);
        expect($$(el, '[data-card="t-ana"] .fact').map((f) => f.textContent)).toEqual(['Mobile555-0100', expect.stringMatching(/^Email/), 'ID number7', expect.stringMatching(/^Usual weekMon to Fri, /)]);
        expect($(el, '[data-card="c1"] [data-fact="mobile"]').textContent).toBe('None');
        expect(el.shadowRoot.textContent).not.toMatch(/match|same name|alike|likely/i);
        expect(el.shadowRoot.activeElement).toBe($(el, 'h2'));
        expect($(el, '[data-says]').textContent).toBe("From today, Dec 7, Early childhood and Camp each see Not available and the times when the other has them, or when they are out. They aren't told why or where. Days before today don't change. Apart from the ID number, both cards stay as they are.");
    });

    test('SHOW-852 no ID number is chosen beforehand, and none chosen, nothing can be sent', async () => {
        const { el, join } = await render();
        const yes = $(el, '[data-action="join"]');
        expect([$$(el, 'input').map((i) => i.checked), yes.disabled, $(el, '[data-hint]').textContent]).toEqual([[false, false], true, 'Choose an ID number first.']);
        $$(el, 'input')[1].dispatchEvent(new CustomEvent('change'));
        await flush();
        expect([yes.disabled, $(el, '[data-hint]').textContent]).toEqual([false, '']);
        yes.click();
        expect(join.mock.calls.map((c) => c[0].detail)).toEqual([{ keep: 'c1' }]);
    });

    test('SHOW-852 Cancel and Escape go back, never while it is being saved', async () => {
        const { el, cancel } = await render();
        $(el, '[data-action="cancel"]').click();
        $(el, 'section').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        expect(cancel).toHaveBeenCalledTimes(2);
        el.person = { ...el.person, sending: true };
        await flush();
        $(el, 'section').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        expect([cancel.mock.calls.length, $(el, '[data-hint]').textContent]).toEqual([2, 'Saving…']);
    });

    test('SHOW-853 a refusal is said in the door\'s words, and takes the focus', async () => {
        const { el } = await render();
        el.person = { ...el.person, answer: { did: 'join', ok: false, message: "These two can't be joined here. Nothing was saved." } };
        await flush();
        expect([$(el, '[role="alert"]').textContent, el.shadowRoot.activeElement]).toEqual(["These two can't be joined here. Nothing was saved.", $(el, '[data-refused]')]);
    });

    test('SHOW-852 with a third department among them, each card names where else they work', async () => {
        const { el } = await render(person({ comparing: { other: 'c1', jobs: [{ id: 'c1', location: 'camp' }, { id: 'p1', location: 'pre' }] } }));
        expect($(el, '[data-card="c1"] [data-fact="elsewhere"]').textContent).toBe('Preschool');
        expect($(el, '[data-says]').textContent).toMatch(/^From today, Dec 7, Early childhood, Camp and Preschool each see Not available and the times when another has them/);
    });

    test('SHOW-852 a usual week in a line: a run of days by its ends, others each named, and none', () => {
        const at = (blocks) => usualWeek({ ...records(), usualBlocks: blocks }, 't-ana', MONDAY);
        const room = at(week([1])).replace('Mon, ', '');
        expect(at(week([1, 2, 3, 4]))).toBe(`Mon to Thu, ${room}`);
        expect(at(week([1, 3, 5]))).toBe(`Mon, Wed and Fri, ${room}`);
        expect(at([])).toBe('None');
    });
});
