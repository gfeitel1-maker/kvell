import {
    draftsFor, compose, dayOf, fill, fillLine, fieldsIn, wordingFor, checkWording, checkWriting, writeMessages, teachersInRoom, formFields,
    ownFields, fieldsProblem, checkWritten, oneLine, KVELL_WORDING
} from 'c/kvellMessages';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';

// Every name is invented. smallCenter: Ana and Ben in Toddlers, Cara a float on shift, Dov in Pre-K, Mondays 7:00 to 6:00.
const SUNDAY = '2026-12-06';
const center = (templates = [], messages = []) => {
    const data = smallCenter();
    return {
        ...data,
        center: { ...data.center, name: 'Sample Center', channels: ['email', 'copy'], defaultChannel: 'email' },
        teachers: data.teachers.map((t) => ({ ...t, email: t.id === 't-ben' ? undefined : `${t.id}@example.invalid` })),
        messages,
        messageTemplates: templates
    };
};
const cover = { id: 'v1', teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '09:00', end: '10:00' };
const withCover = (data) => ({ ...data, covers: [...data.covers, cover] });
const cara = (data) => data.teachers.find((t) => t.id === 't-cara');

describe('MSG-44 Kvell\'s drafts start from the center\'s wording, its fill-in fields filled', () => {
    test('with no wording of the center\'s, a draft is exactly Kvell\'s own (MSG-8 unchanged)', () => {
        const data = withCover(center());
        const { subject, text } = compose({ data, teacher: cara(data), date: MONDAY }, dayOf(center(), 't-cara', MONDAY), dayOf(data, 't-cara', MONDAY));
        expect(subject).toBe('A change to your day on Mon, Dec 7');
        expect(text).toBe([
            'Hi Cara,', '', "There's a change to your day on Mon, Dec 7.", '', 'What changed:',
            '- 9:00 AM to 10:00 AM: now covering Pre-K, instead of on shift', '',
            'Where you are that day:', '- 7:00 AM to 9:00 AM: on shift, not placed in a room', '- 9:00 AM to 10:00 AM: covering Pre-K',
            '- 10:00 AM to 6:00 PM: on shift, not placed in a room', '', 'Thank you,', 'Sample Center'
        ].join('\n'));
    });

    test('the center\'s wording is used for a new draft: every field filled, the subject too', () => {
        const mine = { id: 'mt1', kind: 'change', name: 'A change', subject: '{Center}: {First name}, {Day}', body: 'Hello {first name}!\n{What changed}\n\n{Where they are}\n\n-- {Center}' };
        const before = center([mine]);
        const after = withCover(before);
        const [d] = draftsFor({ before, after, change: { type: 'addCover', cover }, today: SUNDAY }).map((x) => x.record);
        expect(d.subject).toBe('Sample Center: Cara, Mon, Dec 7');
        expect(d.body).toMatch(/^Hello Cara!\nWhat changed:\n- 9:00 AM to 10:00 AM: now covering Pre-K/);
        expect(d.body).toMatch(/Where you are that day:\n- 7:00 AM to 9:00 AM/);
        expect(d.body.endsWith('-- Sample Center')).toBe(true);
        expect(d.kvellText).toBe(d.body);
    });

    test('an update uses the center\'s update wording; a kind it hasn\'t changed stays Kvell\'s', () => {
        const update = { id: 'mt2', kind: 'update', name: 'Another change', subject: 'Again: {Day}', body: 'Hi {First name}, one more change.\n\n{What changed}' };
        const before = center([update], [{ id: 'm0', teacherId: 't-cara', date: MONDAY, status: 'sent', kind: 'new' }]);
        const after = withCover(before);
        const [d] = draftsFor({ before, after, change: { type: 'addCover', cover }, today: SUNDAY }).map((x) => x.record);
        expect(d.kind).toBe('update');
        expect(d.subject).toBe('Again: Mon, Dec 7');
        expect(d.body.startsWith('Hi Cara, one more change.\n\nWhat changed:')).toBe(true);
        expect(wordingFor(before, 'change')).toMatchObject({ own: false, body: KVELL_WORDING.change.body });
    });

    test('a field alone on its line with nothing to say takes its line out with one blank line; an unknown field stays as written', () => {
        expect(fill('A\n\n{What changed}\n\nB', { 'What changed': '' })).toBe('A\n\nB');
        expect(fill('A\n{What changed}\nB', { 'What changed': '' })).toBe('A\nB');
        expect(fill('Hi {Mood} {first  NAME}', { 'First name': 'Ana' })).toBe('Hi {Mood} Ana');
        expect(fillLine('On {Day}', { Day: 'Monday' })).toBe('On Monday');
        expect(fieldsIn('{Day} and {day} and {Meeting time}')).toEqual(['Day', 'Meeting time']);
    });

    test('a day back to how it was: the center\'s wording fills only first name, day and center', () => {
        const back = { id: 'mt3', kind: 'back', name: 'Back', subject: 'ignored', body: '{First name}: {Day} is as it was. {Center}' };
        const before = withCover(center([back]));
        const open = { id: 'm1', teacherId: 't-cara', date: MONDAY, status: 'draft', kind: 'new', edited: true, before: JSON.stringify(dayOf(center(), 't-cara', MONDAY)) };
        const after = { ...center([back], [open]) };
        const out = draftsFor({ before: { ...before, messages: [open] }, after, change: { type: 'removeRecord', kind: 'cover', id: 'v1' }, today: SUNDAY });
        expect(out.map((x) => x.record)).toEqual([{ id: 'm1', kvellText: 'Cara: Mon, Dec 7 is as it was. Sample Center', changedSinceEdit: true }]);
        expect(wordingFor(before, 'back').subject).toBe('');
    });

    test('a wording that is empty or uses a field the kind doesn\'t know is refused in words', () => {
        expect(checkWording({ subject: '', body: '  ' }, { kind: 'change' }).body).toBe("The text can't be empty.");
        expect(checkWording({ subject: '{Mood}', body: 'Hi {Meeting time}' }, { kind: 'change' })).toEqual({
            subject: "{Mood} isn't a fill-in field. Use the fill-in fields above the box.",
            body: "{Meeting time} isn't a fill-in field. Use the fill-in fields above the box."
        });
        expect(checkWording({ body: 'Hi {First name}, {What changed}' }, { kind: 'back' }).body).toMatch(/\{What changed\} isn't a fill-in field/);
        expect(checkWording({ subject: KVELL_WORDING.change.subject, body: KVELL_WORDING.change.body }, { kind: 'change' })).toEqual({});
    });

    test('a subject may use only first name, day and center: the fields that fill several lines are refused there; a filled subject is one line, cut to 255', () => {
        expect(checkWording({ subject: 'Your day: {What changed}', body: 'Hi' }, { kind: 'update' }).subject).toBe(
            "{What changed} is too long for a subject. Please use it in the text."
        );
        expect(checkWording({ subject: '{Where they are}', body: 'Hi' }, { kind: 'change' }).subject).toBe('{Where they are} is too long for a subject. Please use it in the text.');
        expect(oneLine('a\n b  c')).toBe('a b c');
        expect(oneLine('x'.repeat(300))).toHaveLength(255);
        // SHOW-178: a fill-in box in Write a message takes 200 characters, an emoji counted as one.
        const writing = (value) => checkWriting({ subject: 'Trip', body: 'Bring {Item}.', teacherIds: ['t1'], date: '', values: { Item: value } })['field:Item'];
        expect([writing('\u{1F331}'.repeat(200)), writing('\u{1F331}'.repeat(201))]).toEqual([undefined, 'Keep Item to 200 characters.']);
        // SHOW-178: counted as Salesforce counts, and never cut through an emoji.
        expect([...oneLine('\u{1F331}'.repeat(300))]).toHaveLength(255);
        expect(oneLine('\u{1F331}'.repeat(255))).toBe('\u{1F331}'.repeat(255));
        // Defensive: a wording saved before this check still never makes a draft Salesforce refuses.
        const old = { id: 'mt9', kind: 'change', name: 'A change', subject: '{Where they are}', body: 'Hi' };
        const data = withCover(center([old]));
        const { subject } = compose({ data, teacher: cara(data), date: MONDAY }, dayOf(center(), 't-cara', MONDAY), dayOf(data, 't-cara', MONDAY));
        expect(subject.startsWith('Where you are that day: - 7:00 AM to 9:00 AM')).toBe(true);
        expect(subject).not.toMatch(/\n/);
        expect(subject.length).toBeLessThanOrEqual(255);
    });
});

describe('MSG-46 MSG-47 a ready-made message: a name not another\'s, its own fields, only known fields', () => {
    test('name required and not taken; its own fields may be used; others are refused, named', () => {
        const ok = { name: 'Staff meeting', subject: 'Meeting on {Day}', body: 'Hi {First name}, see you at {Meeting time}.', fields: 'Meeting time' };
        expect(checkWording(ok, { kind: 'own', others: ['Snow day'] })).toEqual({});
        expect(checkWording({ ...ok, name: ' ' }, { kind: 'own' }).name).toBe('Give the message a name.');
        expect(checkWording({ ...ok, name: 'snow DAY' }, { kind: 'own', others: ['Snow day'] }).name).toBe("There's already a message called snow DAY.");
        expect(checkWording({ ...ok, body: 'At {Mood}' }, { kind: 'own' }).body).toBe("{Mood} isn't a fill-in field. Add it to the fill-in fields below, or change it.");
        expect(checkWording({ ...ok, body: 'At {What changed}' }, { kind: 'own' }).body).toMatch(/isn't a fill-in field/);
    });

    test('its own fields: one per line, each once, up to 10 and 40 characters, no braces, not one of Kvell\'s', () => {
        expect(ownFields(' Meeting time \n\nmeeting  time\nRoom')).toEqual(['Meeting time', 'Room']);
        expect(fieldsProblem(Array.from({ length: 11 }, (_, i) => `F${i}`).join('\n'))).toBe('Up to 10 fill-in fields.');
        expect(fieldsProblem('x'.repeat(41))).toBe('Keep each fill-in field to 40 characters.');
        expect(fieldsProblem('{Time}')).toBe("Write a field's name without { and }: Time.");
        expect(fieldsProblem('day')).toBe('day is already a fill-in field.');
        expect(fieldsProblem('Where they are')).toBe("Where they are is already in use. Choose another name.");
        expect(fieldsProblem('what  changed')).toBe("what changed is already in use. Choose another name.");
        expect(fieldsProblem('Meeting time')).toBe('');
    });
});

describe('MSG-48 MSG-49 writing a message to any teachers: one draft each, nothing sent', () => {
    test('a room\'s teachers are the active ones its usual schedule places there: in effect today, or on the day chosen', () => {
        const data = center();
        expect(teachersInRoom(data, 'r-tod', { today: MONDAY })).toEqual(['t-ana', 't-ben']);
        const ended = { ...data, usualBlocks: data.usualBlocks.map((b) => (b.id === 'b2' ? { ...b, effectiveUntil: SUNDAY } : b)) };
        expect(teachersInRoom(ended, 'r-tod', { today: MONDAY })).toEqual(['t-ana']);
        const inactive = { ...data, teachers: data.teachers.map((t) => (t.id === 't-ana' ? { ...t, active: false } : t)) };
        expect(teachersInRoom(inactive, 'r-tod', { today: MONDAY })).toEqual(['t-ben']);
        // A block starting later isn't in effect today, but is on a day it applies.
        const later = { ...data, usualBlocks: data.usualBlocks.map((b) => (b.id === 'b2' ? { ...b, effectiveFrom: '2026-12-14' } : b)) };
        expect(teachersInRoom(later, 'r-tod', { today: MONDAY })).toEqual(['t-ana']);
        expect(teachersInRoom(later, 'r-tod', { day: '2026-12-14', today: MONDAY })).toEqual(['t-ana', 't-ben']);
        // The chosen day's weekday counts: the blocks are Mondays only.
        expect(teachersInRoom(data, 'r-tod', { day: '2026-12-08', today: MONDAY })).toEqual([]);
    });

    test('the form\'s boxes are the fields beyond first name, day and center', () => {
        expect(formFields('{Day}', 'Hi {First name}, {Meeting time} in {Room} at {Center}. {meeting time}')).toEqual(['Meeting time', 'Room']);
    });

    test('one draft per teacher, filled for each, by their channel, kind written, about the day or none', () => {
        const data = center();
        const out = writeMessages({ data, subject: 'Meeting {Day}', body: 'Hi {First name},\nAt {Meeting time}.\n{Center}', teacherIds: ['t-ana', 't-ben', 'gone'], date: MONDAY, values: { 'Meeting time': '3:30 PM' } });
        expect(out).toEqual([
            { teacherId: 't-ana', date: MONDAY, status: 'draft', kind: 'written', channel: 'email', subject: 'Meeting Mon, Dec 7', body: 'Hi Ana,\nAt 3:30 PM.\nSample Center', kvellText: 'Hi Ana,\nAt 3:30 PM.\nSample Center', edited: false, changedSinceEdit: false },
            { teacherId: 't-ben', date: MONDAY, status: 'draft', kind: 'written', channel: 'copy', subject: 'Meeting Mon, Dec 7', body: 'Hi Ben,\nAt 3:30 PM.\nSample Center', kvellText: 'Hi Ben,\nAt 3:30 PM.\nSample Center', edited: false, changedSinceEdit: false }
        ]);
        expect(writeMessages({ data, subject: '', body: 'Hi', teacherIds: ['t-dov'], date: '' })[0].date).toBeNull();
    });

    test('nothing is written without a teacher, a text, the day it says, or a box filled; each is said', () => {
        expect(checkWriting({ subject: '{Day}', body: ' ', teacherIds: [], date: '', values: {} })).toEqual({
            teachers: 'Choose at least one teacher.', body: 'Write the message.', day: 'Choose the day.'
        });
        expect(checkWriting({ subject: 'S', body: 'At {Meeting time}', teacherIds: ['t-ana'], values: { 'Meeting time': ' ' } })).toEqual({ 'field:Meeting time': 'Fill in Meeting time.' });
        expect(checkWriting({ subject: 'S', body: 'Hi {First name}', teacherIds: ['t-ana'] })).toEqual({});
        // A subject is needed: a written message is never emailed as Kvell's "A change to your day".
        expect(checkWriting({ subject: '  ', body: 'Hi', teacherIds: ['t-ana'] })).toEqual({ subject: 'Write a subject.' });
        // Kvell's own fields for its drafts about a change are refused in a written message, not left as written.
        expect(checkWriting({ subject: 'S', body: 'Hi {where they are} {What changed}', teacherIds: ['t-ana'] })).toEqual({
            body: "{where they are} and {What changed} can't be used here. Please remove them."
        });
    });

    test('filled for each teacher, a subject or text longer than Salesforce keeps is refused, naming the teacher', () => {
        const data = center();
        const out = writeMessages({ data, subject: 'At {Place}', body: 'Hi {First name}\n{Place}', teacherIds: ['t-ana', 't-ben'], values: { Place: 'x'.repeat(260) } });
        expect(checkWritten(out, data)).toEqual({ subject: "The subject is too long for Ana Example. Please shorten it." });
        const long = writeMessages({ data, subject: 'S', body: '{Place}', teacherIds: ['t-ben'], values: { Place: 'y'.repeat(32769) } });
        expect(checkWritten(long, data).body).toBe("The message is too long for Ben Sample. Please shorten it.");
        expect(checkWritten(writeMessages({ data, subject: 'S', body: 'B', teacherIds: ['t-ana'] }), data)).toEqual({});
        // A filled subject is one line.
        expect(writeMessages({ data, subject: 'A {Place}', body: 'B', teacherIds: ['t-ana'], values: { Place: 'two\nlines' } })[0].subject).toBe('A two lines');
    });

    test('a written message is never Kvell\'s to change, discard or count as sent', () => {
        const written = { id: 'w1', teacherId: 't-cara', date: MONDAY, status: 'draft', kind: 'written', body: 'Staff meeting', edited: false };
        const sentWritten = { id: 'w2', teacherId: 't-cara', date: MONDAY, status: 'sent', kind: 'written', body: 'Earlier' };
        const before = center([], [written, sentWritten]);
        const after = withCover(before);
        const out = draftsFor({ before, after, change: { type: 'addCover', cover }, today: SUNDAY }).map((x) => x.record);
        expect(out).toHaveLength(1);
        expect(out[0].id).toBeUndefined();
        expect(out[0].kind).toBe('new');
    });
});
