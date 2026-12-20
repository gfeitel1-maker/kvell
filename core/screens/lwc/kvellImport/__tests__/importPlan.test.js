import { planImport, phaseChanges, phaseOutcome, phaseLabel, templateSheets, sortedSections } from '../importPlan';
import { readSpreadsheet, writeWorkbook } from 'c/kvellSheets';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';

const AGE = ['Age group', 'Children per teacher', 'Children per teacher at nap'];
const ROOMS = ['Room', 'Age groups', 'Children', 'Nap starts', 'Nap ends', 'Order on screens', 'Active'];
const TEACHERS = ['Name', 'Role', 'Qualified as lead', 'Email', 'Mobile', 'Active'];
const WEEK = ['Teacher', 'Days', 'What', 'Room', 'Starts', 'Ends'];

const file = (sheets, fileName = 'center.xlsx') => ({ fileName, sheets: Object.entries(sheets).map(([name, rows]) => ({ name, rows })) });
const plan = (sheets, { data = smallCenter(), answers = {}, words } = {}) => planImport({ files: [file(sheets)], data, today: MONDAY, words, answers });
const section = (p, kind) => p.sections.find((s) => s.kind === kind);
const texts = (list) => list.map((x) => x.text);
const empty = () => ({ center: {}, ageGroups: [], rooms: [], teachers: [], usualBlocks: [] });

describe('IMPORT-4 the template', () => {
    test('IMPORT-4 IMPORT-31 four sheets with their column names and example rows (a substitute on Teachers), which an import leaves out', async () => {
        const sheets = templateSheets(undefined);
        expect(sheets.map((s) => s.name)).toEqual(['Age groups', 'Rooms', 'Teachers', 'Usual week']);
        expect(sheets.map((s) => s.columns.map((c) => c.header))).toEqual([AGE, ROOMS, TEACHERS, [...WEEK, 'Repeats', 'Dates', 'Weeks']]);
        // Written, read back by Kvell's own reader, and imported: the example rows only say they were left out.
        const read = await readSpreadsheet('template.xlsx', writeWorkbook(sheets));
        const p = planImport({ files: [read], data: empty(), today: MONDAY, answers: {} });
        expect(p.toSave).toBe(0);
        const example = (row) => `Row ${row}: template example, skipped.`;
        expect(p.sections.map((s) => texts(s.same))).toEqual([[example(2)], [example(2)], [example(2), example(3)], [example(2)]]);
        // The second Teachers example is a substitute, with no row on the Usual week sheet (TEACH-50).
        expect(sheets[2].rows.map((r) => r[1])).toEqual(['lead', 'substitute']);
        expect(sheets[3].rows.map((r) => r[0])).toEqual(['Ana Example (example)']);
    });

    test('IMPORT-13 the template and the review use the center\'s words', () => {
        const words = { room: 'classroom', rooms: 'classrooms', ageGroup: 'level', ageGroups: 'levels', teacher: 'educator', teachers: 'educators', nap: 'rest' };
        const [levels, classrooms] = templateSheets(words);
        expect(levels.name).toBe('Levels');
        expect(levels.columns.map((c) => c.header)).toEqual(['Level', 'Children per educator', 'Children per educator at rest']);
        expect(classrooms.columns.map((c) => c.header).slice(0, 4)).toEqual(['Classroom', 'Levels', 'Children', 'Rest starts']);
        const p = plan({ Classrooms: [['Classroom', 'Levels', 'Children'], ['Robins', 'Bluebirds', 4]] }, { words, data: empty() });
        expect(texts(section(p, 'rooms').problems)).toEqual([`Row 2: "Bluebirds" isn't one of your levels. Please choose one for "Robins" in Classrooms.`]);
        expect(phaseLabel('rooms', words)).toBe('Classrooms and their levels');
        expect(templateSheets(words)[3].columns[0].header).toBe('Educator');
    });
});

describe('IMPORT-5 finding each sheet and its header row', () => {
    test('IMPORT-5 a sheet is known by its name, or by its column names; a header row below a title, or under a merged heading, is found', () => {
        const p = plan(
            {
                'Sheet 1': [['Maple Street staff list'], [], ['Full name', 'Position', 'E-mail'], ['Eli Newman', 'Assistant', 'eli@example.invalid']],
                Notes: [['Call the office']],
                Blank: [[], [null]],
                Schedule: [['Teacher', 'Days', null, 'Hours', 'Hours'], [null, null, 'Room', 'Start', 'End'], ['Eli Newman', 'Monday', 'Pre-K', '08:00', '12:00']]
            },
            { data: smallCenter() }
        );
        expect(p.sections.map((s) => [s.kind, s.sheet])).toEqual([['teachers', 'Sheet 1'], ['usualWeek', 'Schedule']]);
        expect(p.ignored).toEqual([{ file: 'center.xlsx', sheet: 'Notes' }]);
        expect(texts(section(p, 'teachers').adds)).toEqual(['Row 4: add Eli Newman, assistant.']);
        expect(texts(section(p, 'usualWeek').adds)).toEqual(["Row 3: add Eli Newman's Monday, Pre-K 8:00 AM to 12:00 PM."]);
    });

    test('IMPORT-5 a sheet missing a column it needs says which, and reads nothing from it', () => {
        const p = plan({ 'Age groups': [['Age group', 'Notes'], ['Twos', 'x']], Rooms: [['Room', 'Children']] });
        expect(texts(section(p, 'ageGroups').problems)).toEqual(['This sheet has no "Children per teacher" column, so it was skipped.']);
        expect(section(p, 'rooms').problems).toEqual([]);
        const named = plan({ Teachers: [['Something else']] });
        expect(texts(section(named, 'teachers').problems)).toEqual(['This sheet has no "Name" column, so it was skipped.']);
    });

    test('IMPORT-5 the sheets are listed in the order Kvell saves them', () => {
        const p = planImport({ files: [file({ 'Usual week': [WEEK] }, 'b.xlsx'), file({ Teachers: [TEACHERS], Rooms: [ROOMS] }, 'a.xlsx')], data: empty(), today: MONDAY });
        expect(sortedSections(p).map((s) => s.kind)).toEqual(['rooms', 'teachers', 'usualWeek']);
    });
});

describe('IMPORT-6 rows match by name; a new name is added, a known one updated where it differs', () => {
    test('IMPORT-6 age groups: added, changed, already the same; a blank cell clears nothing; a name twice uses the first', () => {
        const p = plan({
            'Age groups': [AGE, ['  toddlers ', 5, null], ['Pre-K', 10, ''], ['Twos', '1 to 6', '1:12'], ['Twos', 7, 7], ['Infants', '3', 4], [null, 4]]
        });
        const s = section(p, 'ageGroups');
        expect(texts(s.adds)).toEqual(['Row 4: add Twos, 1 to 6, at nap 1 to 12.']);
        expect(texts(s.changes)).toEqual(['Row 2: Toddlers: children per teacher from 4 to 5.', 'Row 6: Infants: at nap from 3 to 4.']);
        expect(texts(s.same)).toEqual(['Row 3: Pre-K']);
        expect(texts(s.problems)).toEqual(['Row 5: "Twos" is also on row 4, so Kvell used row 4.', 'Row 7: no age group name, so it was skipped.']);
        expect(p.steps.ageGroups.map((x) => x.record)).toEqual([{ id: 'tod', childrenPerTeacher: 5 }, { name: 'Twos', childrenPerTeacher: 6, napChildrenPerTeacher: 12 }, { id: 'inf', napChildrenPerTeacher: 4 }]);
    });

    test('IMPORT-6 rooms: added with the next order, changed field by field, back in use or not', () => {
        const data = smallCenter();
        data.rooms.push({ id: 'r-old', name: 'Annex', displayOrder: 3, active: false, childCount: 6, ageGroupIds: ['inf'] });
        const p = plan({ Rooms: [ROOMS, ['Toddlers', 'Toddlers', 9, '12:30 PM', '2:30 PM', 1, 'yes'], ['Pre-K', 'Pre-K, Toddlers', 10, '1:00 PM', '2:30 PM', 7, ''], ['Annex', null, null, null, null, null, 'yes'], ['Robins', 'Infants', 6], ['Wrens', 'Infants and Pre-K', '0', null, null, 12, 'no']] }, { data });
        const s = section(p, 'rooms');
        expect(texts(s.changes)).toEqual([
            'Row 2: Toddlers: children from 8 to 9.',
            'Row 3: Pre-K: order on screens from 2 to 7; nap now 1:00 PM to 2:30 PM (had none); age groups from Pre-K to Pre-K and Toddlers.',
            'Row 4: Annex: back in use.'
        ]);
        expect(texts(s.adds)).toEqual(['Row 5: add Robins, Infants, 6 children.', 'Row 6: add Wrens, Infants and Pre-K, 0 children.']);
        expect(p.steps.rooms.map((x) => [x.record, x.groups])).toEqual([
            [{ id: 'r-tod', childCount: 9 }, [{ id: 'tod' }]],
            [{ id: 'r-pre', displayOrder: 7, napStart: '13:00', napEnd: '14:30' }, [{ id: 'pre' }, { id: 'tod' }]],
            [{ id: 'r-old', active: true }, undefined],
            [{ name: 'Robins', childCount: 6, displayOrder: 4, active: true, napStart: null, napEnd: null }, [{ id: 'inf' }]],
            [{ name: 'Wrens', childCount: 0, displayOrder: 12, active: false, napStart: null, napEnd: null }, [{ id: 'inf' }, { id: 'pre' }]]
        ]);
        const off = plan({ Rooms: [ROOMS, ['Toddlers', null, null, null, null, null, 'no']] });
        expect(texts(section(off, 'rooms').changes)).toEqual(['Row 2: Toddlers: no longer in use.']);
    });

    test('IMPORT-6 teachers: added with their details, changed where they differ, a teacher Kvell holds named only on the usual week', () => {
        const data = smallCenter();
        data.teachers[0] = { ...data.teachers[0], email: 'ana@example.invalid', mobile: '555-0100' };
        const p = plan({ Teachers: [TEACHERS, ['Ana Example', 'Lead', null, 'ana@example.invalid', '555-0199', ''], ['Ben Sample', 'Lead', 'yes', null, null, 'no'], ['Eli Newman', 'Float', 'y', 'eli@example.invalid', '555-0111', 'yes'], ['Cara Float', 'float', '', '', '', '']] }, { data });
        const s = section(p, 'teachers');
        expect(texts(s.changes)).toEqual(['Row 2: Ana Example: mobile from 555-0100 to 555-0199.', 'Row 3: Ben Sample: role from assistant to lead; qualified as lead from no to yes; active from yes to no.']);
        expect(texts(s.adds)).toEqual(['Row 4: add Eli Newman, float, qualified as lead.']);
        expect(texts(s.same)).toEqual(['Row 5: Cara Float']);
        expect(p.steps.teachers.map((x) => x.record)).toEqual([
            { id: 't-ana', mobile: '555-0199' },
            { id: 't-ben', role: 'lead', qualifiedLead: true, active: false },
            { name: 'Eli Newman', active: true, qualifiedLead: true, role: 'float', email: 'eli@example.invalid', mobile: '555-0111' }
        ]);
    });
});

describe('IMPORT-7 nothing is removed; a teacher\'s week that differs is a question', () => {
    test('IMPORT-7 blocks already there are the same; new ones are added from today; nothing the file leaves out is touched', () => {
        const p = plan({ 'Usual week': [WEEK, ['Ana Example', 'Monday', 'Room', 'Toddlers', '07:00', '18:00'], ['Ana Example', 'Tuesday', 'Room', 'Toddlers', '07:00', '18:00'], ['Dov Test', 'Mon', 'Planning', null, '13:00', '14:00']] });
        const s = section(p, 'usualWeek');
        expect(texts(s.same)).toEqual(["Row 2: Ana Example's Monday, Toddlers 7:00 AM to 6:00 PM"]);
        expect(texts(s.adds)).toEqual(["Row 3: add Ana Example's Tuesday, Toddlers 7:00 AM to 6:00 PM."]);
        // Dov's Monday planning time sits inside his Pre-K day: a different day of his week, so Kvell asks.
        expect(p.questions.map((q) => q.text)).toEqual(["The file has a different usual schedule for Dov Test on Monday. Which one is right?"]);
        expect(p.steps.ends).toEqual([]);
        const { changes } = phaseChanges('blocks', p, smallCenter());
        expect(changes.map((c) => c.record)).toEqual([{ teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 2, start: '07:00', end: '18:00', effectiveFrom: MONDAY, effectiveUntil: null }]);
    });

    test('IMPORT-7 the file\'s week from today on ends Kvell\'s the day before (or removes one not started); both, or Kvell\'s, are the other answers', () => {
        const data = smallCenter();
        data.usualBlocks.push({ id: 'b-later', teacherId: 't-ana', kind: 'break', weekday: 1, start: '12:00', end: '12:30', effectiveFrom: '2026-12-21' });
        data.usualBlocks.push({ id: 'b-gone', teacherId: 't-ana', kind: 'break', weekday: 1, start: '11:00', end: '11:30', effectiveUntil: '2026-11-30' });
        const sheets = { 'Usual week': [WEEK, ['Ana Example', 'Monday', 'Room', 'Toddlers', '08:00', '17:00']] };
        const id = 'week:t-ana';
        const replace = plan(sheets, { data, answers: { [id]: 'replace' } });
        expect(texts(section(replace, 'usualWeek').changes)).toEqual([
            "Row 2: Ana Example's Monday Toddlers 7:00 AM to 6:00 PM ends yesterday.",
            "Row 2: Ana Example's Monday break 12:00 PM to 12:30 PM is removed."
        ]);
        const { changes } = phaseChanges('blocks', replace, data);
        // eslint-disable-next-line no-unused-vars
        expect(changes.map(({ row, from, together, ...c }) => c)).toEqual([
            { type: 'saveRecord', kind: 'usualBlock', record: { teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 1, start: '08:00', end: '17:00', effectiveFrom: MONDAY, effectiveUntil: null } },
            { type: 'saveRecord', kind: 'usualBlock', record: { id: 'b1', effectiveUntil: '2026-12-06' } },
            { type: 'removeRecord', kind: 'usualBlock', id: 'b-later' }
        ]);
        const both = plan(sheets, { data, answers: { [id]: 'add' } });
        expect([both.steps.blocks.length, both.steps.ends.length]).toEqual([1, 0]);
        const keep = plan(sheets, { data, answers: { [id]: 'keep' } });
        expect([keep.steps.blocks.length, texts(section(keep, 'usualWeek').same)]).toEqual([0, ["Row 2: Ana Example's Monday"]]);
    });
});

describe('IMPORT-8 what it will do, per sheet, before anything saves', () => {
    test('IMPORT-8 counts and lines per sheet, each naming its row; the overall counts add them up', () => {
        const p = plan({ 'Age groups': [AGE, ['Twos', 6]], Rooms: [ROOMS, ['Toddler 3', 'Threes', 12]] });
        expect(p.counts).toEqual({ adds: 2, changes: 0, same: 0, problems: 1 });
        expect(texts(section(p, 'rooms').problems)).toEqual([`Row 2: "Threes" isn't one of your age groups. Please choose one for "Toddler 3" in Rooms.`]);
        expect(p.toSave).toBe(2);
        expect(p.unanswered).toBe(0);
    });
});

describe('IMPORT-9 questions instead of guesses, each asked once and remembered for this import', () => {
    test('IMPORT-9 two teachers with one name: which one, or a new one; the usual week waits for the same answer', () => {
        const data = smallCenter();
        data.teachers.push({ id: 't-ana2', name: 'Ana  example', role: 'assistant', active: false, email: 'other@example.invalid' });
        const sheets = { Teachers: [TEACHERS, ['Ana Example', 'Lead', null, null, '555-0101']], 'Usual week': [WEEK, ['Ana Example', 'Friday', 'Room', 'Toddlers', '07:00', '12:00']] };
        const asked = plan(sheets, { data });
        expect(asked.questions.map((q) => [q.text, q.choices.map((c) => c.label), q.rows])).toEqual([
            ['There are 2 teachers called "Ana Example". Which one is this?', ['The first: Lead', 'The second: Assistant, other@example.invalid, inactive', 'Add a new one'], [2]]
        ]);
        expect([section(asked, 'teachers').waiting, section(asked, 'usualWeek').waiting, asked.toSave]).toEqual([[2], [2], 0]);
        const second = plan(sheets, { data, answers: { 'same:teachers:ana example': 't-ana2' } });
        expect(second.steps.teachers.map((x) => x.record)).toEqual([{ id: 't-ana2', role: 'lead', mobile: '555-0101' }]);
        expect(second.steps.blocks.map((x) => x.block.teacher)).toEqual([{ id: 't-ana2' }]);
        const fresh = plan(sheets, { data, answers: { 'same:teachers:ana example': 'new' } });
        expect(texts(section(fresh, 'teachers').adds)).toEqual(['Row 2: add Ana Example, lead.']);
        // An answer that is no longer one of its choices is not used.
        expect(plan(sheets, { data, answers: { 'same:teachers:ana example': 'gone' } }).unanswered).toBe(1);
    });

    test('IMPORT-9 two age groups or rooms with one name are asked about the same way', () => {
        const data = smallCenter();
        data.ageGroups.push({ id: 'tod2', name: 'Toddlers', childrenPerTeacher: 5 });
        data.rooms.push({ id: 'r-pre2', name: 'Pre-K', childCount: 3, ageGroupIds: [] });
        const p = plan({ 'Age groups': [AGE, ['Toddlers', 4]], Rooms: [ROOMS, ['Pre-K', null, 11]] }, { data });
        expect(p.questions.map((q) => q.choices.map((c) => c.label))).toEqual([
            ['The first: 1 to 4', 'The second: 1 to 5', 'Add a new one'],
            ['The first: 10 children', 'The second: 3 children', 'Add a new one']
        ]);
        const answered = plan({ 'Age groups': [AGE, ['Toddlers', 4]], Rooms: [ROOMS, ['Pre-K', null, 11]] }, { data, answers: { 'same:age groups:toddlers': 'tod2', 'same:rooms:pre-k': 'r-pre2' } });
        expect(answered.steps.ageGroups.map((x) => x.record)).toEqual([{ id: 'tod2', childrenPerTeacher: 4 }]);
        expect(answered.steps.rooms.map((x) => x.record)).toEqual([{ id: 'r-pre2', childCount: 11 }]);
    });

    test('IMPORT-9 a room on two rows with different age groups: both (mixed-age) or one', () => {
        const sheets = { Rooms: [ROOMS, ['Clover', 'Toddlers', 12], ['Clover', 'Pre-K', 12], ['Clover', 'Toddlers', 12]] };
        const asked = plan(sheets, { data: empty() });
        expect(asked.questions.map((q) => [q.text, q.choices.map((c) => c.label)])).toEqual([
            ['"Clover" is on rows 2 and 3 and 4 with different age groups. Which does it have?', ['Both: a mixed-age room (Toddlers, Pre-K)', 'Only Toddlers', 'Only Pre-K']]
        ]);
        const both = plan(sheets, { answers: { 'room-groups:clover': 'all' } });
        expect(both.steps.rooms[0].groups).toEqual([{ id: 'tod' }, { id: 'pre' }]);
        const one = plan(sheets, { answers: { 'room-groups:clover': 'pre-k' } });
        expect(one.steps.rooms[0].groups).toEqual([{ id: 'pre' }]);
        // The same room twice with the same age groups is only a repeat.
        const repeat = plan({ Rooms: [ROOMS, ['Robins', 'Infants', 4], ['robins', 'Infants', 5]] }, { data: smallCenter() });
        expect(texts(section(repeat, 'rooms').problems)).toEqual(['Row 3: "robins" is also on row 2, so Kvell used row 2.']);
    });

    test('IMPORT-9 a time with no AM or PM in a 12-hour sheet is asked once for its column, then used for every row', () => {
        const sheets = { 'Usual week': [WEEK, ['Ana Example', 'Tuesday', 'Room', 'Toddlers', '7:30', '3:00 PM'], ['Ben Sample', 'Tuesday', 'Room', 'Toddlers', '7:30', '11:30'], ['Dov Test', 'Tuesday', 'Room', 'Pre-K', '8:00 am', '4:00 PM']] };
        const asked = plan(sheets);
        expect(asked.questions.map((q) => [q.text, q.choices.map((c) => c.label), q.rows])).toEqual([['Starts "7:30" on the Usual week sheet: morning or evening?', ['7:30 AM', '7:30 PM'], [2, 3]]]);
        const p = plan(sheets, { answers: { [asked.questions[0].id]: '07:30' } });
        expect(p.steps.blocks.map((x) => [x.block.start, x.block.end])).toEqual([['07:30', '15:00'], ['07:30', '11:30'], ['08:00', '16:00']]);
    });

    test('IMPORT-9 a role or a kind of block Kvell doesn\'t know is asked, once for each spelling', () => {
        const sheets = { Teachers: [TEACHERS, ['Eli Newman', 'Asst'], ['Fay Rowe', 'asst']], 'Usual week': [WEEK, ['Ana Example', 'Tuesday', 'Duty', null, '08:00', '09:00']] };
        const asked = plan(sheets);
        expect(asked.questions.map((q) => [q.id, q.choices.map((c) => c.value), q.rows])).toEqual([
            ['role:asst', ['lead', 'assistant', 'float', 'substitute', 'admin'], [2, 3]],
            ['kind:duty', ['room', 'break', 'planning', 'onShift', 'available'], [2]]
        ]);
        const p = plan(sheets, { answers: { 'role:asst': 'assistant', 'kind:duty': 'onShift' } });
        expect(p.steps.teachers.map((x) => x.record.role)).toEqual(['assistant', 'assistant']);
        expect(p.steps.blocks.map((x) => x.block.kind)).toEqual(['onShift']);
    });

    test('IMPORT-9 a nap time with no AM or PM is asked too', () => {
        const asked = plan({ Rooms: [ROOMS, ['Robins', 'Infants', 4, '1:00', '2:30 PM']] });
        expect(asked.questions.map((q) => q.text)).toEqual(['Nap starts "1:00" on the Rooms sheet: morning or afternoon?']);
        const p = plan({ Rooms: [ROOMS, ['Robins', 'Infants', 4, '1:00', '2:30 PM']] }, { answers: { [asked.questions[0].id]: '13:00' } });
        expect(p.steps.rooms[0].record).toMatchObject({ napStart: '13:00', napEnd: '14:30' });
    });
});

describe('IMPORT-10 values read as an admin writes them, refused in words when they can\'t be', () => {
    test('IMPORT-10 age group and room values', () => {
        const p = plan({
            'Age groups': [AGE, ['Ones', 'four'], ['Twos', 3, 'half'], ['Threes', null, 6]],
            Rooms: [ROOMS, ['A', 'Infants', 'lots'], ['B', 'Infants', 4, null, null, 'first'], ['C', 'Infants', 4, null, null, null, 'maybe'], ['D', 'Infants', 4, '12:00'], ['E', 'Infants', 4, 'noon', 'later'], ['F', 'Infants', 4, '12:02', '13:00'], ['G', 'Infants', 4, '14:00', '13:00'], ['H', 'Infants'], [null, 'Infants', 4], ['I', null, 3]]
        }, { data: empty() });
        expect(texts(section(p, 'ageGroups').problems)).toEqual([
            'Row 2: "four" isn\'t a number of children per teacher. Write a whole number from 1 to 999, such as 4 or 1:4.',
            'Row 3: "half" isn\'t a number of children per teacher at nap. Write a whole number from 1 to 999, or leave it blank for the same as usual.',
            'Row 4: "Threes" has no children per teacher, so it can\'t be added.'
        ]);
        expect(texts(section(p, 'rooms').problems)).toEqual([
            'Row 2: "lots" isn\'t a number of children. Write a whole number from 0 to 9999.',
            'Row 3: "first" isn\'t an order on screens. Write a whole number from 0 to 9999, or leave it blank.',
            'Row 4: "maybe" in Active isn\'t yes or no.',
            'Row 5: nap needs both a start and an end, or neither.',
            'Row 6: "later" isn\'t a time for the nap\'s end. Write it like 12:30 PM.',
            "Row 7: the nap's times must be on 5-minute marks (12:30, not 12:32).",
            'Row 8: the nap must end after it starts.',
            'Row 9: "Infants" isn\'t one of your age groups. Please choose one for "H" in Rooms.',
            'Row 9: "H" has no number of children, so it can\'t be added.',
            'Row 10: no room name, so it was skipped.',
            "Row 11: \"I\" has no age group. Add one in Rooms."
        ]);
    });

    test('IMPORT-10 FILE-4 numbers and names past what the screens keep are refused: 999 children per teacher, 9999 children, an age group\'s name over 80', () => {
        const p = plan({
            'Age groups': [AGE, ['Ones', '1:1000'], ['Twos', 3, 1000], ['Threes', '1:999', 999], ['x'.repeat(81), 4]],
            Rooms: [ROOMS, ['A', 'Threes', 10000], ['B', 'Threes', 9999]]
        }, { data: empty() });
        expect(texts(section(p, 'ageGroups').problems)).toEqual([
            'Row 2: "1:1000" isn\'t a number of children per teacher. Write a whole number from 1 to 999, such as 4 or 1:4.',
            'Row 3: "1000" isn\'t a number of children per teacher at nap. Write a whole number from 1 to 999, or leave it blank for the same as usual.',
            'Row 5: the name is longer than 80 characters.'
        ]);
        expect(texts(section(p, 'rooms').problems)).toEqual(['Row 2: "10000" isn\'t a number of children. Write a whole number from 0 to 9999.']);
        expect(p.steps.ageGroups.map((x) => [x.record.name, x.record.childrenPerTeacher, x.record.napChildrenPerTeacher])).toEqual([['Threes', 999, 999]]);
        expect(p.steps.rooms.map((x) => [x.record.name, x.record.childCount])).toEqual([['B', 9999]]);
    });

    test('IMPORT-10 teacher values', () => {
        const p = plan({ Teachers: [TEACHERS, ['Eli Newman', null], ['Fay Rowe', 'Lead', 'sometimes'], ['Gil Park', 'Lead', null, 'gil at example', 'x'.repeat(41)], ['x'.repeat(81), 'Lead'], [null, 'Lead'], ['Hal Ross', 'Lead', null, null, null, 'maybe'], ['Eli Newman', 'Lead']] }, { data: empty() });
        expect(texts(section(p, 'teachers').problems)).toEqual([
            'Row 2: "Eli Newman" has no role. Write lead, assistant, float, substitute or admin.',
            'Row 3: "sometimes" in Qualified as lead isn\'t yes or no.',
            'Row 4: "gil at example" isn\'t an email address Kvell can use, so it was left out.',
            'Row 4: the mobile number is longer than 40 characters, so it was left out.',
            "Row 5: the name is longer than 80 characters.",
            'Row 6: no teacher name, so it was skipped.',
            'Row 7: "maybe" in Active isn\'t yes or no.',
            'Row 8: "Eli Newman" is also on row 2, so Kvell used row 2.'
        ]);
        expect(p.steps.teachers.map((x) => x.record)).toEqual([{ name: 'Gil Park', active: true, qualifiedLead: false, role: 'lead' }]);
    });

    test('IMPORT-10 usual week values: days, what it is, the room, the times', () => {
        const p = plan({
            Teachers: [TEACHERS, ['Eli Newman', null]],
            'Usual week': [
                WEEK,
                ['Ana Example', 'Someday', 'Room', 'Toddlers', '07:00', '08:00'],
                ['Ana Example', 'Wed', null, null, '07:00', '08:00'],
                ['Ana Example', 'Wed', 'Room', null, '07:00', '08:00'],
                ['Ana Example', 'Wed', 'Room', 'Attic', '07:00', '08:00'],
                ['Ana Example', 'Wed', 'Break', 'Toddlers', '12:00', '12:30'],
                ['Ana Example', 'Wed', 'Room', 'Toddlers', 'soon', '08:00'],
                ['Ana Example', 'Wed', 'Room', 'Toddlers', '07:00', null],
                ['Ana Example', 'Wed', 'Room', 'Toddlers', '07:02', '08:00'],
                ['Ana Example', 'Wed', 'Room', 'Toddlers', '09:00', '08:00'],
                ['Zed Nobody', 'Wed', 'Room', 'Toddlers', '07:00', '08:00'],
                ['Eli Newman', 'Wed', 'Room', 'Toddlers', '07:00', '08:00'],
                [null, 'Wed', 'Room', 'Toddlers', '07:00', '08:00'],
                ['Ana Example', 'Thursday, Friday', 'Room', 'Toddlers', '07:00', '08:00'],
                ['Ana Example', 'Thu', 'Room', 'Toddlers', '07:00', '08:00']
            ]
        });
        const s = section(p, 'usualWeek');
        expect(texts(s.problems)).toEqual([
            'Row 2: "Someday" isn\'t a day Kvell can read. Write a day such as Monday, or days such as Monday to Friday.',
            'Row 3: say what it is (room, break, planning time, on shift or available), or name a room.',
            'Row 4: a room block needs a room.',
            'Row 5: "Attic" isn\'t one of your rooms, so it was skipped.',
            'Row 6: a break isn\'t in a room, so Kvell left out "Toddlers".',
            'Row 7: "soon" isn\'t a time. Write it like 7:30 AM.',
            'Row 8: Ends is empty.',
            'Row 9: times must be on 5-minute marks (7:30, not 7:32).',
            'Row 10: it must end after it starts.',
            'Row 11: "Zed Nobody" isn\'t one of your teachers, so it was skipped.',
            'Row 12: skipped, because "Eli Newman" wasn\'t added (Teachers, row 2).',
            'Row 13: no teacher name, so it was skipped.',
            'Row 15: Thursday repeats row 14, so Kvell used it once.'
        ]);
        expect(texts(s.adds)).toEqual(["Row 6: add Ana Example's Wednesday, break 12:00 PM to 12:30 PM.", "Row 14: add Ana Example's Thursday and Friday, Toddlers 7:00 AM to 8:00 AM."]);
    });

    test('IMPORT-10 a room or teacher waiting on a question makes its usual-week rows wait too', () => {
        const p = plan({ Rooms: [ROOMS, ['Clover', 'Toddlers', 4], ['Clover', 'Pre-K', 4]], Teachers: [TEACHERS, ['Eli Newman', 'Asst']], 'Usual week': [WEEK, ['Eli Newman', 'Mon', 'Room', 'Toddlers', '08:00', '09:00'], ['Ana Example', 'Mon', 'Room', 'Clover', '08:00', '09:00']] });
        expect(section(p, 'usualWeek').waiting).toEqual([2, 3]);
        expect(section(p, 'usualWeek').problems).toEqual([]);
    });

    // One usual-week row, read through the plan; a 12-hour sheet is one that writes PM in another cell.
    const weekRow = (days, start, twelve = false) => plan({ Teachers: [TEACHERS, ['Eli Newman', 'Lead']], 'Usual week': [WEEK, ['Eli Newman', days, 'Break', null, start, twelve ? '11:55 PM' : '23:55']] }, { data: empty() });

    test.each([
        [0.3125, false, { time: '07:30' }],
        [0.75, true, { time: '18:00' }],
        ['07:30', true, { time: '07:30' }],
        ['11:30', true, { time: '11:30' }],
        ['17:00', false, { time: '17:00' }],
        ['0:15', true, { time: '00:15' }],
        ['7:30', false, { time: '07:30' }],
        ['7', false, { time: '07:00' }],
        ['7:30', true, { ask: ['07:30', '19:30'] }],
        ['3:00', false, { ask: ['03:00', '15:00'] }],
        ['7:30 PM', false, { time: '19:30' }],
        ['12:15 am', false, { time: '00:15' }],
        ['12 p.m.', false, { time: '12:00' }],
        ['7.45a', false, { time: '07:45' }],
        ['7:30:00 AM', false, { time: '07:30' }],
        ['Noon', false, { time: '12:00' }],
        ['730', false, { time: '07:30' }],
        ['730', true, { ask: ['07:30', '19:30'] }],
        ['1230', true, { time: '12:30' }],
        ['midnight', false, { time: '00:00' }],
        ['12 noon', true, { time: '12:00' }],
        ['', false, { bad: 'Starts is empty.' }],
        ['13:00 PM', false, { bad: '"13:00 PM" isn\'t a time. Write it like 7:30 AM.' }],
        ['24:00', false, { bad: '"24:00" isn\'t a time. Write it like 7:30 AM.' }],
        ['7:75', false, { bad: '"7:75" isn\'t a time. Write it like 7:30 AM.' }],
        [1.5, false, { bad: '"1.5" isn\'t a time. Write it like 7:30 AM.' }],
        [null, false, { bad: 'Starts is empty.' }]
    ])('IMPORT-10 the time %p (12-hour sheet: %p) reads as %p', (cell, twelve, expected) => {
        const p = weekRow('Monday', cell, twelve);
        const asked = p.questions.find((q) => q.id.startsWith('time:'));
        const read = asked ? { ask: asked.choices.map((c) => c.value) } : p.steps.blocks.length ? { time: p.steps.blocks[0].block.start } : { bad: texts(section(p, 'usualWeek').problems)[0].replace('Row 2: ', '') };
        expect(read).toEqual(expected);
    });

    test.each([
        ['Monday', [1]],
        ['mon', [1]],
        ['Mon-Fri', [1, 2, 3, 4, 5]],
        ['Monday to Friday', [1, 2, 3, 4, 5]],
        ['weekdays', [1, 2, 3, 4, 5]],
        ['Tue - Thu', [2, 3, 4]],
        ['Mon, Wed & Fri', [1, 3, 5]],
        ['Tuesday and Thursday', [2, 4]],
        ['Sat', [6]],
        ['Fri-Mon', null],
        ['M', null],
        ['Funday', null],
        ['Mon-Funday', null],
        ['', null]
    ])('IMPORT-10 the days %p read as %p', (cell, expected) => {
        const p = weekRow(cell, '08:00');
        expect(p.steps.blocks.length ? p.steps.blocks.map((s) => s.block.weekday) : null).toEqual(expected);
        if (!expected) expect(texts(section(p, 'usualWeek').problems)).toEqual([`Row 2: "${cell}" isn't a day Kvell can read. Write a day such as Monday, or days such as Monday to Friday.`]);
    });

    test('IMPORT-10 days and times said back plainly', () => {
        const said = (days, start) => texts(section(weekRow(days, start), 'usualWeek').adds);
        expect(said('Fri, Mon, Tue, Wed, Thu', '00:05')).toEqual(["Row 2: add Eli Newman's Monday to Friday, break 12:05 AM to 11:55 PM."]);
        expect(said('Wed, Mon', '12:00')).toEqual(["Row 2: add Eli Newman's Monday and Wednesday, break 12:00 PM to 11:55 PM."]);
        expect(said('Mon, Wed, Fri', '08:00')).toEqual(["Row 2: add Eli Newman's Monday, Wednesday and Friday, break 8:00 AM to 11:55 PM."]);
        expect(said('Tue', '08:00')).toEqual(["Row 2: add Eli Newman's Tuesday, break 8:00 AM to 11:55 PM."]);
        // A name matches ignoring case and extra spaces.
        expect(texts(section(plan({ Teachers: [TEACHERS, ['  Ana   EXAMPLE ', 'Lead']] }), 'teachers').same)).toEqual(['Row 2: Ana   EXAMPLE']);
    });
});

describe('IMPORT-11 saving in order, each phase found again by name', () => {
    test('IMPORT-11 new age groups, rooms and teachers are found by name in the records reloaded after the phase before', () => {
        const before = empty();
        const p = planImport({
            files: [file({ 'Age groups': [AGE, ['Twos', 6]], Rooms: [ROOMS, ['Robins', 'Twos', 12]], Teachers: [TEACHERS, ['Eli Newman', 'Lead']], 'Usual week': [WEEK, ['Eli Newman', 'Mon', 'Room', 'Robins', '08:00', '12:00'], ['Eli Newman', 'Mon', 'Break', null, '10:00', '10:15']] })],
            data: before,
            today: MONDAY
        });
        expect(phaseChanges('ageGroups', p, before).changes.map((c) => c.record)).toEqual([{ name: 'Twos', childrenPerTeacher: 6, napChildrenPerTeacher: null }]);
        const afterGroups = { ...before, ageGroups: [{ id: 'g1', name: 'Twos', childrenPerTeacher: 6 }] };
        expect(phaseOutcome('ageGroups', p, afterGroups, phaseChanges('ageGroups', p, before).changes)).toEqual({ saved: [2], notSaved: [] });
        const rooms = phaseChanges('rooms', p, afterGroups).changes;
        expect(rooms.map((c) => c.record)).toEqual([{ name: 'Robins', childCount: 12, displayOrder: 1, active: true, napStart: null, napEnd: null, ageGroupIds: ['g1'] }]);
        const afterRooms = { ...afterGroups, rooms: [{ id: 'r1', name: 'Robins', childCount: 12, displayOrder: 1, active: true, napStart: null, napEnd: null, ageGroupIds: ['g1'] }] };
        expect(phaseOutcome('rooms', p, afterRooms, rooms)).toEqual({ saved: [2], notSaved: [] });
        // Before its teacher is saved, a block has nothing to name: it is left out, not sent.
        expect(phaseChanges('blocks', p, afterRooms)).toEqual({ changes: [], skipped: [2, 3] });
        const teachers = phaseChanges('teachers', p, afterRooms).changes;
        const afterTeachers = { ...afterRooms, teachers: [{ id: 't1', name: 'Eli Newman', role: 'lead', active: true, qualifiedLead: false }] };
        expect(phaseOutcome('teachers', p, afterTeachers, teachers)).toEqual({ saved: [2], notSaved: [] });
        const blocks = phaseChanges('blocks', p, afterTeachers).changes;
        expect(blocks.map((c) => [c.record.teacherId, c.record.roomId, c.record.kind])).toEqual([['t1', 'r1', 'room'], ['t1', null, 'break']]);
        const afterBlocks = { ...afterTeachers, usualBlocks: [{ id: 'u1', teacherId: 't1', kind: 'room', roomId: 'r1', weekday: 1, start: '08:00', end: '12:00', effectiveFrom: MONDAY }] };
        expect(phaseOutcome('blocks', p, afterBlocks, blocks)).toEqual({ saved: [2], notSaved: [3] });
    });

    test('IMPORT-11 a change counts as saved only when the records hold its values; an ended block when it ends or is gone', () => {
        const data = smallCenter();
        data.usualBlocks.push({ id: 'b-later', teacherId: 't-ana', kind: 'break', weekday: 1, start: '12:00', end: '12:30', effectiveFrom: '2026-12-21' });
        const p = plan({ 'Age groups': [AGE, ['Toddlers', 5]], Rooms: [ROOMS, ['Pre-K', 'Toddlers', 10]], 'Usual week': [WEEK, ['Ana Example', 'Monday', 'Room', 'Toddlers', '08:00', '17:00']] }, { data, answers: { 'week:t-ana': 'replace' } });
        const groups = phaseChanges('ageGroups', p, data).changes;
        expect(phaseOutcome('ageGroups', p, data, groups)).toEqual({ saved: [], notSaved: [2] });
        expect(phaseOutcome('ageGroups', p, { ...data, ageGroups: data.ageGroups.map((g) => (g.id === 'tod' ? { ...g, childrenPerTeacher: 5 } : g)) }, groups)).toEqual({ saved: [2], notSaved: [] });
        const rooms = phaseChanges('rooms', p, data).changes;
        expect(phaseOutcome('rooms', p, data, rooms)).toEqual({ saved: [], notSaved: [2] });
        const ends = phaseChanges('blocks', p, data).changes.slice(1);
        expect(phaseOutcome('blocks', p, data, ends)).toEqual({ saved: [], notSaved: [2, 2] });
        const ended = { ...data, usualBlocks: data.usualBlocks.filter((b) => b.id !== 'b-later').map((b) => (b.id === 'b1' ? { ...b, effectiveUntil: '2026-12-06' } : b)) };
        expect(phaseOutcome('blocks', p, ended, ends)).toEqual({ saved: [2, 2], notSaved: [] });
    });
});

describe('IMPORT-31 the import reads the substitute role', () => {
    test('IMPORT-31 "Substitute", "Sub", "Supply teacher", "On call" and the center\'s own word read as substitute; a substitute needs no usual week', () => {
        const sheets = { Teachers: [TEACHERS, ['Eli Newman', 'Substitute'], ['Fay Rowe', 'sub'], ['Gus Hale', 'Supply teacher'], ['Hal Ives', 'On call'], ['Ivy Jun', 'Relief']] };
        const p = plan(sheets, { words: { substitute: 'relief' } });
        expect(p.questions).toEqual([]);
        expect(p.steps.teachers.map((x) => x.record.role)).toEqual(['substitute', 'substitute', 'substitute', 'substitute', 'substitute']);
        expect(texts(section(p, 'teachers').adds)[0]).toBe('Row 2: add Eli Newman, relief.');
        expect(texts(section(p, 'teachers').problems)).toEqual([]);
    });
});

describe('IMPORT-33 a one-sheet roster adds the teachers and places them', () => {
    const ROSTER = ['Name', 'Role', 'Room'];

    test('IMPORT-33 a sheet is a roster by its name, a Teachers sheet with a room, or columns naming a teacher and a room with their details or no times; teacher, days, room and times alone stay the usual week', () => {
        const kinds = (sheets) => plan(sheets).sections.map((s) => [s.sheet, s.kind]);
        expect(kinds({ Roster: [['Teacher', 'Classroom'], ['Eli Newman', 'Pre-K']] })).toEqual([['Roster', 'roster']]);
        expect(kinds({ Teachers: [ROSTER, ['Eli Newman', 'Lead', 'Pre-K']] })).toEqual([['Teachers', 'roster']]);
        expect(kinds({ 'Fall staff': [ROSTER, ['Eli Newman', 'Lead', 'Pre-K']] })).toEqual([['Fall staff', 'roster']]);
        expect(kinds({ Sheet1: [['Teacher', 'Days', 'Room'], ['Eli Newman', 'Mon', 'Pre-K']] })).toEqual([['Sheet1', 'roster']]);
        expect(kinds({ Sheet1: [['Name', 'Room', 'Email', 'Starts', 'Ends'], ['Eli Newman', 'Pre-K', null, '08:00', '12:00']] })).toEqual([['Sheet1', 'roster']]);
        // As before: a usual week (by its columns or its name), a Teachers sheet with no room, a Rooms sheet.
        expect(kinds({ Sheet1: [['Teacher', 'Days', 'Room', 'Starts', 'Ends'], ['Ana Example', 'Mon', 'Toddlers', '07:00', '18:00']] })).toEqual([['Sheet1', 'usualWeek']]);
        expect(kinds({ 'Usual week': [['Teacher', 'Days', 'Room', 'Role', 'Starts', 'Ends']] })).toEqual([['Usual week', 'usualWeek']]);
        expect(kinds({ Staff: [['Name', 'Role', 'Email']] })).toEqual([['Staff', 'teachers']]);
        expect(kinds({ Sheet1: [['Classroom', 'Lead teacher', 'Children']] })).toEqual([['Sheet1', 'rooms']]);
    });

    test('IMPORT-33 each row adds or updates its teacher as the Teachers sheet does, and places them; a teacher on several rows keeps the first row\'s details, a difference said', () => {
        const data = smallCenter({ usualBlocks: [] });
        const p = plan({ Roster: [[...ROSTER, 'Days', 'Email'], ['Eli Newman', 'Assistant', 'Pre-K', 'Mon-Wed', 'eli@example.invalid'], ['Eli Newman', 'Lead', 'Toddlers', 'Thu, Fri', 'eli@example.invalid'], ['Ana Example', 'Lead', 'Toddlers', null, 'ana@example.invalid'], ['Ben Sample', null, 'pre-k ']] }, { data });
        const s = section(p, 'roster');
        expect(texts(s.adds)).toEqual([
            'Row 2: add Eli Newman, assistant.',
            "Row 2: add Eli Newman's Monday to Wednesday, Pre-K 7:00 AM to 6:00 PM (the center's hours).",
            "Row 3: add Eli Newman's Thursday and Friday, Toddlers 7:00 AM to 6:00 PM (the center's hours).",
            "Row 4: add Ana Example's Monday to Friday, Toddlers 7:00 AM to 6:00 PM (the center's hours).",
            "Row 5: add Ben Sample's Monday to Friday, Pre-K 7:00 AM to 6:00 PM (the center's hours)."
        ]);
        expect(texts(s.changes)).toEqual(['Row 4: Ana Example: email from none to ana@example.invalid.']);
        expect(texts(s.problems)).toEqual(["Row 3: Eli Newman's role differs from row 2, so Kvell used row 2."]);
        expect(p.steps.teachers.map((x) => x.record)).toEqual([
            { name: 'Eli Newman', active: true, qualifiedLead: false, role: 'assistant', email: 'eli@example.invalid' },
            { id: 't-ana', email: 'ana@example.invalid' }
        ]);
        // IMPORT-15: each placement keeps its sheet and row.
        expect(p.steps.blocks.map((x) => [x.block.teacher, x.block.room, x.block.weekday, x.from])).toContainEqual([{ name: 'Eli Newman' }, { id: 'r-tod' }, 4, { file: 'center.xlsx', sheet: 'Roster', row: 3 }]);
        expect(p.steps.blocks).toHaveLength(15);
    });

    test('IMPORT-33 IMPORT-9 a teacher who waits on a question waits on every row; one not added is said on their later rows; a Teachers sheet\'s details come first', () => {
        const p = plan({
            Teachers: [TEACHERS, ['Gus Hale', 'Float', null, 'gus@example.invalid']],
            Roster: [[...ROSTER, 'Email'], ['Roster example (example)', 'Lead', 'Pre-K'], ['Eli Newman', 'Asst', 'Pre-K'], ['Eli Newman', 'Asst', 'Toddlers'], ['Fay Rowe', null, 'Pre-K'], ['Fay Rowe', 'Lead', 'Toddlers'], ['Gus Hale', 'Lead', 'Pre-K', 'other@example.invalid']]
        }, { data: smallCenter({ usualBlocks: [] }) });
        const s = section(p, 'roster');
        expect(s.waiting).toEqual([3, 4]);
        expect(texts(s.problems)).toEqual([
            'Row 5: "Fay Rowe" has no role. Write lead, assistant, float, substitute or admin.',
            'Row 6: skipped, because "Fay Rowe" wasn\'t added (Roster, row 5).',
            "Row 7: Gus Hale's role and email differ from Teachers, row 2, so Kvell used Teachers, row 2."
        ]);
        expect(texts(s.same)).toEqual(['Row 2: template example, skipped.']);
        expect(p.steps.teachers.map((x) => [x.record.name, x.record.role])).toEqual([['Gus Hale', 'float']]);
        expect(p.steps.blocks.map((x) => x.block.teacher.name)).toEqual(['Gus Hale', 'Gus Hale', 'Gus Hale', 'Gus Hale', 'Gus Hale']);
    });

    test('IMPORT-33 IMPORT-11 a roster saves in the same order: the new teacher, found again by name, then their blocks', () => {
        const before = empty();
        before.center = { openTime: '08:00', closeTime: '16:00', openWeekdays: [1, 3] };
        before.rooms = [{ id: 'r1', name: 'Robins', childCount: 8, ageGroupIds: [] }];
        const p = planImport({ files: [file({ Roster: [ROSTER, ['Eli Newman', 'Lead', 'Robins']] })], data: before, today: MONDAY });
        expect(phaseChanges('blocks', p, before)).toEqual({ changes: [], skipped: [2, 2] });
        const after = { ...before, teachers: [{ id: 't1', name: 'Eli Newman', role: 'lead', active: true }] };
        expect(phaseChanges('blocks', p, after).changes.map((c) => [c.record.teacherId, c.record.roomId, c.record.weekday, c.record.start, c.record.end, c.from.sheet])).toEqual([
            ['t1', 'r1', 1, '08:00', '16:00', 'Roster'],
            ['t1', 'r1', 3, '08:00', '16:00', 'Roster']
        ]);
    });
});

describe('IMPORT-34 where a roster places each teacher', () => {
    const ROSTER = ['Name', 'Role', 'Room', 'Days', 'Starts', 'Ends'];
    const blocksOf = (p) => p.steps.blocks.map((x) => [x.block.room?.id ?? x.block.room?.name, x.block.weekday, x.block.start, x.block.end]);

    test('IMPORT-34 no days: the center\'s open weekdays; no times: the room\'s own hours, else the center\'s; a time given is used with the other from the hours', () => {
        const data = smallCenter({ usualBlocks: [] });
        data.center.openWeekdays = [1, 2, 3];
        data.rooms[1] = { ...data.rooms[1], openTime: '08:30' };
        const p = plan({ Roster: [ROSTER, ['Eli Newman', 'Lead', 'Pre-K'], ['Fay Rowe', 'Lead', 'Toddlers', 'Tue', null, '12:00 PM'], ['Gus Hale', 'Float', 'Toddlers', 'Monday', '9:00 AM', '11:00 AM']] }, { data });
        expect(blocksOf(p)).toEqual([
            ['r-pre', 1, '08:30', '18:00'],
            ['r-pre', 2, '08:30', '18:00'],
            ['r-pre', 3, '08:30', '18:00'],
            ['r-tod', 2, '07:00', '12:00'],
            ['r-tod', 1, '09:00', '11:00']
        ]);
        expect(texts(section(p, 'roster').problems)).toEqual([]);
    });

    test('IMPORT-34 IMPORT-9 a time with no AM or PM in a roster that writes them elsewhere is asked, once for its column', () => {
        const sheets = { Roster: [ROSTER, ['Eli Newman', 'Lead', 'Pre-K', 'Mon', '7:30', '3:00 PM'], ['Fay Rowe', 'Lead', 'Pre-K', 'Mon', '7:30']] };
        const asked = plan(sheets, { data: smallCenter({ usualBlocks: [] }) });
        expect(asked.questions.map((q) => [q.text, q.rows])).toEqual([['Starts "7:30" on the Roster sheet: morning or evening?', [2, 3]]]);
        const p = plan(sheets, { data: smallCenter({ usualBlocks: [] }), answers: { [asked.questions[0].id]: '07:30' } });
        expect(blocksOf(p)).toEqual([['r-pre', 1, '07:30', '15:00'], ['r-pre', 1, '07:30', '18:00']]);
    });

    test('IMPORT-34 days and times are read and refused as the usual week\'s are', () => {
        const p = plan({ Roster: [ROSTER, ['Eli Newman', 'Lead', 'Pre-K', 'Someday'], ['Fay Rowe', 'Lead', 'Pre-K', 'Mon', 'soon'], ['Gus Hale', 'Lead', 'Pre-K', 'Mon', '09:02'], ['Hal Ives', 'Lead', 'Pre-K', 'Mon', '12:00', '09:00']] }, { data: smallCenter({ usualBlocks: [] }) });
        expect(texts(section(p, 'roster').problems)).toEqual([
            'Row 2: "Someday" isn\'t a day Kvell can read. Write a day such as Monday, or days such as Monday to Friday.',
            'Row 3: "soon" isn\'t a time. Write it like 7:30 AM.',
            'Row 4: times must be on 5-minute marks (7:30, not 7:32).',
            'Row 5: it must end after it starts.'
        ]);
        expect(p.steps.teachers).toHaveLength(4);
        expect(p.steps.blocks).toEqual([]);
    });

    test('IMPORT-34 TEACH-50 a substitute needs no room; given one, they are placed as asked and stay a substitute; anyone else with no room is said', () => {
        const p = plan({ Roster: [ROSTER, ['Sam Sub', 'Substitute'], ['Sue Sub', 'Sub', 'Pre-K', 'Fri'], ['Eli Newman', 'Lead']] }, { data: smallCenter({ usualBlocks: [] }) });
        expect(p.steps.teachers.map((x) => [x.record.name, x.record.role])).toEqual([['Sam Sub', 'substitute'], ['Sue Sub', 'substitute'], ['Eli Newman', 'lead']]);
        expect(blocksOf(p)).toEqual([['r-pre', 5, '07:00', '18:00']]);
        expect(texts(section(p, 'roster').problems)).toEqual(["Row 4: no room, so Eli Newman isn't placed."]);
    });

    test('IMPORT-41 TEACH-61 an admin is read from Admin, Administrator or Director, and needs no room, as a substitute (D163)', () => {
        const p = plan({ Roster: [ROSTER, ['Ida Office', 'Admin'], ['Ira Office', 'Director', 'Pre-K', 'Fri'], ['Isa Office', 'administrator']] }, { data: smallCenter({ usualBlocks: [] }) });
        expect(p.steps.teachers.map((x) => [x.record.name, x.record.role])).toEqual([['Ida Office', 'admin'], ['Ira Office', 'admin'], ['Isa Office', 'admin']]);
        expect(blocksOf(p)).toEqual([['r-pre', 5, '07:00', '18:00']]);
        expect(texts(section(p, 'roster').problems)).toEqual([]);
    });

    test('IMPORT-34 with no times and a center with no hours yet, the teachers are added and nobody is placed, said once', () => {
        const data = empty();
        data.rooms = [{ id: 'r1', name: 'Robins', childCount: 8, ageGroupIds: [] }];
        const p = plan({ Roster: [ROSTER, ['Eli Newman', 'Lead', 'Robins'], ['Fay Rowe', 'Lead', 'Robins', 'Mon', '08:00', '12:00'], ['Gus Hale', 'Lead', 'Robins', null, '08:00']] }, { data });
        expect(p.steps.teachers).toHaveLength(3);
        expect(blocksOf(p)).toEqual([['r1', 1, '08:00', '12:00']]);
        expect(texts(section(p, 'roster').problems)).toEqual([
            "Rows 2, 4: no times, and the center has no opening and closing times yet, so these rows place nobody. Write the Starts and Ends, or add the center's hours in Setup and import the file again."
        ]);
    });

    test('IMPORT-34 IMPORT-7 a teacher whose week in Kvell differs is asked about, as on the usual week; one already the same is said', () => {
        const sheets = { Roster: [ROSTER, ['Ana Example', 'Lead', 'Toddlers', 'Monday'], ['Dov Test', 'Lead', 'Toddlers', 'Monday']] };
        const asked = plan(sheets);
        expect(texts(section(asked, 'roster').same)).toEqual(["Row 2: Ana Example's Monday, Toddlers 7:00 AM to 6:00 PM", 'Row 3: Dov Test']);
        // The question shows both weeks, and that the file's times are the center's hours.
        expect(asked.questions.map((q) => [q.id, q.text])).toEqual([['week:t-dov', "The file has a different usual schedule for Dov Test on Monday. The file: Toddlers 7:00 AM to 6:00 PM (the center's hours). Now: Pre-K 7:00 AM to 6:00 PM. Which one is right?"]]);
        const replaced = plan(sheets, { answers: { 'week:t-dov': 'replace' } });
        expect(texts(section(replaced, 'roster').changes)).toEqual(["Row 3: Dov Test's Monday Pre-K 7:00 AM to 6:00 PM ends yesterday."]);
    });

    test('IMPORT-34 IMPORT-7 a roster speaks only of rooms: the breaks and planning time Kvell holds are kept, not asked about or ended', () => {
        const data = smallCenter();
        data.usualBlocks.push({ id: 'b-brk', teacherId: 't-dov', kind: 'break', weekday: 1, start: '12:00', end: '12:30' }, { id: 'b-pln', teacherId: 't-dov', kind: 'planning', weekday: 2, start: '13:00', end: '14:00' });
        const sheets = { Roster: [ROSTER, ['Dov Test', 'Lead', 'Toddlers', 'Mon, Tue']] };
        // Tuesday holds only planning time, so only Monday's room differs.
        const asked = plan(sheets, { data });
        expect(asked.questions.map((q) => q.id)).toEqual(['week:t-dov']);
        const replaced = plan(sheets, { data, answers: { 'week:t-dov': 'replace' } });
        expect(replaced.steps.ends.map((x) => x.block.id)).toEqual(['b4']);
        expect(blocksOf(replaced)).toEqual([['r-tod', 1, '07:00', '18:00'], ['r-tod', 2, '07:00', '18:00']]);
    });

    test('IMPORT-34 a roster and a usual week in one file make one week per teacher', () => {
        const p = plan({ Roster: [ROSTER, ['Eli Newman', 'Lead', 'Pre-K', 'Mon']], 'Usual week': [WEEK, ['Eli Newman', 'Mon', 'Break', null, '12:00', '12:30'], ['Eli Newman', 'Mon', 'Room', 'Pre-K', '07:00', '18:00']] }, { data: smallCenter({ usualBlocks: [] }) });
        expect(p.steps.blocks.map((x) => x.block.kind)).toEqual(['break', 'room']);
        expect(texts(section(p, 'roster').problems)).toEqual(['Row 2: Monday repeats Usual week, row 3, so Kvell used it once.']);
    });
});

describe('IMPORT-35 a room the roster names that Kvell won\'t have is asked about', () => {
    const ROSTER = ['Name', 'Role', 'Room'];
    const sheets = { Roster: [ROSTER, ['Eli Newman', 'Lead', 'Sunflowers'], ['Fay Rowe', 'Lead', 'sunflowers'], ['Gus Hale', 'Lead', 'Pre-K']] };
    const data = () => smallCenter({ usualBlocks: [] });

    test('IMPORT-35 add it as a new room, it is one of yours, or leave it out; asked once for every row naming it, and the rows wait', () => {
        const asked = plan(sheets, { data: data() });
        expect(asked.questions.map((q) => [q.id, q.text, q.choices.map((c) => c.label), q.rows])).toEqual([
            ['roster-room:sunflowers', '"Sunflowers" isn\'t one of your rooms. What is it?', ['A new room: add it', 'Leave it out: add the teachers without placing them there'], [2, 3]]
        ]);
        expect(section(asked, 'roster').waiting).toEqual([2, 3]);
        expect(asked.steps.teachers).toHaveLength(3);
        // Only the rooms it could be a typo of are offered, the closest first.
        const data2 = data();
        data2.rooms.push({ id: 'r-tod2', name: 'Toddlers 2', childCount: 8, ageGroupIds: ['tod'] }, { id: 'r-far', name: 'Tiddly', childCount: 8, ageGroupIds: ['tod'] });
        const typos = { Roster: [ROSTER, ['Eli Newman', 'Lead', 'Todlers'], ['Fay Rowe', 'Lead', 'todlers '], ['Gus Hale', 'Lead', 'Pre-K']] };
        // Rooms numbered differently are two rooms, not a typo.
        data2.rooms.push({ id: 'r-pre1', name: 'Pre-K 1', childCount: 8, ageGroupIds: ['pre'] });
        expect(plan({ Roster: [ROSTER, ['Eli Newman', 'Lead', 'Pre-K 2']] }, { data: data2 }).questions[0].choices.map((c) => c.value)).toEqual(['new', 'is:r-pre', 'skip']);
        expect(plan(typos, { data: data2 }).questions.map((q) => q.choices.map((c) => [c.value, c.label]))).toEqual([
            [['new', 'A new room: add it'], ['is:r-tod', "It's Toddlers"], ['is:r-tod2', "It's Toddlers 2"], ['skip', 'Leave it out: add the teachers without placing them there']]
        ]);
        const typo = plan(typos, { data: data2, answers: { 'roster-room:todlers': 'is:r-tod' } });
        expect(typo.steps.blocks.filter((x) => x.block.weekday === 1).map((x) => [x.block.teacher.name, x.block.room])).toEqual([['Eli Newman', { id: 'r-tod' }], ['Fay Rowe', { id: 'r-tod' }], ['Gus Hale', { id: 'r-pre' }]]);
        const left = plan(sheets, { data: data(), answers: { 'roster-room:sunflowers': 'skip' } });
        expect([left.steps.teachers.length, left.steps.blocks.length, left.unanswered]).toEqual([3, 5, 0]);
        expect(texts(section(left, 'roster').same)).toEqual(['Row 2: not placed in "Sunflowers", as you chose.', 'Row 3: not placed in "sunflowers", as you chose.']);
    });

    test('IMPORT-35 a typo\'s answer holds for a later row naming that room, even once a room the file adds in between is closer', () => {
        // The rooms offered for "Toddlerz" are Toddler, Toddlers and Toddlerss; "Toddlerx", added on row 3, is closer
        // than Toddlerss, so by row 4 it would be offered in its place. Row 4 still goes in Toddlerss, as answered.
        const held = smallCenter({ usualBlocks: [] });
        held.rooms = [
            { id: 'r-1', name: 'Toddler', childCount: 8, ageGroupIds: ['tod'] },
            { id: 'r-2', name: 'Toddlers', childCount: 8, ageGroupIds: ['tod'] },
            { id: 'r-3', name: 'Toddlerss', childCount: 8, ageGroupIds: ['tod'] },
            { id: 'r-4', name: 'Toddles', childCount: 8, ageGroupIds: ['tod'] }
        ];
        const roster = { Roster: [ROSTER, ['Eli Newman', 'Lead', 'Toddlerz'], ['Fay Rowe', 'Lead', 'Toddlerx'], ['Gus Hale', 'Lead', 'Toddlerz']] };
        expect(plan(roster, { data: held }).questions[0].choices.map((c) => c.value)).toEqual(['new', 'is:r-1', 'is:r-2', 'is:r-3', 'skip']);
        const answers = { 'roster-room:toddlerz': 'is:r-3', 'roster-room:toddlerx': 'new', 'roster-room-children:toddlerx': '5', 'roster-room-group:toddlerx': 'none' };
        const p = plan(roster, { data: held, answers });
        expect(p.unanswered).toBe(0);
        expect(p.steps.blocks.filter((x) => x.block.weekday === 1).map((x) => [x.block.teacher.name, x.block.room])).toEqual([
            ['Eli Newman', { id: 'r-3' }],
            ['Fay Rowe', { name: 'Toddlerx' }],
            ['Gus Hale', { id: 'r-3' }]
        ]);
    });

    test('IMPORT-35 a new room asks its number of children (typed) and its age group, then is added once and saved before the teachers\' blocks name it', () => {
        const answers = { 'roster-room:sunflowers': 'new' };
        const asked = plan(sheets, { data: data(), answers });
        expect(asked.questions.slice(1).map((q) => [q.id, q.text, q.number ?? false, q.choices.map((c) => c.label)])).toEqual([
            ['roster-room-children:sunflowers', 'How many children are in "Sunflowers"? A new room needs its number of children.', true, []],
            ['roster-room-group:sunflowers', 'Which age group is "Sunflowers"?', false, ['Toddlers', 'Pre-K', 'Infants', 'None for now (add one in Rooms)']]
        ]);
        expect(plan(sheets, { data: data(), answers: { ...answers, 'roster-room-children:sunflowers': 'lots', 'roster-room-group:sunflowers': 'tod' } }).questions[1]).toMatchObject({ answer: undefined, given: 'lots' });
        // FILE-4: no more than the Rooms screen keeps.
        expect(plan(sheets, { data: data(), answers: { ...answers, 'roster-room-children:sunflowers': '10000', 'roster-room-group:sunflowers': 'tod' } }).questions[1]).toMatchObject({ answer: undefined, given: '10000' });
        expect(plan(sheets, { data: data(), answers: { ...answers, 'roster-room-children:sunflowers': '9999', 'roster-room-group:sunflowers': 'tod' } }).questions[1]).toMatchObject({ answer: 9999 });
        const p = plan(sheets, { data: data(), answers: { ...answers, 'roster-room-children:sunflowers': ' 12 ', 'roster-room-group:sunflowers': 'tod' } });
        expect(p.unanswered).toBe(0);
        expect(p.steps.rooms.map((x) => [x.record, x.groups, x.from])).toEqual([[{ name: 'Sunflowers', childCount: 12, displayOrder: 3, active: true, napStart: null, napEnd: null }, [{ id: 'tod' }], { file: 'center.xlsx', sheet: 'Roster', row: 2 }]]);
        expect(texts(section(p, 'roster').adds).slice(0, 2)).toEqual(['Row 2: add Eli Newman, lead.', 'Row 2: add the room Sunflowers, Toddlers, 12 children.']);
        expect(p.steps.blocks.filter((x) => x.block.weekday === 1).map((x) => x.block.room)).toEqual([{ name: 'Sunflowers' }, { name: 'Sunflowers' }, { id: 'r-pre' }]);
        const saved = { ...data(), rooms: [...data().rooms, { id: 'r-sun', name: 'Sunflowers', childCount: 12, ageGroupIds: ['tod'] }], teachers: [...data().teachers, { id: 't-eli', name: 'Eli Newman' }, { id: 't-fay', name: 'Fay Rowe' }, { id: 't-gus', name: 'Gus Hale' }] };
        expect(phaseChanges('rooms', p, data()).changes.map((c) => c.record.ageGroupIds)).toEqual([['tod']]);
        expect(phaseChanges('blocks', p, saved).changes.filter((c) => c.record.weekday === 1).map((c) => [c.record.teacherId, c.record.roomId])).toEqual([['t-eli', 'r-sun'], ['t-fay', 'r-sun'], ['t-gus', 'r-pre']]);
    });

    test('IMPORT-35 with no age groups yet, only the children are asked, and the new room is said to need one', () => {
        const centerData = empty();
        centerData.center = { openTime: '08:00', closeTime: '17:00' };
        const p = plan({ Roster: [ROSTER, ['Eli Newman', 'Lead', 'Robins']] }, { data: centerData, answers: { 'roster-room:robins': 'new', 'roster-room-children:robins': '0' } });
        expect(p.questions.map((q) => q.id)).toEqual(['roster-room:robins', 'roster-room-children:robins']);
        expect(p.steps.rooms.map((x) => [x.record.name, x.record.childCount, x.record.displayOrder, x.groups])).toEqual([['Robins', 0, 1, []]]);
        expect(texts(section(p, 'roster').problems)).toEqual(['Row 2: "Robins" has no age group. Add one in Rooms.']);
        expect(p.steps.blocks).toHaveLength(5);
        // A misspelling of a room the roster itself adds is offered that room.
        const typo = { Roster: [ROSTER, ['Eli Newman', 'Lead', 'Robins'], ['Fay Rowe', 'Lead', 'Robbins']] };
        const answers = { 'roster-room:robins': 'new', 'roster-room-children:robins': '6' };
        expect(plan(typo, { data: centerData, answers }).questions[2].choices.map((c) => c.value)).toEqual(['new', 'is:robins', 'skip']);
        const same = plan(typo, { data: centerData, answers: { ...answers, 'roster-room:robbins': 'is:robins' } });
        expect([same.steps.rooms.length, same.steps.blocks.map((x) => x.block.room.name)]).toEqual([1, Array(10).fill('Robins')]);
    });

    test('IMPORT-35 a room the file\'s Rooms sheet adds is used, and one it couldn\'t add is said, not asked', () => {
        const p = plan({ Rooms: [ROOMS, ['Robins', 'Infants', 6], ['Wrens', 'Infants']], Roster: [ROSTER, ['Eli Newman', 'Lead', 'robins'], ['Fay Rowe', 'Lead', 'Wrens']] }, { data: data() });
        expect(p.questions).toEqual([]);
        expect(p.steps.blocks.filter((x) => x.block.weekday === 1).map((x) => x.block.room)).toEqual([{ name: 'Robins' }]);
        expect(texts(section(p, 'roster').problems)).toEqual(['Row 3: skipped, because "Wrens" wasn\'t added (Rooms, row 3).']);
    });
});

describe('IMPORT-36 the columns Kvell doesn\'t read are named', () => {
    test('IMPORT-36 every sheet read lists its headings no column reads; a sheet with none lists nothing', () => {
        const p = plan({ Roster: [['Name', 'Role', 'Room', 'Shirt size', null, 'Notes'], ['Eli Newman', 'Lead', 'Pre-K', 'M', null, 'x']], Teachers: [['Name', 'Role', 'Days']], 'Age groups': [AGE] });
        expect(p.unread).toEqual([
            { file: 'center.xlsx', sheet: 'Roster', columns: ['Shirt size', 'Notes'] },
            { file: 'center.xlsx', sheet: 'Teachers', columns: ['Days'] }
        ]);
        // A sheet skipped as a whole is named as not read instead (IMPORT-5).
        expect(plan({ Rooms: [['Room', 'Paint colour']] }).unread).toEqual([]);
    });
});

describe('IMPORT-33 IMPORT-34 IMPORT-35 a roster never makes up a week Kvell already holds', () => {
    const ROSTER = ['Name', 'Role', 'Room', 'Days', 'Starts', 'Ends'];
    // Ana is in Toddlers 7:30 to 3:30 every weekday, with a split Wednesday; the center is open 7 to 6.
    const held = () => {
        const data = smallCenter();
        const block = (id, weekday, start, end) => ({ id, teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday, start, end });
        data.usualBlocks = [block('a1', 1, '07:30', '15:30'), block('a2', 2, '07:30', '15:30'), block('a3a', 3, '07:30', '11:00'), block('a3b', 3, '12:00', '15:30'), block('a4', 4, '07:30', '15:30')];
        return data;
    };

    test('IMPORT-34 IMPORT-7 no days or times for a room Kvell already has them in: the days and blocks Kvell holds, the same, nothing asked', () => {
        const p = plan({ Roster: [ROSTER, ['Ana Example', 'Lead', 'Toddlers'], ['Ana Example', 'Lead', 'Toddlers', 'Wed']] }, { data: held() });
        expect(p.questions).toEqual([]);
        expect([p.steps.blocks, p.steps.ends]).toEqual([[], []]);
        expect(texts(section(p, 'roster').same)).toEqual([
            "Row 2: Ana Example's Monday, Tuesday and Thursday, Toddlers 7:30 AM to 3:30 PM",
            "Row 2: Ana Example's Wednesday, Toddlers 7:30 AM to 11:00 AM",
            "Row 2: Ana Example's Wednesday, Toddlers 12:00 PM to 3:30 PM"
        ]);
        expect(texts(section(p, 'roster').problems)).toEqual(['Row 3: Wednesday repeats row 2, so Kvell used it once.']);
    });

    test('IMPORT-34 IMPORT-7 a day Kvell holds nothing for them in that room is filled from the hours; a time given is used with the other from their block; the question shows both and whose hours', () => {
        const friday = plan({ Roster: [ROSTER, ['Ana Example', 'Lead', 'Toddlers', 'Thu, Fri']] }, { data: held() });
        expect(friday.questions).toEqual([]);
        expect(texts(section(friday, 'roster').adds)).toEqual(["Row 2: add Ana Example's Friday, Toddlers 7:00 AM to 6:00 PM (the center's hours)."]);
        const later = plan({ Roster: [ROSTER, ['Ana Example', 'Lead', 'Toddlers', 'Mon', '8:00 AM']] }, { data: held() });
        expect(later.questions.map((q) => q.text)).toEqual(['The file has a different usual schedule for Ana Example on Monday. The file: Toddlers 8:00 AM to 3:30 PM. Now: Toddlers 7:30 AM to 3:30 PM. Which one is right?']);
        const data = held();
        data.rooms[1] = { ...data.rooms[1], openTime: '08:30', closeTime: '17:00' };
        const moved = plan({ Roster: [ROSTER, ['Ana Example', 'Lead', 'Pre-K', 'Mon']] }, { data });
        expect(moved.questions.map((q) => q.text)).toEqual(["The file has a different usual schedule for Ana Example on Monday. The file: Pre-K 8:30 AM to 5:00 PM (the room's hours). Now: Toddlers 7:30 AM to 3:30 PM. Which one is right?"]);
    });

    test('IMPORT-34 a teacher\'s rows that would put them in two rooms at once are not placed, said in one line; rows with their own times that don\'t overlap are placed', () => {
        const p = plan({ Roster: [ROSTER, ['Eli Newman', 'Lead', 'Toddlers'], ['Eli Newman', 'Lead', 'Pre-K'], ['Fay Rowe', 'Lead', 'Toddlers', 'Mon', '7:00 AM', '12:00 PM'], ['Fay Rowe', 'Lead', 'Pre-K', 'Mon', '12:00 PM', '6:00 PM'], ['Gus Hale', 'Lead', 'Toddlers', 'Mon', '7:00 AM', '12:00 PM'], ['Gus Hale', 'Lead', 'Pre-K', 'Mon']] }, { data: smallCenter({ usualBlocks: [] }) });
        expect(texts(section(p, 'roster').problems)).toEqual([
            "Rows 2 and 3: Eli Newman would be in Toddlers and Pre-K at the same time (rows 2 and 3 took every day the center is open and the center's hours), so rows 2 and 3 aren't placed. Add days or times to place them.",
            "Rows 6 and 7: Gus Hale would be in Toddlers and Pre-K at the same time (row 7 took the center's hours), so row 7 isn't placed. Add days or times to place them."
        ]);
        expect(p.steps.blocks.map((x) => [x.block.teacher.name, x.block.room.id, x.block.start, x.block.end])).toEqual([
            ['Fay Rowe', 'r-tod', '07:00', '12:00'],
            ['Fay Rowe', 'r-pre', '12:00', '18:00'],
            ['Gus Hale', 'r-tod', '07:00', '12:00']
        ]);
        expect(p.steps.teachers).toHaveLength(3);
        const both = plan({ Roster: [ROSTER, ['Eli Newman', 'Lead', 'Toddlers', 'Mon', '7:00 AM', '12:00 PM'], ['Eli Newman', 'Lead', 'Pre-K', 'Mon', '11:00 AM', '1:00 PM']] }, { data: smallCenter({ usualBlocks: [] }) });
        expect(texts(section(both, 'roster').problems)).toEqual(["Rows 2 and 3: Eli Newman would be in Toddlers and Pre-K at the same time, so rows 2 and 3 aren't placed. Add days or times to place them."]);
    });

    test('IMPORT-34 R11 days the center is closed and times outside its hours (or the room\'s own) are placed with a warning, as the usual week places them (D39); a start after closing or an end before opening is said plainly', () => {
        const data = smallCenter({ usualBlocks: [] });
        data.rooms[1] = { ...data.rooms[1], openTime: '08:30' };
        const p = plan({
            Roster: [ROSTER, ['Eli Newman', 'Lead', 'Toddlers', 'Sat, Mon'], ['Fay Rowe', 'Lead', 'Toddlers', 'Tue', '6:00 AM', '2:00 PM'], ['Gus Hale', 'Lead', 'Pre-K', 'Tue', '8:00 AM', '2:00 PM'], ['Hal Ives', 'Lead', 'Toddlers', 'Wed', '7:00 PM'], ['Ivy Jun', 'Lead', 'Pre-K', 'Wed', null, '8:00 AM']]
        }, { data });
        expect(texts(section(p, 'roster').problems)).toEqual([
            "Row 2: the center is closed on Saturday, so it is saved in their usual week and counts only if the center opens on that day.",
            "Row 3: 6:00 AM to 2:00 PM is outside the center's hours (7:00 AM to 6:00 PM). It's placed; Kvell will show it as outside opening hours.",
            "Row 4: 8:00 AM to 2:00 PM is outside the room's hours (8:30 AM to 6:00 PM). It's placed; Kvell will show it as outside opening hours.",
            'Row 5: it starts at 7:00 PM, after the center closes at 6:00 PM. Write the Ends.',
            'Row 6: it ends at 8:00 AM, before the room opens at 8:30 AM. Write the Starts.'
        ]);
        expect(p.steps.blocks.map((x) => [x.block.teacher.name, x.block.weekday, x.block.start, x.block.end])).toEqual([
            ['Eli Newman', 1, '07:00', '18:00'],
            ['Eli Newman', 6, '07:00', '18:00'],
            ['Fay Rowe', 2, '06:00', '14:00'],
            ['Gus Hale', 2, '08:00', '14:00']
        ]);
        // The same rows on a usual week are placed too, as before: the roster now matches it.
        const week = plan({ 'Usual week': [WEEK, ['Ana Example', 'Tue', 'Room', 'Toddlers', '06:00', '14:00'], ['Ana Example', 'Sat', 'Room', 'Toddlers', '08:00', '12:00']] }, { data: smallCenter({ usualBlocks: [] }) });
        expect(week.steps.blocks.map((x) => [x.block.weekday, x.block.start])).toEqual([[2, '06:00'], [6, '08:00']]);
    });

    test('IMPORT-34 a roster row and a usual-week row in the same file that would overlap: the row with filled-in times gives way; both, when each gave its own', () => {
        const data = () => smallCenter({ usualBlocks: [] });
        const p = plan({ Roster: [ROSTER, ['Ana Example', 'Lead', 'Toddlers']], 'Usual week': [WEEK, ['Ana Example', 'Tue', 'Room', 'Pre-K', '08:00', '12:00']] }, { data: data() });
        expect(texts(section(p, 'roster').problems)).toEqual(["Row 2 and Usual week, row 2: Ana Example would be in Toddlers and Pre-K at the same time (row 2 took every day the center is open and the center's hours), so row 2 isn't placed on Tuesday. Add days or times to place them."]);
        expect(p.steps.blocks.map((x) => [x.block.room.id, x.block.weekday])).toEqual([['r-pre', 2], ['r-tod', 1], ['r-tod', 3], ['r-tod', 4], ['r-tod', 5]]);
        const both = plan({ Roster: [ROSTER, ['Ana Example', 'Lead', 'Toddlers', 'Tue', '07:00', '10:00']], 'Usual week': [WEEK, ['Ana Example', 'Tue', 'Room', 'Pre-K', '08:00', '12:00']] }, { data: data() });
        expect(texts(section(both, 'roster').problems)).toEqual(["Row 2 and Usual week, row 2: Ana Example would be in Toddlers and Pre-K at the same time, so row 2 and Usual week, row 2 aren't placed. Add days or times to place them."]);
        expect(both.steps.blocks).toEqual([]);
        // The same room and times on both sheets is one block, not an overlap.
        const same = plan({ Roster: [ROSTER, ['Ana Example', 'Lead', 'Pre-K', 'Tue', '08:00', '12:00']], 'Usual week': [WEEK, ['Ana Example', 'Tue', 'Room', 'Pre-K', '08:00', '12:00']] }, { data: data() });
        expect(same.steps.blocks).toHaveLength(1);
    });

    test('IMPORT-34 the overlap line says what each row took: Kvell\'s own block in that room, or the room\'s hours', () => {
        const data = smallCenter({ usualBlocks: [{ id: 'k1', teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 1, start: '07:30', end: '15:30' }] });
        data.rooms[1] = { ...data.rooms[1], openTime: '08:30' };
        const p = plan({ Roster: [ROSTER, ['Ana Example', 'Lead', 'Toddlers', 'Mon'], ['Ana Example', 'Lead', 'Pre-K', 'Mon']] }, { data });
        expect(texts(section(p, 'roster').problems)).toEqual(["Rows 2 and 3: Ana Example would be in Toddlers and Pre-K at the same time (row 2 took the times Kvell holds for them in Toddlers; row 3 took the room's hours), so rows 2 and 3 aren't placed. Add days or times to place them."]);
    });

    test('IMPORT-34 hours and blocks Kvell holds are read as times however they are stored, so a filled-in time is HH:MM', () => {
        const data = smallCenter({ usualBlocks: [{ id: 'k1', teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 1, start: '7:30', end: '15:30:00.000' }] });
        data.center = { ...data.center, openTime: '7:00', closeTime: '18:00:00.000' };
        const p = plan({ Roster: [ROSTER, ['Ana Example', 'Lead', 'Toddlers', 'Mon, Tue']] }, { data });
        expect(p.questions).toEqual([]);
        expect(p.steps.blocks.map((x) => [x.block.weekday, x.block.start, x.block.end])).toEqual([[2, '07:00', '18:00']]);
        expect(texts(section(p, 'roster').same)).toEqual(["Row 2: Ana Example's Monday, Toddlers 7:30 AM to 3:30 PM"]);
    });

    test('IMPORT-34 IMPORT-10 a repeated row is said once for the row, not once a day', () => {
        const p = plan({ Roster: [ROSTER, ['Eli Newman', 'Lead', 'Toddlers'], ['Eli Newman', 'Lead', 'toddlers']] }, { data: smallCenter({ usualBlocks: [] }) });
        expect(texts(section(p, 'roster').problems)).toEqual(['Row 3: Monday to Friday repeat row 2, so Kvell used them once.']);
        expect(p.steps.blocks).toHaveLength(5);
        const week = plan({ 'Usual week': [WEEK, ['Ana Example', 'Mon-Wed', 'Room', 'Pre-K', '08:00', '12:00'], ['Ana Example', 'Mon-Fri', 'Room', 'Pre-K', '08:00', '12:00']] }, { data: smallCenter({ usualBlocks: [] }) });
        expect(texts(section(week, 'usualWeek').problems)).toEqual(['Row 3: Monday to Wednesday repeat row 2, so Kvell used them once.']);
    });

    test('IMPORT-33 IMPORT-5 a What column, or days with starts and ends, keeps a sheet the usual week; a room column is only a whole heading', () => {
        const kinds = (sheets) => plan(sheets).sections.map((s) => s.kind);
        expect(kinds({ Sheet1: [['Teacher', 'Role', 'Days', 'What', 'Room', 'Starts', 'Ends']] })).toEqual(['usualWeek']);
        expect(kinds({ Sheet1: [['Name', 'Role', 'Days', 'Room', 'Starts', 'Ends']] })).toEqual(['usualWeek']);
        expect(kinds({ Sheet1: [['Name', 'Role', 'Classroom notes']] })).toEqual(['teachers']);
        expect(plan({ Teachers: [['Name', 'Role', 'Classroom notes']] }).unread).toEqual([{ file: 'center.xlsx', sheet: 'Teachers', columns: ['Classroom notes'] }]);
        expect(kinds({ Sheet1: [['Name', 'Role', 'Room name']] })).toEqual(['roster']);
    });

    test('IMPORT-35 the usual week can use a room the roster adds, or the room a roster\'s typo was matched to, and waits on its question', () => {
        const sheets = (room) => ({ Roster: [['Name', 'Role', 'Room'], ['Eli Newman', 'Lead', room]], 'Usual week': [WEEK, ['Ana Example', 'Tue', 'Room', room, '08:00', '12:00']] });
        const data = () => smallCenter({ usualBlocks: [] });
        expect(section(plan(sheets('Sunflowers'), { data: data() }), 'usualWeek').waiting).toEqual([2]);
        const added = plan(sheets('Sunflowers'), { data: data(), answers: { 'roster-room:sunflowers': 'new', 'roster-room-children:sunflowers': '9', 'roster-room-group:sunflowers': 'none' } });
        expect(added.steps.blocks.filter((x) => x.block.teacher.id === 't-ana').map((x) => x.block.room)).toEqual([{ name: 'Sunflowers' }]);
        const typo = plan(sheets('Todlers'), { data: data(), answers: { 'roster-room:todlers': 'is:r-tod' } });
        expect(typo.steps.blocks.filter((x) => x.block.teacher.id === 't-ana').map((x) => x.block.room)).toEqual([{ id: 'r-tod' }]);
        const left = plan(sheets('Sunflowers'), { data: data(), answers: { 'roster-room:sunflowers': 'skip' } });
        expect(texts(section(left, 'usualWeek').problems)).toEqual(['Row 2: skipped, because "Sunflowers" wasn\'t added (Roster, row 2).']);
    });

    test('IMPORT-35 IMPORT-10 rooms lettered differently are never offered as a typo; a room name over 80 characters is refused, on the roster and the Rooms sheet', () => {
        const data = smallCenter({ usualBlocks: [] });
        data.rooms.push({ id: 'r-a', name: 'Bears A', childCount: 8, ageGroupIds: ['tod'] });
        const offers = (room) => plan({ Roster: [['Name', 'Role', 'Room'], ['Eli Newman', 'Lead', room]] }, { data }).questions[0].choices.map((c) => c.value);
        expect(offers('Bears B')).toEqual(['new', 'skip']);
        expect(offers('Baers A')).toEqual(['new', 'is:r-a', 'skip']);
        const long = 'x'.repeat(81);
        const p = plan({ Rooms: [ROOMS, [long, 'Infants', 4]], Roster: [['Name', 'Role', 'Room'], ['Eli Newman', 'Lead', `y${long}`]] }, { data });
        expect(p.questions).toEqual([]);
        expect(texts(section(p, 'rooms').problems)).toEqual(['Row 2: the name is longer than 80 characters.']);
        expect(texts(section(p, 'roster').problems)).toEqual(["Row 2: the room name is longer than 80 characters, so it isn't placed."]);
    });
});

describe('IMPORT-37 how a row repeats, and availability (D154, D163)', () => {
    const REPEAT_WEEK = [...WEEK, 'Repeats', 'Dates'];
    const ROSTER = ['Name', 'Role', 'Room', 'Days', 'Starts', 'Ends', 'Repeats', 'Dates'];
    const data = () => smallCenter({ usualBlocks: [] });
    const blocks = (p) => p.steps.blocks.map((x) => x.block);

    test('IMPORT-37 R36 every week by default, or on chosen dates (no days needed)', () => {
        const p = plan({
            'Usual week': [
                REPEAT_WEEK,
                ['Ana Example', 'Mon', 'Room', 'Toddlers', '08:00', '12:00'],
                ['Ben Sample', 'Tue', 'Room', 'Toddlers', '08:00', '12:00', 'Every week'],
                ['Dov Test', null, 'Room', 'Pre-K', '13:00', '15:00', 'On chosen dates', '12/22/2026, Dec 15, 2026']
            ]
        }, { data: data() });
        expect(texts(section(p, 'usualWeek').problems)).toEqual([]);
        expect(blocks(p).map((b) => [b.teacher.id, b.weekday, b.repeats, b.dates])).toEqual([
            ['t-ana', 1, undefined, undefined],
            ['t-ben', 2, undefined, undefined],
            ['t-dov', null, 'dates', ['2026-12-15', '2026-12-22']]
        ]);
        expect(texts(section(p, 'usualWeek').adds)).toEqual([
            "Row 2: add Ana Example's Monday, Toddlers 8:00 AM to 12:00 PM.",
            "Row 3: add Ben Sample's Tuesday, Toddlers 8:00 AM to 12:00 PM.",
            "Row 4: add Dov Test's chosen dates, Pre-K 1:00 PM to 3:00 PM, on Tue, Dec 15 and Tue, Dec 22."
        ]);
    });

    test('IMPORT-43 R45 a row\'s Weeks, where schedules repeat over several weeks: the weeks it is in; all of them is every week; a week the cycle doesn\'t have leaves the row out', () => {
        const cycled = () => {
            const d = data();
            d.center = { ...d.center, cycleWeeks: 2 };
            return d;
        };
        const WEEKS = [...REPEAT_WEEK, 'Weeks'];
        const p = plan({
            'Usual week': [
                WEEKS,
                ['Ana Example', 'Mon', 'Room', 'Toddlers', '08:00', '12:00', '', '', '1'],
                // As a block's row says them on Teachers.
                ['Ben Sample', 'Tue', 'Room', 'Toddlers', '08:00', '12:00', '', '', 'Weeks 1 and 2'],
                ['Ben Sample', 'Thu', 'Room', 'Toddlers', '08:00', '12:00', '', '', 'Week 2'],
                ['Cara Float', 'Wed', 'Room', 'Toddlers', '08:00', '12:00', '', '', '3'],
                ['Dov Test', null, 'Room', 'Pre-K', '13:00', '15:00', 'On chosen dates', '12/22/2026', '2']
            ]
        }, { data: cycled() });
        expect(blocks(p).map((b) => [b.teacher.id, b.weekday, b.weeks])).toEqual([
            ['t-ana', 1, [1]],
            ['t-ben', 2, undefined],
            ['t-ben', 4, [2]],
            ['t-dov', null, undefined]
        ]);
        expect(texts(section(p, 'usualWeek').problems)).toEqual([
            'Row 5: Weeks "3" can\'t be read: write weeks from 1 to 2, such as 1, 3. The row was left out.',
            'Row 6: Weeks aren\'t read for a block on chosen dates, so Kvell left out "2".'
        ]);
        expect(texts(section(p, 'usualWeek').adds)[0]).toBe("Row 2: add Ana Example's Monday, Toddlers 8:00 AM to 12:00 PM, in week 1.");
        // While the center repeats every week, Weeks would make the row every week: it is left out, and what to do said.
        const weekly = plan({ 'Usual week': [WEEKS, ['Ana Example', 'Mon', 'Room', 'Toddlers', '08:00', '12:00', '', '', '1']] }, { data: data() });
        expect(blocks(weekly)).toEqual([]);
        expect(texts(section(weekly, 'usualWeek').problems)).toEqual([
            'Row 2: Weeks ("1") are read only when schedules repeat over several weeks. Choose how many in Setup, Your Center, then import again. The row was left out.'
        ]);
    });

    test('IMPORT-37 IMPORT-40 a repeat word Kvell doesn\'t know is asked, never guessed; every 2, 3 or 4 weeks isn\'t read and is said, never made every week; dates must be dates', () => {
        const sheets = {
            'Usual week': [
                REPEAT_WEEK,
                ['Ana Example', 'Mon', 'Room', 'Toddlers', '08:00', '12:00', 'Sometimes'],
                ['Ben Sample', 'Tue', 'Room', 'Toddlers', '08:00', '12:00', 'Every 2 weeks'],
                ['Cara Float', null, 'Room', 'Pre-K', '08:00', '12:00', 'On chosen dates', 'soon, 12/9/2026'],
                ['Dov Test', 'Fri', 'Room', 'Pre-K', '08:00', '12:00', 'every other week'],
                ['Ana Example', 'Thu', 'Room', 'Pre-K', '08:00', '12:00', 'Every 4 weeks']
            ]
        };
        const asked = plan(sheets, { data: data() });
        expect(asked.questions.map((q) => [q.id, q.text, q.choices.map((c) => c.value)])).toEqual([
            ['repeats:sometimes', 'How often does "Sometimes" on the Usual week sheet repeat?', ['weekly', 'dates']]
        ]);
        expect(texts(section(asked, 'usualWeek').problems)).toEqual([
            'Row 3: "Every 2 weeks" isn\'t read: Kvell repeats a usual schedule every week, or on chosen dates. The row was left out.',
            'Row 4: "soon" isn\'t a date Kvell can read. Write dates like 9/8/2026, separated by commas. The row was left out.',
            'Row 5: "every other week" isn\'t read: Kvell repeats a usual schedule every week, or on chosen dates. The row was left out.',
            'Row 6: "Every 4 weeks" isn\'t read: Kvell repeats a usual schedule every week, or on chosen dates. The row was left out.'
        ]);
        const answered = plan(sheets, { data: data(), answers: { 'repeats:sometimes': 'weekly' } });
        expect(blocks(answered).map((b) => [b.teacher.id, b.repeats])).toEqual([['t-ana', undefined]]);
    });

    test('IMPORT-42 an older sheet\'s Rotation and First date columns are still read: a filled one is left out and said, never made every week', () => {
        const p = plan({
            'Usual week': [
                ['Teacher', 'Days', 'What', 'Room', 'Starts', 'Ends', 'Rotation', 'Rotation start'],
                ['Ana Example', 'Mon', 'Room', 'Toddlers', '08:00', '12:00', 'Every week', ''],
                ['Ben Sample', 'Tue', 'Room', 'Toddlers', '08:00', '12:00', 'Fortnightly', ''],
                ['Dov Test', 'Fri', 'Room', 'Pre-K', '08:00', '12:00', '', '9/8/2026']
            ],
            Roster: [
                [...ROSTER.slice(0, 6), 'Cycle start'],
                ['Eli Newman', 'Lead', 'Pre-K', 'Tue', '08:00', '12:00', '12/1/2026']
            ]
        }, { data: data() });
        expect(texts(section(p, 'usualWeek').problems)).toEqual([
            'Row 3: "Fortnightly" isn\'t read: Kvell repeats a usual schedule every week, or on chosen dates. The row was left out.',
            'Row 4: A first date ("9/8/2026") isn\'t read: Kvell repeats a usual schedule every week, or on chosen dates, with no rotation. The row was left out.'
        ]);
        expect(texts(section(p, 'roster').problems)).toEqual(['Row 2: A first date ("12/1/2026") isn\'t read: Kvell repeats a usual schedule every week, or on chosen dates, with no rotation. The row was left out.']);
        expect(blocks(p).map((b) => [b.teacher.id, b.weekday])).toEqual([['t-ana', 1]]);
    });

    test('IMPORT-42 the template has no First date column', () => {
        const week = templateSheets().find((t) => t.name === 'Usual week');
        expect(week.columns.map((c) => c.header)).not.toContain('First date');
        expect(week.columns).toHaveLength(week.rows[0].length);
    });

    test('IMPORT-37 R37 "Available" is read as what a row is: it takes no room', () => {
        const p = plan({ 'Usual week': [REPEAT_WEEK, ['Cara Float', 'Mon, Wed', 'Available', 'Toddlers', '08:00', '12:00']] }, { data: data() });
        expect(blocks(p).map((b) => [b.kind, b.room, b.weekday])).toEqual([
            ['available', null, 1],
            ['available', null, 3]
        ]);
        expect(texts(section(p, 'usualWeek').problems)).toEqual(['Row 2: availability isn\'t in a room, so Kvell left out "Toddlers".']);
        expect(texts(section(p, 'usualWeek').adds)).toEqual(["Row 2: add Cara Float's Monday and Wednesday, available 8:00 AM to 12:00 PM."]);
    });

    test('IMPORT-37 IMPORT-40 a roster row on chosen dates places on those dates only; one every 2 weeks isn\'t read', () => {
        const p = plan({
            Roster: [
                ROSTER,
                ['Eli Newman', 'Lead', 'Toddlers', 'Mon', '08:00', '12:00'],
                ['Eli Newman', 'Lead', 'Pre-K', 'Tue', '08:00', '12:00', 'Every 2 weeks'],
                ['Fay Rowe', 'Lead', 'Pre-K', null, '08:00', '12:00', 'On chosen dates', '12/9/2026']
            ]
        }, { data: data() });
        expect(texts(section(p, 'roster').problems)).toEqual(['Row 3: "Every 2 weeks" isn\'t read: Kvell repeats a usual schedule every week, or on chosen dates. The row was left out.']);
        expect(blocks(p).map((b) => [b.teacher.name, b.room.id, b.weekday, b.repeats, b.dates])).toEqual([
            ['Eli Newman', 'r-tod', 1, undefined, undefined],
            ['Fay Rowe', 'r-pre', null, 'dates', ['2026-12-09']]
        ]);
    });

    test('IMPORT-37 what Kvell saves carries the repeat, and is found again once saved (IMPORT-15)', () => {
        const p = plan({ 'Usual week': [REPEAT_WEEK, ['Ben Sample', null, 'Room', 'Toddlers', '08:00', '12:00', 'On chosen dates', '12/8/2026']] }, { data: data() });
        const { changes } = phaseChanges('blocks', p, data());
        expect(changes.map((c) => c.record)).toEqual([
            { teacherId: 't-ben', kind: 'room', roomId: 'r-tod', weekday: null, start: '08:00', end: '12:00', effectiveFrom: MONDAY, effectiveUntil: null, repeats: 'dates', dates: ['2026-12-08'] }
        ]);
        const saved = (repeat) => ({ ...data(), usualBlocks: [{ id: 'new1', ...changes[0].record, ...repeat }] });
        expect(phaseOutcome('blocks', p, saved({}), changes)).toEqual({ saved: [2], notSaved: [] });
        // Saved on other dates instead: not what was asked, so not counted as saved.
        expect(phaseOutcome('blocks', p, saved({ dates: ['2026-12-15'] }), changes)).toEqual({ saved: [], notSaved: [2] });
    });
});

describe('IMPORT-38 a roster\'s overlaps and closed days, said once and where they are', () => {
    const ROSTER = ['Name', 'Role', 'Room', 'Days', 'Starts', 'Ends'];
    const data = () => smallCenter({ usualBlocks: [] });

    test('IMPORT-38 one overlapping day leaves the row\'s other days placed', () => {
        const p = plan({ Roster: [ROSTER, ['Eli Newman', 'Lead', 'Toddlers'], ['Eli Newman', 'Lead', 'Pre-K', 'Tue', '08:00', '12:00']] }, { data: data() });
        expect(texts(section(p, 'roster').problems)).toEqual([
            "Rows 2 and 3: Eli Newman would be in Toddlers and Pre-K at the same time (row 2 took every day the center is open and the center's hours), so row 2 isn't placed on Tuesday. Add days or times to place them."
        ]);
        expect(p.steps.blocks.map((x) => [x.block.room.id, x.block.weekday])).toEqual([['r-tod', 1], ['r-tod', 3], ['r-tod', 4], ['r-tod', 5], ['r-pre', 2]]);
    });

    test('IMPORT-38 a usual-week row that gives way is said on its own sheet too, on the days it gives way', () => {
        const p = plan({ Roster: [ROSTER, ['Ana Example', 'Lead', 'Toddlers', 'Tue', '07:00', '10:00']], 'Usual week': [WEEK, ['Ana Example', 'Mon, Tue', 'Room', 'Pre-K', '08:00', '12:00']] }, { data: data() });
        expect(texts(section(p, 'roster').problems)).toEqual(["Row 2 and Usual week, row 2: Ana Example would be in Toddlers and Pre-K at the same time, so row 2 and Usual week, row 2 on Tuesday aren't placed. Add days or times to place them."]);
        expect(texts(section(p, 'usualWeek').problems)).toEqual(['Row 2: not placed on Tuesday: Ana Example would be in Toddlers and Pre-K at the same time with row 2 of the Roster sheet. Add days or times to place them.']);
        expect(p.steps.blocks.map((x) => [x.block.room.id, x.block.weekday])).toEqual([['r-pre', 1]]);
    });

    test('IMPORT-38 two rows in the same room are said as that room twice', () => {
        const p = plan({ Roster: [ROSTER, ['Eli Newman', 'Lead', 'Toddlers', 'Mon', '08:00', '12:00'], ['Eli Newman', 'Lead', 'Toddlers', 'Mon', '11:00', '14:00']] }, { data: data() });
        expect(texts(section(p, 'roster').problems)).toEqual(["Rows 2 and 3: Eli Newman would be in Toddlers twice, at overlapping times, so rows 2 and 3 aren't placed. Add days or times to place them."]);
    });

    test('IMPORT-38 a closed day is said one way: saved, counting only if the center opens', () => {
        const p = plan({ Roster: [ROSTER, ['Eli Newman', 'Lead', 'Toddlers', 'Sat, Sun', '08:00', '12:00']] }, { data: data() });
        expect(texts(section(p, 'roster').problems)).toEqual(['Row 2: the center is closed on Saturday and Sunday, so it is saved in their usual week and counts only if the center opens on those days.']);
    });
});

describe('IMPORT-39 a new school year: the import takes effect from its first day, not today (D153)', () => {
    const FIRST = '2027-01-04'; // a Monday, four weeks on
    const newYear = (sheets, { data = smallCenter(), answers = {}, from = FIRST } = {}) => planImport({ files: [file(sheets)], data, today: MONDAY, from, answers });
    const strip = (changes) => changes.map(({ row, from, together, ...c }) => c); // eslint-disable-line no-unused-vars

    test('IMPORT-39 the file\'s week starts on the first day; Kvell\'s ends the day before it, one starting on or after it is removed; nothing before it changes', () => {
        const data = smallCenter();
        data.usualBlocks.push({ id: 'b-soon', teacherId: 't-ana', kind: 'break', weekday: 1, start: '12:00', end: '12:30', effectiveFrom: '2026-12-21' });
        data.usualBlocks.push({ id: 'b-next', teacherId: 't-ana', kind: 'break', weekday: 1, start: '11:00', end: '11:30', effectiveFrom: '2027-02-01' });
        const sheets = { 'Usual week': [WEEK, ['Ana Example', 'Monday', 'Room', 'Pre-K', '08:00', '17:00']] };
        const asked = newYear(sheets, { data });
        expect(asked.questions.map((q) => q.choices.map((c) => c.label))).toEqual([["The file's, starting Mon, Jan 4, 2027", 'Both', 'The current one']]);
        const p = newYear(sheets, { data, answers: { 'week:t-ana': 'replace' } });
        expect(texts(section(p, 'usualWeek').changes)).toEqual([
            "Row 2: Ana Example's Monday Toddlers 7:00 AM to 6:00 PM ends on Sun, Jan 3, 2027.",
            "Row 2: Ana Example's Monday break 12:00 PM to 12:30 PM ends on Sun, Jan 3, 2027.",
            "Row 2: Ana Example's Monday break 11:00 AM to 11:30 AM is removed."
        ]);
        expect(strip(phaseChanges('blocks', p, data).changes)).toEqual([
            { type: 'saveRecord', kind: 'usualBlock', record: { teacherId: 't-ana', kind: 'room', roomId: 'r-pre', weekday: 1, start: '08:00', end: '17:00', effectiveFrom: FIRST, effectiveUntil: null } },
            { type: 'saveRecord', kind: 'usualBlock', record: { id: 'b1', effectiveUntil: '2027-01-03' } },
            { type: 'saveRecord', kind: 'usualBlock', record: { id: 'b-soon', effectiveUntil: '2027-01-03' } },
            { type: 'removeRecord', kind: 'usualBlock', id: 'b-next' }
        ]);
    });

    test('IMPORT-39 Kvell\'s week is read as it stands on the first day: a block ending before it is no longer there; one already from it is the same', () => {
        const data = smallCenter();
        data.usualBlocks = [
            { id: 'b-old', teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 1, start: '07:00', end: '18:00', effectiveUntil: '2027-01-03' },
            { id: 'b-new', teacherId: 't-ana', kind: 'room', roomId: 'r-pre', weekday: 2, start: '07:00', end: '18:00', effectiveFrom: FIRST }
        ];
        const p = newYear({ 'Usual week': [WEEK, ['Ana Example', 'Monday', 'Room', 'Toddlers', '07:00', '18:00'], ['Ana Example', 'Tuesday', 'Room', 'Pre-K', '07:00', '18:00']] }, { data });
        expect(p.questions).toEqual([]);
        expect(texts(section(p, 'usualWeek').same)).toEqual(["Row 3: Ana Example's Tuesday, Pre-K 7:00 AM to 6:00 PM"]);
        expect(texts(section(p, 'usualWeek').adds)).toEqual(["Row 2: add Ana Example's Monday, Toddlers 7:00 AM to 6:00 PM."]);
        // Saved: found again by the day it takes effect on.
        const { changes } = phaseChanges('blocks', p, data);
        const after = { ...data, usualBlocks: [...data.usualBlocks, { id: 'b-made', ...changes[0].record }] };
        expect(phaseOutcome('blocks', p, after, changes)).toEqual({ saved: [2], notSaved: [] });
    });

    test('IMPORT-39 D154 a roster in a new school year: chosen dates are kept, every block starts on the first day', () => {
        const ROSTER = ['Name', 'Role', 'Room', 'Days', 'Starts', 'Ends', 'Repeats', 'Dates'];
        const data = smallCenter({ usualBlocks: [] });
        const p = newYear({ Roster: [ROSTER, ['Ben Sample', 'Assistant', 'Toddlers', null, '08:00', '12:00', 'On chosen dates', '1/12/2027']] }, { data });
        expect(strip(phaseChanges('blocks', p, data).changes).map((c) => [c.record.effectiveFrom, c.record.repeats, c.record.dates])).toEqual([[FIRST, 'dates', ['2027-01-12']]]);
    });

    test('IMPORT-39 with no first day, or one before today, the import takes effect from today as always', () => {
        const sheets = { 'Usual week': [WEEK, ['Ana Example', 'Monday', 'Room', 'Pre-K', '08:00', '17:00']] };
        for (const from of [undefined, '', '2026-12-01', MONDAY]) {
            const p = planImport({ files: [file(sheets)], data: smallCenter(), today: MONDAY, from, answers: { 'week:t-ana': 'replace' } });
            expect([p.from, texts(section(p, 'usualWeek').changes)]).toEqual([MONDAY, ["Row 2: Ana Example's Monday Toddlers 7:00 AM to 6:00 PM ends yesterday."]]);
        }
    });
});
