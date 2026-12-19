import KvellTeachers, { roleLabel } from 'c/kvellTeachers';
import { coverOptions, planDay } from 'kvell-test/testRules';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, clearPage, mount } from 'kvell-test/testSupport';

// A substitute (TEACH-50): called in to cover, with no usual week. Every name is invented.
const SUB = { id: 't-sam', name: 'Sam Spare', role: 'substitute', active: true };

function render(data) {
    return mount('c-kvell-teachers', KvellTeachers, { data, today: MONDAY });
}

const $ = (el, selector) => el.shadowRoot.querySelector(selector);
const namesIn = (el, key) => [...(el.shadowRoot.querySelector(`[data-group="${key}"]`)?.querySelectorAll('.kv-row b') ?? [])].map((b) => b.textContent);

afterEach(() => {
    clearPage();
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
        expect(head.querySelector('p')).toBeNull(); // the heading says it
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
        expect(options).toEqual([['lead', 'Lead'], ['assistant', 'Assistant'], ['float', 'Float'], ['substitute', 'Substitute'], ['admin', 'Admin']]);
        const saved = jest.fn();
        el.addEventListener('save', saved);
        const name = $(el, 'input[data-field="name"]');
        name.value = 'Sam Spare-Two';
        name.dispatchEvent(new CustomEvent('change'));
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

// TEACH-61 (D162, D163): an admin, put in a room when needed. Every name is invented.
const ADMIN = { id: 't-ida', name: 'Ida Office', role: 'admin', active: true };

describe('TEACH-61 an admin role beside the others, with no usual week, counted toward ratio while in a room', () => {
    test('active admins are their own group, never "not placed", in the center\'s plural word; the role is renamable', async () => {
        const data = smallCenter({ teachers: [...smallCenter().teachers, ADMIN], words: { admin: 'director', admins: 'directors' } });
        const el = render(data);
        await flush();
        expect(namesIn(el, 'admins')).toEqual(['Ida Office']);
        expect(namesIn(el, 'unplaced')).not.toContain('Ida Office');
        expect($(el, '[data-group="admins"]').getAttribute('aria-label')).toBe('Directors');
        expect($(el, '.kv-row[data-id="t-ida"] .facts').textContent).toBe('No room · Director');
        expect(roleLabel('admin', {})).toBe('Admin');
    });

    test('shown in Assign cover with their facts like everyone, never put first; in a room they count toward ratio like anyone', () => {
        const data = smallCenter({ teachers: [...smallCenter().teachers, ADMIN] });
        const options = coverOptions(data, MONDAY, 'r-pre', '09:00', '10:00');
        expect(options.map((o) => o.name)).toContain('Ida Office');
        expect(options.find((o) => o.teacherId === 't-ida').facts).toEqual([{ status: 'notScheduled', start: '09:00', end: '10:00' }]);
        const before = planDay(data, MONDAY).rooms.find((r) => r.roomId === 'r-pre');
        const covered = { ...data, covers: [...(data.covers ?? []), { id: 'c-ida', teacherId: 't-ida', roomId: 'r-pre', date: MONDAY, start: '09:00', end: '10:00' }] };
        const after = planDay(covered, MONDAY).rooms.find((r) => r.roomId === 'r-pre');
        const at9 = (room) => room.staffing.find((i) => i.start <= '09:00' && i.end > '09:00').have;
        expect(at9(after)).toBe(at9(before) + 1);
    });
});

describe('TEACH-660 the role under the name on a teacher\'s card', () => {
    test('each reads their role in the center\'s words: "Admin", "Substitute", "Float", "Lead" (D211; no "Teacher" or status)', async () => {
        const data = smallCenter({ teachers: [...smallCenter().teachers, ADMIN, SUB] });
        const kindOf = async (words, id) => {
            const el = render({ ...data, words });
            await flush();
            $(el, `.kv-row[data-id="${id}"]`).click();
            await flush();
            return $(el, '.kv-panel-kind').textContent;
        };
        expect(await kindOf(undefined, 't-ida')).toBe('Admin');
        expect(await kindOf({ admin: 'director' }, 't-ida')).toBe('Director');
        expect(await kindOf(undefined, 't-sam')).toBe('Substitute');
        expect(await kindOf(undefined, 't-cara')).toBe('Float');
        expect(await kindOf(undefined, 't-ana')).toBe('Lead');
    });
});
