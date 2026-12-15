import { createElement } from 'lwc';
import KvellImport, { forgetHeldImports } from 'c/kvellImport';
import { utf8Encode } from 'c/kvellSheets';
import { MONDAY } from 'kvell-test/testCenters';
import { settle, clearPage } from 'kvell-test/testSupport';
import { testHost } from 'kvell-test/testHost';

// A one-sheet roster (D153): read, asked about, reviewed and saved through the in-memory door.
const $ = (el, s) => el.shadowRoot.querySelector(s);
const $$ = (el, s) => [...el.shadowRoot.querySelectorAll(s)];
const text = (el) => el.shadowRoot.textContent.replace(/\s+/g, ' ');
const empty = () => ({ center: { openTime: '07:30', closeTime: '17:30', openWeekdays: [1, 2, 3, 4, 5], specialDays: [] }, ageGroups: [], rooms: [], teachers: [], usualBlocks: [], absences: [], covers: [], messages: [] });

function render() {
    const el = createElement('c-kvell-import', { is: KvellImport });
    el.today = MONDAY;
    document.body.appendChild(el);
    return el;
}

async function choose(el, name, csv) {
    const input = $(el, 'input[type="file"]');
    Object.defineProperty(input, 'files', { value: [new File([utf8Encode(csv)], name)], configurable: true });
    input.dispatchEvent(new CustomEvent('change'));
    await settle();
}

async function answer(el, question, value) {
    const box = $$(el, `[data-question="${question}"]`).find((x) => x.type !== 'radio' || x.value === value);
    if (box.type === 'radio') box.checked = true;
    else box.value = value;
    box.dispatchEvent(new CustomEvent('change'));
    await settle();
}

afterEach(() => {
    clearPage();
    forgetHeldImports();
});

describe('IMPORT-33 a roster through the import screen', () => {
    test('IMPORT-33 the import says a roster is read too, in the center\'s words', () => {
        const el = render();
        el.data = { ...empty(), words: { room: 'classroom', teacher: 'educator' } };
        return settle().then(() => {
            expect(text(el)).toContain("Or choose a roster: one sheet with each educator's name, role and classroom (days and times if you have them).");
        });
    });

    test('IMPORT-33 IMPORT-35 IMPORT-36 IMPORT-32 a roster into a new center: the missing room is asked (its children typed), unread columns named, then rooms, teachers and their weeks saved quietly', async () => {
        const el = render();
        const host = testHost(el, empty());
        await choose(el, 'roster.csv', 'Name,Role,Room,Shirt size\nEli Newman,Lead,Robins,M\nFay Rowe,Assistant,robins,S\nSam Sub,Substitute,,L\n');
        expect($$(el, '.unread').map((p) => p.textContent)).toEqual(['Not read on the sheet "roster": Shirt size.']);
        expect($(el, 'legend').textContent).toBe('"Robins" isn\'t one of your rooms. What is it?');
        expect($$(el, 'input[type="radio"]').map((r) => r.value)).toEqual(['new', 'skip']);
        await answer(el, 'roster-room:robins', 'new');
        // The new room's children are typed; what isn't a number is said, and Save waits.
        const box = $(el, 'input[data-question="roster-room-children:robins"]');
        // Named by the question itself, not a copy of it; the error is announced and described only while it is there.
        expect(box.hasAttribute('aria-label')).toBe(false);
        expect($(el, `[id="${box.getAttribute('aria-labelledby')}"]`).textContent).toBe('How many children are in "Robins"? A new room needs its number of children.');
        expect(box.hasAttribute('aria-describedby')).toBe(false);
        expect($(el, '.number [aria-live="polite"]')).not.toBeNull();
        await answer(el, 'roster-room-children:robins', 'twelve');
        expect($(el, '.number [aria-live="polite"] .kv-error').textContent).toBe('"twelve" isn\'t a number of children. Write a whole number from 0 to 9999.');
        const typed = $(el, 'input[data-question="roster-room-children:robins"]');
        expect(typed.getAttribute('aria-invalid')).toBe('true');
        expect($(el, `[id="${typed.getAttribute('aria-describedby')}"]`).textContent).toBe($(el, '.number .kv-error').textContent);
        expect($(el, '[data-action="save"]').getAttribute('aria-disabled')).toBe('true');
        await answer(el, 'roster-room-children:robins', '12');
        expect($(el, '.number .kv-error')).toBeNull();
        expect($(el, 'input[data-question="roster-room-children:robins"]').hasAttribute('aria-describedby')).toBe(false);
        expect($(el, '.questions-title').textContent).toBe('Questions · all answered');
        expect(text(el)).toContain('Row 2: add the room Robins, 12 children.');
        expect(text(el)).toContain("Row 3: add Fay Rowe's Monday to Friday, Robins 7:30 AM to 5:30 PM (the center's hours).");
        expect($(el, '.messages-note').textContent).toBe("Teachers won't be messaged about this import.");
        $(el, '[data-action="save"]').click();
        await host.settle();
        await settle();
        expect(host.sent.map((c) => [c.changes[0].kind, c.changes.length, c.firstSetup])).toEqual([['room', 1, true], ['teacher', 3, true], ['usualBlock', 10, true]]);
        const data = host.data();
        const robins = data.rooms.find((r) => r.name === 'Robins');
        expect(robins).toMatchObject({ childCount: 12, active: true });
        expect(data.teachers.map((t) => [t.name, t.role])).toEqual([['Eli Newman', 'lead'], ['Fay Rowe', 'assistant'], ['Sam Sub', 'substitute']]);
        expect(data.usualBlocks.every((b) => b.roomId === robins.id && b.start === '07:30' && b.end === '17:30')).toBe(true);
        expect(data.usualBlocks).toHaveLength(10);
        expect($(el, '.kv-status').textContent).toBe('Saved.');
    });
});
