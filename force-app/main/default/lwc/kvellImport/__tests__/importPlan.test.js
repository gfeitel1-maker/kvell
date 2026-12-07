import { planImport, phaseChanges, phaseOutcome, phaseLabel, templateSheets, sortedSections } from '../importPlan';
import { readSpreadsheet, writeWorkbook } from 'c/kvellSheets';
import { smallCenter, MONDAY } from '../../../../../../preview/testCenters';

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
        expect(sheets.map((s) => s.columns.map((c) => c.header))).toEqual([AGE, ROOMS, TEACHERS, WEEK]);
        // Written, read back by Kvell's own reader, and imported: the example rows only say they were left out.
        const read = await readSpreadsheet('template.xlsx', writeWorkbook(sheets));
        const p = planImport({ files: [read], data: empty(), today: MONDAY, answers: {} });
        expect(p.toSave).toBe(0);
        const example = (row) => `Row ${row} is the template's example, so Kvell left it out.`;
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
        expect(texts(section(p, 'rooms').problems)).toEqual([`Row 2: "Robins" has no level Kvell knows: "Bluebirds" isn't on the Levels sheet or in Kvell. Kvell will add the classroom without one; add its level in Classrooms.`]);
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
        expect(texts(section(p, 'ageGroups').problems)).toEqual(['Kvell found no "Children per teacher" column on this sheet, so it read nothing from it. Name the columns as the template does.']);
        expect(section(p, 'rooms').problems).toEqual([]);
        const named = plan({ Teachers: [['Something else']] });
        expect(texts(section(named, 'teachers').problems)).toEqual(['Kvell found no "Name" column on this sheet, so it read nothing from it. Name the columns as the template does.']);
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
        expect(texts(s.same)).toEqual(['Row 3: Pre-K is already in Kvell as the file has it.']);
        expect(texts(s.problems)).toEqual(['Row 5: "Twos" is also on row 4, so Kvell used row 4.', 'Row 7: no name for the age group, so Kvell left the row out.']);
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
        expect(texts(s.same)).toEqual(['Row 5: Cara Float is already in Kvell as the file has it.']);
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
        expect(texts(s.same)).toEqual(["Row 2: Ana Example's Monday, Toddlers 7:00 AM to 6:00 PM, is already in Kvell."]);
        expect(texts(s.adds)).toEqual(["Row 3: add Ana Example's Tuesday, Toddlers 7:00 AM to 6:00 PM."]);
        // Dov's Monday planning time sits inside his Pre-K day: a different day of his week, so Kvell asks.
        expect(p.questions.map((q) => q.text)).toEqual(["Dov Test's usual schedule in Kvell is different from the file on Monday. Which should Kvell keep?"]);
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
            "Row 2: Ana Example's Monday break 12:00 PM to 12:30 PM is removed (it hadn't started)."
        ]);
        const { changes } = phaseChanges('blocks', replace, data);
        expect(changes.map((c) => ({ ...c, row: undefined }))).toEqual([
            { type: 'saveRecord', kind: 'usualBlock', record: { teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 1, start: '08:00', end: '17:00', effectiveFrom: MONDAY, effectiveUntil: null } },
            { type: 'saveRecord', kind: 'usualBlock', record: { id: 'b1', effectiveUntil: '2026-12-06' } },
            { type: 'removeRecord', kind: 'usualBlock', id: 'b-later' }
        ]);
        const both = plan(sheets, { data, answers: { [id]: 'add' } });
        expect([both.steps.blocks.length, both.steps.ends.length]).toEqual([1, 0]);
        const keep = plan(sheets, { data, answers: { [id]: 'keep' } });
        expect([keep.steps.blocks.length, texts(section(keep, 'usualWeek').same)]).toEqual([0, ["Row 2: Ana Example's Monday left as Kvell has it."]]);
    });
});

describe('IMPORT-8 what it will do, per sheet, before anything saves', () => {
    test('IMPORT-8 counts and lines per sheet, each naming its row; the overall counts add them up', () => {
        const p = plan({ 'Age groups': [AGE, ['Twos', 6]], Rooms: [ROOMS, ['Toddler 3', 'Threes', 12]] });
        expect(p.counts).toEqual({ adds: 2, changes: 0, same: 0, problems: 1 });
        expect(texts(section(p, 'rooms').problems)).toEqual([`Row 2: "Toddler 3" has no age group Kvell knows: "Threes" isn't on the Age groups sheet or in Kvell. Kvell will add the room without one; add its age group in Rooms.`]);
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
            ['Kvell has 2 teachers called "Ana Example". Which one does the file mean?', ['The first: Lead', 'The second: Assistant, other@example.invalid, inactive', 'Neither: add a new one'], [2]]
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
            ['The first: 1 to 4', 'The second: 1 to 5', 'Neither: add a new one'],
            ['The first: 10 children', 'The second: 3 children', 'Neither: add a new one']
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
            ['role:asst', ['lead', 'assistant', 'float', 'substitute'], [2, 3]],
            ['kind:duty', ['room', 'break', 'planning', 'onShift'], [2]]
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
            'Row 2: "four" isn\'t a number of children per teacher. Write a whole number of 1 or more, such as 4 or 1:4.',
            'Row 3: "half" isn\'t a number of children per teacher at nap. Write a whole number of 1 or more, or leave it blank for the same as usual.',
            'Row 4: "Threes" has no children per teacher, so Kvell can\'t add it.'
        ]);
        expect(texts(section(p, 'rooms').problems)).toEqual([
            'Row 2: "lots" isn\'t a number of children. Write a whole number of 0 or more.',
            'Row 3: "first" isn\'t an order on screens. Write a whole number from 0 to 9999, or leave it blank.',
            'Row 4: "maybe" in Active isn\'t yes or no.',
            'Row 5: nap needs both a start and an end, or neither.',
            'Row 6: "later" isn\'t a time for the nap\'s end. Write it like 12:30 PM.',
            "Row 7: the nap's times must be on 5-minute marks (12:30, not 12:32).",
            'Row 8: the nap must end after it starts.',
            'Row 9: "H" has no age group Kvell knows: "Infants" isn\'t on the Age groups sheet or in Kvell. Kvell will add the room without one; add its age group in Rooms.',
            'Row 9: "H" has no number of children, so Kvell can\'t add it.',
            'Row 10: no name for the room, so Kvell left the row out.',
            "Row 11: \"I\" has no age group, so Kvell can't tell how many teachers it needs until one is added in Rooms."
        ]);
    });

    test('IMPORT-10 teacher values', () => {
        const p = plan({ Teachers: [TEACHERS, ['Eli Newman', null], ['Fay Rowe', 'Lead', 'sometimes'], ['Gil Park', 'Lead', null, 'gil at example', 'x'.repeat(41)], ['x'.repeat(81), 'Lead'], [null, 'Lead'], ['Hal Ross', 'Lead', null, null, null, 'maybe'], ['Eli Newman', 'Lead']] }, { data: empty() });
        expect(texts(section(p, 'teachers').problems)).toEqual([
            'Row 2: "Eli Newman" has no role, so Kvell can\'t add them. Write lead, assistant, float or substitute.',
            'Row 3: "sometimes" in Qualified as lead isn\'t yes or no.',
            'Row 4: "gil at example" isn\'t an email address Kvell can use, so it was left out.',
            'Row 4: the mobile number is longer than 40 characters, so it was left out.',
            "Row 5: the name is longer than 80 characters, which Kvell can't hold.",
            'Row 6: no name for the teacher, so Kvell left the row out.',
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
            'Row 3: say what it is (room, break, planning time or on shift), or name a room.',
            'Row 4: a room block needs a room.',
            'Row 5: "Attic" isn\'t on the Rooms sheet or in Kvell, so Kvell left the row out.',
            'Row 6: a break isn\'t in a room, so Kvell left out "Toddlers".',
            'Row 7: "soon" isn\'t a time. Write it like 7:30 AM.',
            'Row 8: Ends is empty.',
            'Row 9: times must be on 5-minute marks (7:30, not 7:32).',
            'Row 10: it must end after it starts.',
            'Row 11: "Zed Nobody" isn\'t on the Teachers sheet or in Kvell, so Kvell left the row out.',
            'Row 12: "Eli Newman" wasn\'t added (see row 2 on the Teachers sheet), so Kvell left the row out.',
            'Row 13: no teacher named, so Kvell left the row out.',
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
        expect(texts(section(plan({ Teachers: [TEACHERS, ['  Ana   EXAMPLE ', 'Lead']] }), 'teachers').same)).toEqual(['Row 2: Ana   EXAMPLE is already in Kvell as the file has it.']);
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
