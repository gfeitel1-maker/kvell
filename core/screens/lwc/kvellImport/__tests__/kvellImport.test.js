import { createElement } from 'lwc';
import KvellImport, { forgetHeldImports } from 'c/kvellImport';
import { writeWorkbook, utf8Encode } from 'c/kvellSheets';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { settle, clearPage } from 'kvell-test/testSupport';
import { testHost } from 'kvell-test/testHost';
import { forgetKept, showDraftsOf } from 'c/kvellDraft';

const AGE = [{ header: 'Age group' }, { header: 'Children per teacher' }];
const ROOMS = [{ header: 'Room' }, { header: 'Age groups' }, { header: 'Children' }];
const TEACHERS = [{ header: 'Name' }, { header: 'Role' }];
const WEEK = [{ header: 'Teacher' }, { header: 'Days' }, { header: 'What' }, { header: 'Room' }, { header: 'Starts' }, { header: 'Ends' }];

/** A filled workbook as Kvell's own writer makes one (stored, so no unzipping is needed here). */
function workbook() {
    return writeWorkbook([
        { name: 'Age groups', columns: AGE, rows: [['Twos', 6]] },
        { name: 'Rooms', columns: ROOMS, rows: [['Robins', 'Twos', 12], ['Toddlers', 'Toddlers', 9]] },
        { name: 'Teachers', columns: TEACHERS, rows: [['Eli Newman', 'Asst']] },
        { name: 'Usual week', columns: WEEK, rows: [['Eli Newman', 'Mon-Fri', 'Room', 'Robins', { time: '08:00' }, { time: '12:00' }]] }
    ]);
}

const $ = (el, s) => el.shadowRoot.querySelector(s);
const $$ = (el, s) => [...el.shadowRoot.querySelectorAll(s)];
const text = (el) => el.shadowRoot.textContent.replace(/\s+/g, ' ');

function render(data = smallCenter()) {
    const el = createElement('c-kvell-import', { is: KvellImport });
    el.data = data;
    el.today = MONDAY;
    const sent = [];
    el.addEventListener('save', (e) => sent.push(e.detail.change));
    document.body.appendChild(el);
    return { el, sent };
}

async function choose(el, files) {
    const input = $(el, 'input[type="file"]');
    Object.defineProperty(input, 'files', { value: files.map(([name, bytes]) => new File([bytes], name)), configurable: true });
    input.dispatchEvent(new CustomEvent('change'));
    await settle();
}

function answer(el, value) {
    const radio = $$(el, 'input[type="radio"]').find((r) => r.value === value);
    radio.checked = true;
    radio.dispatchEvent(new CustomEvent('change'));
    return settle();
}

afterEach(() => {
    clearPage();
    forgetHeldImports();
    forgetKept();
    jest.restoreAllMocks();
});

describe('IMPORT-4 the template downloads from the import', () => {
    test('IMPORT-4 "Download the template" saves an .xlsx Kvell writes there and then', async () => {
        const clicked = [];
        jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click() {
            clicked.push({ href: this.href, download: this.download });
        });
        const { el } = render();
        $(el, '[data-action="template"]').click();
        await settle();
        expect(clicked).toHaveLength(1);
        expect(clicked[0].download).toBe('Kvell import template.xlsx');
        expect(clicked[0].href).toMatch(/^data:application\/vnd\.openxmlformats-officedocument\.spreadsheetml\.sheet;base64,UEsDB/);
        expect($(el, '.kv-status').textContent).toBe('The template is downloading.');
        expect(text(el)).toContain('Fill in the template, then choose it here. You can review everything before it saves.');
    });
});

describe('IMPORT-2 a file Kvell can\'t read', () => {
    test('IMPORT-2 is refused in words, and the import stays ready for another file', async () => {
        const { el } = render();
        const choose1 = jest.fn();
        $(el, 'input[type="file"]').click = choose1;
        $(el, '[data-action="choose"]').click();
        expect(choose1).toHaveBeenCalled();
        await choose(el, [['Rooms.pdf', utf8Encode('%PDF')], ['Broken.xlsx', new Uint8Array([0x50, 0x4b, 0, 0])]]);
        expect($$(el, '.file-error').map((p) => p.textContent)).toEqual([
            "Rooms.pdf: Save this file as .xlsx or .csv and try again.",
            "Broken.xlsx: This workbook couldn't be read. Try saving it again in Excel as .xlsx."
        ]);
        expect(el.shadowRoot.activeElement).toBe($(el, '.file-error'));
        expect($(el, '[data-action="choose"]')).not.toBeNull();
        expect(el.isStillSaving()).toBe(false);
    });

    test('IMPORT-2 a file that breaks the reader some other way says so plainly', async () => {
        const { el } = render();
        jest.spyOn(window, 'FileReader').mockImplementation(function Reader() {
            this.readAsArrayBuffer = () => setTimeout(() => this.onerror());
        });
        await choose(el, [['Odd.csv', utf8Encode('a')]]);
        expect($(el, '.file-error').textContent).toBe("Odd.csv couldn't be read. Try saving it again in Excel.");
    });

    test('IMPORT-2 choosing nothing does nothing', async () => {
        const { el } = render();
        await choose(el, []);
        expect($(el, '[data-action="choose"]')).not.toBeNull();
        expect($(el, '.kv-status').textContent).toBe('');
    });
});

describe('IMPORT-8 what the file will do, before anything saves', () => {
    test('IMPORT-8 each sheet lists what it adds, changes and leaves, with problems by row; Choose another file drops it all', async () => {
        const { el, sent } = render();
        await choose(el, [['center.xlsx', workbook()]]);
        expect($(el, '.review-title').textContent).toBe('Review center.xlsx');
        expect(el.shadowRoot.activeElement).toBe($(el, '.review-title'));
        expect($(el, '.kv-status').textContent).toBe('Read center.xlsx. Nothing is saved yet.');
        expect($$(el, '.sheet h4').map((h) => h.textContent)).toEqual(['Age groups', 'Rooms', 'Teachers', 'Usual week']);
        const rooms = $$(el, '.sheet')[1];
        expect(rooms.querySelector('.kv-label').textContent).toBe('1 to add · 1 to change · 0 already the same · 0 problems');
        expect([...rooms.querySelectorAll('li')].map((li) => li.textContent)).toEqual(['Row 3: Toddlers: children from 8 to 9.', 'Row 2: add Robins, Twos, 12 children.']);
        expect(text(el)).toContain("Only what's listed here will change.");
        expect(el.isStillSaving()).toBe(false);
        $(el, '[data-action="start-over"]').click();
        await settle();
        expect($(el, '.kv-status').textContent).toBe('Nothing was saved.');
        expect(el.shadowRoot.activeElement).toBe($(el, '[data-action="choose"]'));
        expect(sent).toEqual([]);
        expect(el.isStillSaving()).toBe(false);
    });

    test('IMPORT-8 a long list shows its first rows and "Show all"; sheets Kvell doesn\'t read are named; a file with none of its sheets says so', async () => {
        const many = Array.from({ length: 10 }, (x, i) => [`Teacher ${i + 1}`, 'Lead']);
        const book = writeWorkbook([{ name: 'Teachers', columns: TEACHERS, rows: many }, { name: 'Notes', columns: [{ header: 'Remember' }], rows: [['x']] }]);
        const { el } = render();
        await choose(el, [['staff.xlsx', book]]);
        expect($$(el, '.sheet li')).toHaveLength(8);
        expect(text(el)).toContain('Skipped the sheet "Notes" in staff.xlsx.');
        expect(text(el)).toContain('10 to add.');
        $(el, '[data-list]').click();
        await settle();
        expect($$(el, '.sheet li')).toHaveLength(10);
        $(el, '[data-action="start-over"]').click();
        await settle();
        await choose(el, [['notes.csv', utf8Encode('Remember\nmilk\n')]]);
        expect(text(el)).toContain('Nothing to import in notes.csv. Please copy your rows into the template.');
        expect($(el, '[data-action="save"]').getAttribute('aria-disabled')).toBe('true');
        expect($(el, '.save-hint').textContent).toBe('There is nothing to add or change.');
        $(el, '[data-action="save"]').click();
        await settle();
        expect($(el, '.kv-status').textContent).toBe('There is nothing to add or change.');
    });

    test('IMPORT-8 several files read together each name their file', async () => {
        const { el } = render();
        await choose(el, [['rooms.csv', utf8Encode('Room,Children\nRobins,4\n')], ['teachers.csv', utf8Encode('Name,Role\nEli Newman,Lead\n')]]);
        expect($$(el, '.sheet .kv-label').filter((s) => s.textContent.startsWith('From')).map((s) => s.textContent)).toEqual(['From the sheet "rooms" in rooms.csv', 'From the sheet "teachers" in teachers.csv']);
        expect(text(el)).toContain('2 to add, 1 problem.');
    });
});

describe('IMPORT-9 the questions are answered on the screen before Save', () => {
    test('IMPORT-9 Save waits for every answer, saying why; an answer is kept for the rest of the import and can change', async () => {
        const { el } = render();
        await choose(el, [['center.xlsx', workbook()]]);
        expect($(el, '.questions-title').textContent).toBe('Questions · 1 to answer');
        expect($(el, 'legend').textContent).toBe('What role is "Asst"?');
        expect($(el, 'fieldset .kv-label').textContent).toBe('Teachers, row 2');
        expect($(el, '[data-action="save"]').getAttribute('aria-disabled')).toBe('true');
        expect($(el, '.save-hint').textContent).toBe("Answer the question above first.");
        expect(text(el)).toContain('Row 2 waits for an answer above.');
        await answer(el, 'assistant');
        expect($(el, '.questions-title').textContent).toBe('Questions · all answered');
        expect($(el, 'fieldset .kv-label').textContent).toBe('Teachers, row 2');
        expect($(el, '[data-action="save"]').getAttribute('aria-disabled')).toBeNull();
        expect($(el, '.save-hint').textContent).toBe('Not saved yet');
        await answer(el, 'float');
        expect(text(el)).toContain('Row 2: add Eli Newman, float.');
    });

    test('IMPORT-9 two questions say how many wait', async () => {
        const { el } = render();
        await choose(el, [['week.csv', utf8Encode('Teacher,Days,Room,Starts,Ends\nAna Example,Tue,Toddlers,7:30,3:00 PM\nAna Example,Wed,Toddlers,8:00,3:00 PM\n')]]);
        expect($(el, '.save-hint').textContent).toBe("Answer the 2 questions above first.");
    });
});

describe('IMPORT-11 saving in order, a phase at a time', () => {
    test('IMPORT-11 IMPORT-12 each phase goes with its own token after the answer to the one before, and the report says what saved', async () => {
        const { el, sent } = render();
        // Salesforce stood in for by the in-memory door; each phase is answered when the test says.
        const host = testHost(el, smallCenter(), { late: true });
        const imported = jest.fn();
        el.addEventListener('imported', imported);
        await choose(el, [['center.xlsx', workbook()]]);
        await answer(el, 'assistant');
        $(el, '[data-action="save"]').click();
        await settle();
        expect(sent.map((c) => [c.type, c.changes.map((x) => x.kind)])).toEqual([['saveRecords', ['ageGroup']]]);
        expect(sent[0].changes[0]).toEqual({ type: 'saveRecord', kind: 'ageGroup', record: { name: 'Twos', childrenPerTeacher: 6, napChildrenPerTeacher: null }, from: { file: 'center.xlsx', sheet: 'Age groups', row: 2 } });
        expect(text(el)).toContain('Saving the import');
        expect($$(el, '.progress li').map((li) => li.textContent.replace(/\s+/g, ' '))).toEqual(['Age groups: Saving…', 'Rooms and their age groups: Waiting', 'Teachers: Waiting', 'Usual schedule blocks: Waiting']);
        expect($(el, '.kv-status').textContent).toBe('Saving age groups (1 of 4)…');
        expect(el.isStillSaving()).toBe(true);
        // An answer to another token settles nothing.
        el.saved = { token: 'other', ok: true };
        await settle();
        expect(sent).toHaveLength(1);
        await host.answer();
        const twos = host.data().ageGroups.find((g) => g.name === 'Twos').id;
        expect(sent[1].changes.map((c) => c.record)).toEqual([
            { name: 'Robins', childCount: 12, displayOrder: 3, active: true, napStart: null, napEnd: null, ageGroupIds: [twos] },
            { id: 'r-tod', childCount: 9, ageGroupIds: ['tod'] }
        ]);
        expect(sent[1].token).not.toBe(sent[0].token);
        await host.answer();
        const robins = host.data().rooms.find((r) => r.name === 'Robins').id;
        expect(sent[2].changes.map((c) => c.record)).toEqual([{ name: 'Eli Newman', active: true, qualifiedLead: false, role: 'assistant' }]);
        await host.answer();
        const eli = host.data().teachers.find((t) => t.name === 'Eli Newman').id;
        expect(sent[3].changes).toHaveLength(5);
        expect(sent[3].changes[0]).toEqual({ type: 'saveRecord', kind: 'usualBlock', record: { teacherId: eli, kind: 'room', roomId: robins, weekday: 1, start: '08:00', end: '12:00', effectiveFrom: MONDAY, effectiveUntil: null }, from: { file: 'center.xlsx', sheet: 'Usual week', row: 2 } });
        await host.answer();
        // What the door holds now is what the file gave.
        expect(host.data().usualBlocks.filter((b) => b.teacherId === eli)).toHaveLength(5);
        expect($(el, '.kv-status').textContent).toBe('Saved.');
        expect(el.shadowRoot.activeElement).toBe($(el, '.report-title'));
        expect($$(el, '.review').map((b) => [...b.querySelectorAll('h4, li')].map((n) => n.textContent).join(' '))).toEqual([
            'Age groups Saved 1, from row 2.',
            'Rooms and their age groups Saved 2, from rows 2, 3.',
            'Teachers Saved 1, from row 2.',
            'Usual schedule blocks Saved 5, from row 2.'
        ]);
        expect($(el, '.intro')).toBeNull();
        expect(imported).toHaveBeenCalledTimes(1);
        expect([el.data, el.saved.token]).toEqual([host.data(), sent[3].token]);
        expect(el.isStillSaving()).toBe(false);
        $(el, '[data-action="again"]').click();
        await settle();
        expect($(el, '[data-action="choose"]')).not.toBeNull();
        expect($(el, '.kv-status').textContent).toBe('');
    });

    const bigWorkbook = (n) => writeWorkbook([{ name: 'Teachers', columns: TEACHERS, rows: Array.from({ length: n }, (_, i) => [`Pat Number${i + 1}`, 'Asst']) }]);

    test('IMPORT-11 IMPORT-15 a file bigger than Salesforce takes at once goes in parts, in order, and each is kept in the history with its rows', async () => {
        const { el, sent } = render();
        const host = testHost(el, smallCenter(), { late: true });
        await choose(el, [['big.xlsx', bigWorkbook(95)]]);
        await answer(el, 'assistant');
        $(el, '[data-action="save"]').click();
        await settle();
        expect(sent).toHaveLength(1);
        for (let i = 0; i < 3; i++) await host.answer();  
        expect(sent.map((c) => c.changes.length)).toEqual([40, 40, 15]);
        expect(new Set(sent.map((c) => c.token)).size).toBe(3);
        expect(sent.flatMap((c) => c.changes.map((x) => x.record.name))).toEqual(Array.from({ length: 95 }, (_, i) => `Pat Number${i + 1}`));
        expect(host.data().teachers).toHaveLength(99);
        expect($(el, '.kv-status').textContent).toBe('Saved.');
        expect(host.door.history.map((h) => h.from)).toEqual(['Teachers in big.xlsx, rows 2 to 41', 'Teachers in big.xlsx, rows 42 to 81', 'Teachers in big.xlsx, rows 82 to 96']);
        // Each record keeps its own row.
        expect(host.door.history[1].records[0].from).toBe('Teachers in big.xlsx, row 42');
    });

    test('IMPORT-11 IMPORT-12 a teacher\'s new blocks and old ones are never parted, so an import stopped part way double-books nobody and the same file finishes it', async () => {
        // Ten teachers with a Monday to Friday week; the file gives each a different one.
        const held = smallCenter();
        held.teachers = Array.from({ length: 10 }, (_, i) => ({ id: `t${i}`, name: `Pat Number${i}`, role: 'assistant', active: true }));
        held.usualBlocks = held.teachers.flatMap((t) => [1, 2, 3, 4, 5].map((weekday) => ({ id: `${t.id}-${weekday}`, teacherId: t.id, kind: 'room', roomId: 'r-tod', weekday, start: '07:00', end: '15:00' })));
        const file = () => writeWorkbook([{ name: 'Usual week', columns: WEEK, rows: held.teachers.map((t) => [t.name, 'Mon-Fri', 'Room', 'Toddlers', { time: '09:00' }, { time: '17:00' }]) }]);
        const weekOf = (data, id) => data.usualBlocks.filter((b) => b.teacherId === id && !b.effectiveUntil).length;
        const start = async (el) => {
            await choose(el, [['week.xlsx', file()]]);
            for (const radio of $$(el, 'input[type="radio"][value="replace"]')) {
                radio.checked = true;
                radio.dispatchEvent(new CustomEvent('change'));
                await settle();
            }
            $(el, '[data-action="save"]').click();
            await settle();
        };
        const { el, sent } = render(held);
        const host = testHost(el, held, { late: true });
        await start(el);
        host.refuseNext('Salesforce is busy.'); // the first part has saved; the second is refused
        await host.answer();
        await host.answer();
        expect(sent.map((c) => c.changes.length)).toEqual([40, 40]);
        expect(sent[0].changes.some((c) => 'together' in c)).toBe(false);
        expect(host.data().teachers.map((t) => weekOf(host.data(), t.id))).toEqual(Array(10).fill(5));
        const starting = (at) => host.data().usualBlocks.filter((b) => !b.effectiveUntil && b.start === at).length;
        expect([starting('09:00'), starting('07:00')]).toEqual([20, 30]);
        // The same file again asks about the six teachers left, and finishes them.
        $(el, '[data-action="again"]').click();
        await settle();
        await start(el);
        await host.answer();
        await host.answer();
        expect($(el, '.kv-status').textContent).toBe('Saved.');
        expect([starting('09:00'), starting('07:00')]).toEqual([50, 0]);
    });

    test('IMPORT-12 a refusal of a later part stops the import there, saying the rows saved and the rows not', async () => {
        const { el, sent } = render();
        const host = testHost(el, smallCenter(), { late: true });
        await choose(el, [['big.xlsx', bigWorkbook(95)]]);
        await answer(el, 'assistant');
        $(el, '[data-action="save"]').click();
        await settle();
        host.refuseNext('Salesforce is busy.');
        await host.answer();
        await host.answer();
        expect(sent).toHaveLength(2);
        expect($(el, '.review').textContent).toContain("Saved 40, from rows 2, 3");
        expect($(el, '.review').textContent).toContain('Salesforce is busy.');
        expect($(el, ".review").textContent).toContain("Not saved: rows 42, 43");
    });

    test('IMPORT-12 a refusal stops the import and says what was and wasn\'t saved, and that the same file can be imported again', async () => {
        const { el, sent } = render();
        const host = testHost(el, smallCenter());
        await choose(el, [['center.xlsx', workbook()]]);
        await answer(el, 'assistant');
        host.refuseNext('Children per teacher must be 1 or more!');
        $(el, '[data-action="save"]').click();
        await host.settle();
        expect(sent).toHaveLength(1);
        expect($(el, '.kv-status').textContent).toBe("Some of the import wasn't saved.");
        expect($$(el, '.review li').map((li) => [li.textContent, li.className])).toEqual([
            ["Couldn't save: Children per teacher must be 1 or more.", 'kv-warning'],
            ['Not saved: row 2.', 'kv-warning']
        ]);
        expect(text(el)).toContain('Please check those rows and import the file again. Nothing will be added twice.');
    });

    test('IMPORT-12 an answer that can\'t tell whether it saved is said alone, never as "Couldn\'t save"', async () => {
        const { el } = render();
        const host = testHost(el, smallCenter());
        await choose(el, [['center.xlsx', workbook()]]);
        await answer(el, 'assistant');
        host.refuseNext('That may not have saved. Please check before trying again.');
        $(el, '[data-action="save"]').click();
        await host.settle();
        expect($(el, '.kv-status').textContent).toBe('Some of the import may not have saved.');
        expect($(el, '.review li').textContent).toBe('That may not have saved. Please check before trying again.');
    });

    test('IMPORT-12 a refusal without words still says Salesforce said no; rows that need what wasn\'t saved are left out', async () => {
        const data = smallCenter();
        const { el, sent } = render(data);
        const book = writeWorkbook([
            { name: 'Teachers', columns: TEACHERS, rows: [['Eli Newman', 'Lead']] },
            { name: 'Usual week', columns: WEEK, rows: [['Eli Newman', 'Mon', 'Room', 'Toddlers', { time: '08:00' }, { time: '12:00' }]] }
        ]);
        await choose(el, [['t.xlsx', book]]);
        $(el, '[data-action="save"]').click();
        await settle();
        // The teacher phase is answered yes, but Eli isn't in the records: the block has no teacher to name.
        el.saved = { token: sent[0].token, ok: true };
        await settle();
        expect($$(el, '.review li').map((li) => li.textContent)).toEqual(['Not saved: row 2.', "Left out, since what they need wasn't saved: row 2."]);
        $(el, '[data-action="again"]').click();
        await settle();
        await choose(el, [['t.xlsx', book]]);
        $(el, '[data-action="save"]').click();
        await settle();
        el.saved = { token: sent[1].token, ok: false, error: '  ' };
        await settle();
        expect($$(el, '.review li')[0].textContent).toBe("Couldn't save: Salesforce said no.");
    });
});

describe('IMPORT-14 a file read and not saved', () => {
    test('IMPORT-14 SHOW-134 a file read and not saved is held while the import is away and comes back where it was, answers and all', async () => {
        const { el } = render();
        await choose(el, [['rooms.csv', utf8Encode('Room,Children\nRobins,4\n')]]);
        expect(text(el)).toContain('Row 2: add Robins, 4 children.');
        document.body.removeChild(el);
        const { el: back, sent } = render();
        expect(text(back)).toContain('Row 2: add Robins, 4 children.');
        expect($(back, '.kv-status').textContent).toBe("rooms.csv hasn't been saved yet.");
        expect(sent).toEqual([]);
        // Choose another file lets it go: nothing comes back.
        $(back, '[data-action="start-over"]').click();
        document.body.removeChild(back);
        const { el: fresh } = render();
        expect($(fresh, '[data-action="choose"]')).not.toBeNull();
    });

    test('IMPORT-14 is worked out again when the records reload, and only an import saving holds the frame', async () => {
        const { el } = render();
        await choose(el, [['rooms.csv', utf8Encode('Room,Children\nRobins,4\n')]]);
        expect(text(el)).toContain('Row 2: add Robins, 4 children.');
        const data = smallCenter();
        data.rooms.push({ id: 'r-rob', name: 'Robins', childCount: 4, ageGroupIds: [] });
        el.data = data;
        await settle();
        expect(text(el)).toContain('Row 2: Robins');
        expect(el.isStillSaving()).toBe(false);
    });
});

describe('IMPORT-14 SHOW-137 a file read while a center is being set up', () => {
    test('is still there once the center has its name, and never shows at another location', async () => {
        const el = createElement('c-kvell-import', { is: KvellImport });
        Object.assign(el, { data: smallCenter(), today: MONDAY });
        document.body.appendChild(el);
        await choose(el, [['rooms.csv', utf8Encode('Room,Children\nRobins,12\n')]]);
        document.body.removeChild(el);
        const again = async () => {
            const next = createElement('c-kvell-import', { is: KvellImport });
            Object.assign(next, { data: smallCenter(), today: MONDAY });
            document.body.appendChild(next);
            await settle();
            const said = $(next, '.kv-status').textContent;
            document.body.removeChild(next);
            return said;
        };
        showDraftsOf('birch'); // named: the center's record is there now
        expect(await again()).toContain("rooms.csv hasn't been saved yet.");
        showDraftsOf('maple');
        expect(await again()).not.toContain('rooms.csv');
        showDraftsOf('birch');
        expect(await again()).toContain("rooms.csv hasn't been saved yet.");
    });
});

describe('IMPORT-39 a new school year, on the import', () => {
    test('IMPORT-39 the import says the new year\'s first day and that today\'s coverage stays; a file under review is worked out again from it', async () => {
        const { el } = render();
        expect($(el, '.new-year')).toBeNull();
        el.from = '2027-01-04';
        await settle();
        expect($(el, '.new-year').textContent).toBe(
            "For the new school year: who is in which room, and when, changes from Mon, Jan 4, 2027. Today's coverage stays as it is. Other details (a teacher's role, a room's children) change when you save."
        );
        await choose(el, [['week.csv', utf8Encode('Teacher,Days,Room,Starts,Ends\nAna Example,Mon,Pre-K,8:00 AM,5:00 PM\n')]]);
        expect(text(el)).toContain("The file's, starting Mon, Jan 4, 2027");
        // Stop preparing the new year: the same file, worked out again from today.
        el.from = '';
        await settle();
        expect($(el, '.new-year')).toBeNull();
        expect(text(el)).toContain("The file's, starting today");
        // A first day that is today says nothing more: the import works from today as always.
        el.from = MONDAY;
        await settle();
        expect($(el, '.new-year')).toBeNull();
    });
});
