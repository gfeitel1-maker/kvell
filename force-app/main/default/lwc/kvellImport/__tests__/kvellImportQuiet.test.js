import { createElement } from 'lwc';
import KvellImport, { forgetHeldImports } from 'c/kvellImport';
import { utf8Encode } from 'c/kvellSheets';
import { draftsFor } from 'c/kvellMessages';
import { smallCenter, MONDAY } from '../../../../../../preview/testCenters';

// IMPORT-32: an import made while the center is being set up drafts no messages to teachers.
const settle = async () => {
    for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0));
};
const $ = (el, s) => el.shadowRoot.querySelector(s);
const $$ = (el, s) => [...el.shadowRoot.querySelectorAll(s)];
const empty = () => ({ center: { openTime: '07:00', closeTime: '18:00', openWeekdays: [1, 2, 3, 4, 5], specialDays: [] }, ageGroups: [], rooms: [], teachers: [], usualBlocks: [], absences: [], covers: [], messages: [] });

function render(data, firstSetup = false) {
    const el = createElement('c-kvell-import', { is: KvellImport });
    el.data = data;
    el.today = MONDAY;
    if (firstSetup) el.firstSetup = true;
    const sent = [];
    el.addEventListener('save', (e) => sent.push(e.detail.change));
    document.body.appendChild(el);
    return { el, sent };
}

async function choose(el, name, csv) {
    const input = $(el, 'input[type="file"]');
    Object.defineProperty(input, 'files', { value: [new File([utf8Encode(csv)], name)], configurable: true });
    input.dispatchEvent(new CustomEvent('change'));
    await settle();
}

afterEach(() => {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
    forgetHeldImports();
});

describe('IMPORT-32 a quiet first import', () => {
    test('IMPORT-32 from the first setup, every phase is marked first setup, the review and the report say no messages are drafted', async () => {
        const data = smallCenter();
        const { el, sent } = render(data, true);
        await choose(el, 'teachers.csv', 'Name,Role\nEli Newman,Assistant\n');
        expect($(el, '.messages-note').textContent).toBe('No messages are drafted to teachers for this import: Kvell is being set up, so there is nothing to tell them.');
        $(el, '[data-action="save"]').click();
        await settle();
        expect(sent).toHaveLength(1);
        expect(sent[0].firstSetup).toBe(true);
        el.data = { ...data, teachers: [...data.teachers, { id: 't-eli', name: 'Eli Newman', role: 'assistant', active: true }] };
        el.saved = { token: sent[0].token, ok: true };
        await settle();
        expect($$(el, '.messages-note').map((p) => p.textContent)).toEqual(['No messages are drafted to teachers for this import: Kvell is being set up, so there is nothing to tell them.']);
    });

    test('IMPORT-32 from Setup while the center has no rooms or no teachers it is quiet too; once it has both, imports draft as usual and say so', async () => {
        const first = render({ ...smallCenter(), teachers: [] });
        await choose(first.el, 'rooms.csv', 'Room,Age groups,Children\nRobins,Toddlers,8\n');
        first.el.shadowRoot.querySelector('[data-action="save"]').click();
        await settle();
        expect(first.sent[0].firstSetup).toBe(true);

        const later = render(smallCenter());
        await choose(later.el, 'rooms.csv', 'Room,Age groups,Children\nRobins,Toddlers,8\n');
        expect($(later.el, '.messages-note').textContent).toBe('Teachers whose day this import changes get a message drafted in To send, for you to check and send.');
        $(later.el, '[data-action="save"]').click();
        await settle();
        expect('firstSetup' in later.sent[0]).toBe(false);
        later.el.data = { ...smallCenter(), rooms: [...smallCenter().rooms, { id: 'r-rob', name: 'Robins', childCount: 8, active: true, ageGroupIds: ['tod'] }] };
        later.el.saved = { token: later.sent[0].token, ok: true };
        await settle();
        expect($(later.el, '.messages-note').textContent).toBe('Teachers whose day this import changes get a message drafted in To send, for you to check and send.');
    });

    test('IMPORT-32 MSG-1 a change marked first setup drafts nothing, though the same change otherwise would', () => {
        const before = smallCenter({ messages: [] });
        const block = { id: 'u9', teacherId: 't-cara', kind: 'room', roomId: 'r-pre', weekday: 1, start: '09:00', end: '10:00', effectiveFrom: MONDAY };
        const after = { ...before, usualBlocks: [...before.usualBlocks, block] };
        const change = { type: 'saveRecords', changes: [{ type: 'saveRecord', kind: 'usualBlock', record: block }] };
        expect(draftsFor({ before, after, change, today: MONDAY }).length).toBeGreaterThan(0);
        expect(draftsFor({ before, after, change: { ...change, firstSetup: true }, today: MONDAY })).toEqual([]);
        expect(draftsFor({ before: empty(), after: empty(), change: { ...change, firstSetup: true }, today: MONDAY })).toEqual([]);
    });
});
