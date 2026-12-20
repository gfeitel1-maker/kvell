import { createElement } from 'lwc';
import KvellTeachers from 'c/kvellTeachers';
import { smallCenter, MONDAY, PRIVATE_REASON } from 'kvell-test/testCenters';
import { flush, clearPage, withCard, watchBar } from 'kvell-test/testSupport';

// Ben out 9 to 11 for a private reason; Cara floats in no room, Eli is a substitute; Ana has no email while the center emails. Invented names only.
const data = () => {
    const base = smallCenter();
    return {
        ...base,
        center: { ...base.center, channels: ['email', 'copy'], defaultChannel: 'email' },
        teachers: [...base.teachers.map((t) => ({ ...t, email: t.id === 't-ana' ? '' : `${t.id}@example.invalid` })), { id: 't-eli', name: 'Eli Spare', role: 'substitute', active: true, email: 'eli@example.invalid' }],
        absences: [{ id: 'a1', teacherId: 't-ben', date: MONDAY, start: '09:00', end: '11:00', reason: PRIVATE_REASON }]
    };
};

function render() {
    const el = watchBar(createElement('c-kvell-teachers', { is: KvellTeachers }));
    el.data = data();
    el.today = MONDAY;
    document.body.appendChild(el);
    return el;
}
const $ = (el, s) => withCard(el).$(s);
const names = (el, part) => [...$(el, `[data-summary="${part}"]`).querySelectorAll('button')].map((b) => b.textContent);

afterEach(clearPage);

describe('SHOW-151 SHOW-158 D218 Teachers: Add teacher in the top bar; the side panel holds only what is fixed there', () => {
    test('not placed and no way to be messaged, each part only when it holds someone; never who is absent or the substitutes (D155); a name opens that teacher', async () => {
        const el = render();
        expect([el.barSaid.actions.map((a) => a.key), $(el, '[data-panel="actions"]')]).toEqual([['add'], null]);
        const summary = $(el, '[data-panel="summary"]');
        expect([summary.querySelector('h2').textContent, [...summary.querySelectorAll('[data-summary]')].map((u) => u.dataset.summary)]).toEqual(['Needs you', ['unplaced', 'unreachable']]);
        expect([names(el, 'unplaced'), names(el, 'unreachable')]).toEqual([['Cara Float'], ['Ana Example']]);
        expect(summary.textContent).not.toMatch(/substitute|absent|Ben Sample/i);
        expect(summary.textContent).not.toContain(PRIVATE_REASON);
        $(el, '[data-summary="unreachable"] button').click();
        await flush();
        expect([$(el, '[data-panel="summary"]'), $(el, '.kv-row[data-id="t-ana"]').getAttribute('aria-pressed')]).toEqual([null, 'true']);
    });

    test('a room with no lead is listed, without a link, while the center asks for a lead; with nothing to fix there is no card', () => {
        const lead = smallCenter({ center: { ...smallCenter().center, leadRequired: true } });
        lead.usualBlocks = lead.usualBlocks.filter((b) => b.teacherId !== 't-ana');
        lead.teachers = lead.teachers.filter((t) => t.id !== 't-cara');
        const el = createElement('c-kvell-teachers', { is: KvellTeachers });
        Object.assign(el, { data: lead, today: MONDAY });
        document.body.appendChild(el);
        const part = $(el, '[data-summary="nolead"]');
        expect([part.querySelectorAll('button').length, part.querySelectorAll('li').length > 0]).toEqual([0, true]);
        const fine = createElement('c-kvell-teachers', { is: KvellTeachers });
        const none = smallCenter();
        Object.assign(fine, { data: { ...none, teachers: none.teachers.filter((t) => t.id !== 't-cara') }, today: MONDAY });
        document.body.appendChild(fine);
        expect($(fine, '[data-panel="summary"]')).toBeNull();
    });
});
