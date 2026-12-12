import { createElement } from 'lwc';
import KvellTeachers from 'c/kvellTeachers';
import { smallCenter, MONDAY, PRIVATE_REASON } from 'kvell-test/testCenters';
import { flush, clearPage } from 'kvell-test/testSupport';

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
    const el = createElement('c-kvell-teachers', { is: KvellTeachers });
    el.data = data();
    el.today = MONDAY;
    document.body.appendChild(el);
    return el;
}
const $ = (el, s) => el.shadowRoot.querySelector(s);
const names = (el, part) => [...$(el, `[data-summary="${part}"]`).querySelectorAll('button')].map((b) => b.textContent);

afterEach(clearPage);

describe('SHOW-151 D151 Teachers: Add teacher heads the right column, then the teachers at a glance', () => {
    test('not placed, absent today with times but never why, no way to be messaged, the substitutes; a name opens that teacher', async () => {
        const el = render();
        expect($(el, '[data-panel="actions"] [data-action="add"]')).not.toBeNull();
        const summary = $(el, '[data-panel="summary"]');
        expect([names(el, 'unplaced'), names(el, 'absent'), names(el, 'unreachable')]).toEqual([['Cara Float'], ['Ben Sample'], ['Ana Example']]);
        expect(summary.textContent).toContain('1 substitute');
        expect(summary.textContent).not.toContain(PRIVATE_REASON);
        $(el, '[data-summary="absent"] button').click();
        await flush();
        expect([$(el, '[data-panel="summary"]'), $(el, '.kv-row[data-id="t-ben"]').getAttribute('aria-pressed')]).toEqual([null, 'true']);
    });
});
