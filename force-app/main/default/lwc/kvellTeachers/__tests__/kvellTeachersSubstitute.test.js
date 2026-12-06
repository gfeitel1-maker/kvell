import { createElement } from 'lwc';
import KvellTeachers, { roleLabel } from 'c/kvellTeachers';
import { coverOptions } from 'c/coverageRules';
import { smallCenter, MONDAY } from '../../../../../../preview/testCenters';

// A substitute (TEACH-50): called in to cover, with no usual week. Every name is invented.
const SUB = { id: 't-sam', name: 'Sam Spare', role: 'substitute', active: true };

function render(data) {
    const el = createElement('c-kvell-teachers', { is: KvellTeachers });
    el.data = data;
    el.today = MONDAY;
    document.body.appendChild(el);
    return el;
}

const flush = () => Promise.resolve();
const $ = (el, selector) => el.shadowRoot.querySelector(selector);
const namesIn = (el, key) => [...(el.shadowRoot.querySelector(`[data-group="${key}"]`)?.querySelectorAll('.kv-row b') ?? [])].map((b) => b.textContent);

afterEach(() => {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

describe('TEACH-50 a substitute role beside lead, assistant and float', () => {
    test('active substitutes are listed as their own group, never as not placed, in the center\'s plural word', async () => {
        const el = render(smallCenter({ teachers: [...smallCenter().teachers, SUB, { ...SUB, id: 't-old', name: 'Old Spare', active: false }] }));
        await flush();
        expect(namesIn(el, 'substitutes')).toEqual(['Sam Spare']);
        expect(namesIn(el, 'unplaced')).toEqual(['Cara Float']); // a float on shift, never the substitute
        expect(namesIn(el, 'inactive')).toEqual(['Old Spare']);
        const head = $(el, '[data-group="substitutes"]');
        expect(head.getAttribute('aria-label')).toBe('Substitutes');
        expect(head.querySelector('.hint').textContent).toBe('Called in to cover, so no usual schedule is needed.');
        expect($(el, '.kv-row[data-id="t-sam"] .facts').textContent).toBe('No room · Substitute');
    });

    test('a center that renames substitutes sees its own words, and a substitute with a room block still groups as a substitute', async () => {
        const data = smallCenter({
            teachers: [...smallCenter().teachers, SUB],
            usualBlocks: [...smallCenter().usualBlocks, { id: 'b9', teacherId: 't-sam', kind: 'room', roomId: 'r-pre', weekday: 1, start: '09:00', end: '10:00' }],
            words: { substitute: 'relief teacher', substitutes: 'relief staff' }
        });
        const el = render(data);
        await flush();
        expect(namesIn(el, 'substitutes')).toEqual(['Sam Spare']);
        expect(namesIn(el, 'placed')).not.toContain('Sam Spare');
        expect($(el, '[data-group="substitutes"]').getAttribute('aria-label')).toBe('Relief staff');
        expect(roleLabel('substitute', data.words)).toBe('Relief teacher');
    });

    test('the editor offers Substitute as a role, and saves it', async () => {
        const el = render(smallCenter({ teachers: [...smallCenter().teachers, SUB] }));
        await flush();
        $(el, '.kv-row[data-id="t-sam"]').click();
        await flush();
        const options = [...el.shadowRoot.querySelectorAll('select[data-field="role"] option')].map((o) => [o.value, o.textContent]);
        expect(options).toEqual([['lead', 'Lead'], ['assistant', 'Assistant'], ['float', 'Float'], ['substitute', 'Substitute']]);
        const saved = jest.fn();
        el.addEventListener('save', saved);
        const name = $(el, 'input[data-field="name"]');
        name.value = 'Sam Spare-Two';
        name.dispatchEvent(new CustomEvent('change'));
        await flush();
        $(el, '[data-action="save"]').click();
        await flush();
        expect(saved.mock.calls[0][0].detail.change.record).toMatchObject({ id: 't-sam', role: 'substitute' });
    });
});

describe('TEACH-51 substitutes appear in Assign cover with their facts like everyone', () => {
    test('listed alphabetically among everyone, "not scheduled" when they have no usual week, never put first or suggested (D23, D36)', () => {
        const data = smallCenter({ teachers: [...smallCenter().teachers, { ...SUB, name: 'Bea Spare' }] });
        const options = coverOptions(data, MONDAY, 'r-pre', '09:00', '10:00');
        expect(options.map((o) => o.name)).toEqual(['Ana Example', 'Bea Spare', 'Ben Sample', 'Cara Float', 'Dov Test']);
        expect(options.find((o) => o.teacherId === 't-sam').facts).toEqual([{ status: 'notScheduled', start: '09:00', end: '10:00' }]);
    });
});
