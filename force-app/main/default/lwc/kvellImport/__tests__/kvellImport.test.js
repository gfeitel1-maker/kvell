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
        expect($(el, '.kv-status').textContent).toBe('The template is downloading. Fill it in, then choose it here.');
        expect(text(el)).toContain('The template has four sheets: Age groups, Rooms, Teachers, Usual week.');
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
            "Kvell couldn't read Rooms.pdf: Kvell reads Excel workbooks (.xlsx) and .csv files. Save the file as one of those and choose it.",
            "Kvell couldn't read Broken.xlsx: Kvell couldn't read this file as an Excel workbook. Open it in Excel, choose Save As, Excel Workbook (.xlsx), and choose that file."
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
        expect($(el, '.file-error').textContent).toBe("Kvell couldn't read Odd.csv: the file may be damaged. Open it in Excel, save it again, and choose it.");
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
        expect($(el, '.review-title').textContent).toBe('What Kvell will do with center.xlsx');
        expect(el.shadowRoot.activeElement).toBe($(el, '.review-title'));
        expect($(el, '.kv-status').textContent).toBe('Read center.xlsx. Nothing is saved yet.');
        expect($$(el, '.sheet h4').map((h) => h.textContent)).toEqual(['Age groups', 'Rooms', 'Teachers', 'Usual week']);
        const rooms = $$(el, '.sheet')[1];
        expect(rooms.querySelector('.kv-label').textContent).toBe('1 to add · 1 to change · 0 already the same · 0 problems');
        expect([...rooms.querySelectorAll('li')].map((li) => li.textContent)).toEqual(['Row 3: Toddlers: children from 8 to 9.', 'Row 2: add Robins, Twos, 12 children.']);
        expect(text(el)).toContain('Nothing is removed: rooms, teachers and usual schedule blocks the file leaves out stay as they are, and so does every absence and cover.');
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
        expect(text(el)).toContain('Kvell didn\'t read the sheet "Notes": it isn\'t one of its sheets.');
        expect(text(el)).toContain('Kvell will add 10. Each sheet\'s list is below.');
        $(el, '[data-list]').click();
        await settle();
        expect($$(el, '.sheet li')).toHaveLength(10);
        $(el, '[data-action="start-over"]').click();
        await settle();
        await choose(el, [['notes.csv', utf8Encode('Remember\nmilk\n')]]);
        expect(text(el)).toContain('Kvell found none of its sheets in notes.csv.');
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
        expect(text(el)).toContain('Kvell will add 2. 1 problem needs a look.');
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
        expect($(el, '.save-hint').textContent).toBe("Answer the question above first; Kvell doesn't guess.");
        expect(text(el)).toContain('Row 2 waits for an answer above.');
        await answer(el, 'assistant');
        expect($(el, '.questions-title').textContent).toBe('Questions · all answered');
        expect($(el, 'fieldset .kv-label').textContent).toBe('Teachers, row 2. Kvell uses this answer for the rest of this import.');
        expect($(el, '[data-action="save"]').getAttribute('aria-disabled')).toBeNull();
        expect($(el, '.save-hint').textContent).toBe('Nothing is saved until you press Save the import.');
        await answer(el, 'float');
        expect(text(el)).toContain('Row 2: add Eli Newman, float.');
    });

    test('IMPORT-9 two questions say how many wait', async () => {
        const { el } = render();
        await choose(el, [['week.csv', utf8Encode('Teacher,Days,Room,Starts,Ends\nAna Example,Tue,Toddlers,7:30,3:00 PM\nAna Example,Wed,Toddlers,8:00,3:00 PM\n')]]);
        expect($(el, '.save-hint').textContent).toBe("Answer the 2 questions above first; Kvell doesn't guess.");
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
        expect(sent[0].changes[0]).toEqual({ type: 'saveRecord', kind: 'ageGroup', record: { name: 'Twos', childrenPerTeacher: 6, napChildrenPerTeacher: null } });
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
        expect(sent[3].changes[0]).toEqual({ type: 'saveRecord', kind: 'usualBlock', record: { teacherId: eli, kind: 'room', roomId: robins, weekday: 1, start: '08:00', end: '12:00', effectiveFrom: MONDAY, effectiveUntil: null } });
        await host.answer();
        // What the door holds now is what the file gave.
        expect(host.data().usualBlocks.filter((b) => b.teacherId === eli)).toHaveLength(5);
        expect($(el, '.kv-status').textContent).toBe('Saved.');
        expect(el.shadowRoot.activeElement).toBe($(el, '.report-title'));
        expect($$(el, '.box').map((b) => [...b.querySelectorAll('h4, li')].map((n) => n.textContent).join(' '))).toEqual([
            'Age groups Saved 1, from row 2.',
            'Rooms and their age groups Saved 2, from rows 2, 3.',
            'Teachers Saved 1, from row 2.',
            'Usual schedule blocks Saved 5, from row 2.'
        ]);
        expect(text(el)).toContain('Kvell now holds what the file gave. Check Rooms and Teachers to see it.');
        expect(imported).toHaveBeenCalledTimes(1);
        expect([el.data, el.saved.token]).toEqual([host.data(), sent[3].token]);
        expect(el.isStillSaving()).toBe(false);
        $(el, '[data-action="again"]').click();
        await settle();
        expect($(el, '[data-action="choose"]')).not.toBeNull();
        expect($(el, '.kv-status').textContent).toBe('');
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
        expect($(el, '.kv-status').textContent).toBe('The import stopped part way. What was saved is listed below.');
        expect($$(el, '.box li').map((li) => [li.textContent, li.className])).toEqual([
            ['Salesforce refused: Children per teacher must be 1 or more.', 'kv-warning'],
            ['Not saved: row 2.', 'kv-warning']
        ]);
        expect(text(el)).toContain('Fix what was refused and import the same file again: what was saved is matched by name, so nothing is added twice.');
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
        expect($$(el, '.box li').map((li) => li.textContent)).toEqual(['Not saved: row 2.', "Left out, since what they need wasn't saved: row 2."]);
        $(el, '[data-action="again"]').click();
        await settle();
        await choose(el, [['t.xlsx', book]]);
        $(el, '[data-action="save"]').click();
        await settle();
        el.saved = { token: sent[1].token, ok: false, error: '  ' };
        await settle();
        expect($$(el, '.box li')[0].textContent).toBe('Salesforce refused: Salesforce said no.');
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
        expect($(back, '.kv-status').textContent).toBe('The list from rooms.csv is still here; nothing from it is saved yet.');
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
        expect(text(el)).toContain('Row 2: Robins is already in Kvell as the file has it.');
        expect(el.isStillSaving()).toBe(false);
    });
});

describe('IMPORT-14 SHOW-137 a file read while a center is being set up', () => {
    test('is still there once the center has its name, and never shows at another location', async () => {
        const el = createElement('c-kvell-import', { is: KvellImport });
        Object.assign(el, { data: smallCenter(), today: MONDAY, firstSetup: true });
        document.body.appendChild(el);
        await choose(el, [['rooms.csv', utf8Encode('Room,Children\nRobins,12\n')]]);
        document.body.removeChild(el);
        const again = async () => {
            const next = createElement('c-kvell-import', { is: KvellImport });
            Object.assign(next, { data: smallCenter(), today: MONDAY, firstSetup: true });
            document.body.appendChild(next);
            await settle();
            const said = $(next, '.kv-status').textContent;
            document.body.removeChild(next);
            return said;
        };
        showDraftsOf('birch'); // named: the center's record is there now
        expect(await again()).toContain('The list from rooms.csv is still here');
        showDraftsOf('maple');
        expect(await again()).not.toContain('rooms.csv');
        showDraftsOf('birch');
        expect(await again()).toContain('The list from rooms.csv is still here');
    });
});
