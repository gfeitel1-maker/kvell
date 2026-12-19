/**
 * The preview's center (core/preview/previewCenter.js): each change kvellApp sends goes through Kvell's
 * own save sequence to the in-memory door, and lands as Salesforce would hold it after the save and
 * a reload. Every name is invented.
 */
import { toCenterData } from 'c/kvellRecords';
import { previewCenter } from '../core/preview/previewCenter';
import { recordsOf } from '../core/preview/asRecords';
import { EXAMPLE_CENTERS, exampleCenter } from '../core/preview/centers';
import { smallCenter, programCenter, MONDAY } from '../core/preview/testCenters';

const AT = Date.UTC(2026, 11, 7, 14, 0);
const ME = 'preview-you';
const open = (data) => previewCenter(data, { me: ME, users: { [ME]: 'You (preview)' }, today: MONDAY, at: AT });
const withChannels = (data) => ({
    ...data,
    center: { ...data.center, channels: ['email', 'copy'], defaultChannel: 'email' },
    teachers: data.teachers.map((t) => (t.id === 't-cara' ? { ...t, email: 'cara@example.invalid' } : t)),
    messages: []
});

describe('the preview holds an example center as Salesforce would', () => {
    test('every example center reads back through kvellRecords as it was built', () => {
        for (const key of Object.keys(EXAMPLE_CENTERS)) {
            const { links, ...data } = JSON.parse(JSON.stringify(exampleCenter(key))); // eslint-disable-line no-unused-vars
            const { links: back, ...read } = toCenterData(recordsOf(exampleCenter(key))); // eslint-disable-line no-unused-vars
            expect([key, read]).toMatchObject([key, data]);
        }
    });
});

describe('preview saves', () => {
    test('ACT-18 MSG-1 a cover saves and drafts its teacher\'s message; removed with its token, the draft is set aside', async () => {
        const center = open(withChannels(smallCenter()));
        const added = await center.saver.save({ type: 'addCover', cover: { teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '09:00', end: '10:00' } });
        expect(added).toMatchObject({ ok: true, draftProblem: '' });
        const held = center.data();
        expect(held.covers).toEqual([{ id: 'new-1', teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '09:00', end: '10:00' }]);
        expect(held.messages.map((m) => [m.teacherId, m.status, m.channel])).toEqual([['t-cara', 'draft', 'email']]);
        const removed = await center.saver.save({ type: 'removeRecord', kind: 'cover', id: 'new-1', token: 'cover-1' });
        expect(removed.ok).toBe(true);
        expect(center.data().covers).toEqual([]);
        expect(center.data().messages.map((m) => m.status)).toEqual(['discarded']);
    });

    test('SETUP-48 days added from a calendar file draft no messages, nor does undoing them; a day added by hand still does (D115)', async () => {
        const closing = (date) => ({ type: 'saveRecord', kind: 'specialDay', record: { label: 'Snow day', date, closed: true } });
        const fromFile = open(withChannels(smallCenter()));
        const added = await fromFile.saver.save({ type: 'saveRecords', fromFile: true, changes: [closing(MONDAY)] });
        expect([added.ok, added.drafted]).toEqual([true, []]);
        expect(fromFile.data().messages).toEqual([]);
        const undone = await fromFile.saver.save({ type: 'undo' });
        expect([undone.ok, undone.drafted]).toEqual([true, []]);
        expect(fromFile.data().messages).toEqual([]);
        const byHand = open(withChannels(smallCenter()));
        await byHand.saver.save({ type: 'saveRecords', changes: [closing(MONDAY)] });
        expect(byHand.data().messages.length).toBeGreaterThan(0);
    });

    test('SETUP-150 SETUP-153 a calendar applied again saves its marks, drafts no messages, and is undone as one, the day added by hand untouched', async () => {
        const mark = (key) => `1 e1 d1 uid:${key}@school.example`;
        const day = (date, label, key) => ({ type: 'saveRecord', kind: 'specialDay', record: { label, date, closed: true, roomIds: [], fromCalendar: key ? mark(key) : null } });
        const event = (key, first, record = {}) => ({ type: 'saveRecord', kind: 'calendarEvent', record: { key: `uid:${key}@school.example`, name: key, first, last: first, eventPrint: 'e1', datesPrint: 'd1', ...record } });
        const center = open(withChannels(smallCenter()));
        await center.saver.save({ type: 'saveRecords', changes: [day('2027-02-15', 'Presidents Day', null)] }); // by hand
        await center.saver.save({ type: 'saveRecords', fromFile: true, changes: [day('2026-12-21', 'Winter break', 'a'), day('2027-01-04', 'Teacher planning day', 'c'), event('a', '2026-12-21'), event('c', '2027-01-04')] });
        const held = center.data().center.specialDays;
        // SETUP-155: a record of each event the days came from, its own, not the center's.
        const events = () => center.data().calendarEvents.map((a) => [a.key, a.first]);
        expect(events()).toEqual([['uid:a@school.example', '2026-12-21'], ['uid:c@school.example', '2027-01-04']]);
        const [ea, ec] = center.data().calendarEvents.map((a) => a.id);
        // SETUP-150: the mark is kept and read back; the day added by hand has none.
        expect(held.map((d) => [d.label, d.fromCalendar])).toEqual([['Presidents Day', null], ['Winter break', mark('a')], ['Teacher planning day', mark('c')]]);
        const messages = center.data().messages.length;
        const [winter, teacher] = held.slice(1).map((d) => d.id);
        const applied = await center.saver.save({ type: 'saveRecords', fromFile: true, changes: [
            { type: 'removeRecord', kind: 'specialDay', id: winter },
            { type: 'removeRecord', kind: 'specialDay', id: teacher },
            day('2026-12-22', 'Winter break', 'a'),
            { type: 'removeRecord', kind: 'calendarEvent', id: ec },
            event('a', '2026-12-22', { id: ea, datesPrint: 'd2' })
        ] });
        expect([applied.ok, applied.drafted]).toEqual([true, []]);
        expect(events()).toEqual([['uid:a@school.example', '2026-12-22']]);
        expect(center.data().center.specialDays.map((d) => [d.label, d.date])).toEqual([['Presidents Day', '2027-02-15'], ['Winter break', '2026-12-22']]);
        expect(center.data().messages.length).toBe(messages);
        // One change, one entry in the history, undone as one.
        const undone = await center.saver.save({ type: 'undo' });
        expect([undone.ok, undone.drafted]).toEqual([true, []]);
        expect(center.data().center.specialDays.map((d) => [d.label, d.date, d.fromCalendar]).sort()).toEqual([
            ['Presidents Day', '2027-02-15', null], ['Teacher planning day', '2027-01-04', mark('c')], ['Winter break', '2026-12-21', mark('a')]
        ]);
        expect(events().sort()).toEqual([['uid:a@school.example', '2026-12-21'], ['uid:c@school.example', '2027-01-04']]);
    });

    test('SETUP-181 MSG-60 setting up marked finished is saved on the center through the door, said in the history, drafting nothing, and Undo takes it back', async () => {
        const center = open(withChannels({ ...smallCenter(), center: { ...withChannels(smallCenter()).center, id: 'ctr', name: 'Example Center', timeZone: 'America/New_York', setupDone: ['center'] } }));
        const placed = await center.saver.save({ type: 'addCover', cover: { teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '09:00', end: '10:00' }, firstSetup: true });
        expect([placed.ok, placed.drafted, center.data().messages]).toEqual([true, [], []]);
        const marked = await center.saver.save({ type: 'saveRecord', kind: 'center', record: { id: 'ctr', setupDone: ['center', 'ageGroups', 'rooms', 'teachers'] }, token: 'firstSetup-1', firstSetup: true });
        expect([marked.ok, marked.drafted]).toEqual([true, []]);
        expect(center.door.records.centers[0].Setup_Done__c).toBe('center;ageGroups;rooms;teachers');
        expect(center.history()[0].label).toBe('Finished setting up Kvell');
        await center.saver.save({ type: 'undo' });
        expect(center.data().center.setupDone).toEqual(['center']);
    });

    test('MSG-61 drafting turned off is saved on the center through the door: changes draft nothing until it is turned on again', async () => {
        const center = open(withChannels({ ...smallCenter(), center: { ...withChannels(smallCenter()).center, id: 'ctr', name: 'Example Center', timeZone: 'America/New_York' } }));
        expect(center.data().center.draftsOff).toBe(false);
        const off = await center.saver.save({ type: 'saveRecord', kind: 'center', record: { id: 'ctr', draftsOff: true } });
        expect([off.ok, center.door.records.centers[0].Drafts_Off__c, center.data().center.draftsOff]).toEqual([true, true, true]);
        expect(center.history()[0].label).toBe('Turned off drafting messages about changes');
        const quiet = await center.saver.save({ type: 'addCover', cover: { teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '09:00', end: '10:00' } });
        expect([quiet.ok, quiet.drafted, center.data().messages]).toEqual([true, [], []]);
        await center.saver.save({ type: 'saveRecord', kind: 'center', record: { id: 'ctr', draftsOff: false } });
        expect(center.history()[0].label).toBe('Turned on drafting messages about changes');
        expect(center.data().messages).toEqual([]); // nothing new drafted for what changed while it was off
        const told = await center.saver.save({ type: 'addCover', cover: { teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '10:00', end: '11:00' } });
        expect([told.ok, told.drafted.length > 0, center.data().messages.length > 0]).toEqual([true, true, true]);
    });

    test('MSG-500 MSG-501 telling the room is saved on the center through the door, said in the history, and a cover then drafts the room\'s other teacher a message', async () => {
        const center = open(withChannels({ ...smallCenter(), center: { ...withChannels(smallCenter()).center, id: 'ctr', name: 'Example Center', timeZone: 'America/New_York' } }));
        expect(center.data().center.tellRoom).toBe(false);
        const on = await center.saver.save({ type: 'saveRecord', kind: 'center', record: { id: 'ctr', tellRoom: true } });
        expect([on.ok, center.door.records.centers[0].Tell_Room__c, center.data().center.tellRoom]).toEqual([true, true, true]);
        expect(center.history()[0].label).toBe("Turned on telling a room's other teachers about a cover");
        const placed = await center.saver.save({ type: 'addCover', cover: { teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '09:00', end: '10:00' } });
        expect(placed.ok).toBe(true);
        const notes = center.data().messages.filter((m) => m.kind === 'room');
        expect(notes.map((m) => [m.teacherId, m.status])).toEqual([['t-dov', 'draft']]);
        expect(notes[0].body).toContain('Cara Float will be in Pre-K from 9:00 to 10:00 AM.');
        await center.saver.save({ type: 'saveRecord', kind: 'center', record: { id: 'ctr', tellRoom: false } });
        expect(center.history()[0].label).toBe("Turned off telling a room's other teachers about a cover");
    });

    test('LEAVE-25 a new request is stamped with when it was added; an edited one keeps its own', async () => {
        const center = open({ ...smallCenter(), requests: [{ id: 'q0', text: 'Earlier', added: '2026-12-04T15:00:00.000Z', status: 'new' }] });
        await center.saver.save({ type: 'saveRecord', kind: 'request', record: { text: 'Out Tuesday', status: 'new' } });
        await center.saver.save({ type: 'saveRecord', kind: 'request', record: { id: 'q0', status: 'setAside' } });
        expect(center.data().requests.map((r) => [r.id, r.text, r.status, r.added])).toEqual([
            ['q0', 'Earlier', 'setAside', '2026-12-04T15:00:00.000Z'],
            ['new-1', 'Out Tuesday', 'new', '2026-12-07T14:00:01.000Z']
        ]);
    });

    test('DATA-8 HIST-5 the same link asked for twice is held once, as Salesforce\'s link keys hold it', async () => {
        const center = open(smallCenter());
        await center.saver.save({ type: 'saveRecord', kind: 'room', record: { id: 'r-pre', ageGroupIds: ['tod', 'tod'] } });
        expect(center.data().rooms.find((r) => r.id === 'r-pre').ageGroupIds).toEqual(['tod']);
        await center.saver.save({ type: 'saveRecord', kind: 'specialDay', record: { label: 'Trip', date: MONDAY, roomIds: ['r-pre', 'r-pre'] } });
        expect(center.data().center.specialDays[0]).toMatchObject({ label: 'Trip', roomIds: ['r-pre'] });
    });

    test('MSG-12 sending in the preview: nothing leaves the page, a message with no address fails in words, a copied one is sent', async () => {
        const data = withChannels(smallCenter());
        data.messages = [
            { id: 'm1', teacherId: 't-cara', date: MONDAY, status: 'draft', channel: 'email', kind: 'new' },
            { id: 'm2', teacherId: 't-ben', date: MONDAY, status: 'draft', channel: 'email', kind: 'new' },
            { id: 'm3', teacherId: 't-ana', date: MONDAY, status: 'draft', channel: 'copy', kind: 'new' }
        ];
        const center = open(data);
        const sent = await center.saver.save({ type: 'sendMessages', ids: ['m1', 'm2', 'm3'] });
        expect(sent.ok).toBe(true);
        expect(center.data().messages.map((m) => [m.id, m.status, m.result, m.sentBy])).toEqual([
            ['m1', 'sent', 'Preview only: nothing was really sent.', 'You (preview)'],
            ['m2', 'failed', 'This teacher has no email address.', 'You (preview)'],
            ['m3', 'sent', 'Copied and sent by the admin.', 'You (preview)']
        ]);
        expect(center.history()[0]).toMatchObject({ label: 'Sent 3 messages', action: 'Sent', by: 'You' });
        expect(center.saver.undoable()).toBeNull(); // sent messages are never offered to Undo (HIST-7)
    });
});

describe('R15 R16 HIST-6 HIST-9 history and Undo in the preview', () => {
    test('each change is named as in Salesforce and kept; Undo takes it back, says so, and marks it undone', async () => {
        const center = open({ ...smallCenter({ absences: [{ id: 'a1', teacherId: 't-ben', date: MONDAY, reason: 'Private' }] }), messages: [] });
        await center.saver.save({ type: 'saveRecords', changes: [
            { type: 'saveRecord', kind: 'room', record: { id: 'r-pre', childCount: 12 } },
            { type: 'removeRecord', kind: 'absence', id: 'a1' },
            { type: 'saveRecord', kind: 'teacher', record: { name: 'Eve New', role: 'assistant', active: true } }
        ] });
        expect(center.history()[0]).toMatchObject({ byId: ME, by: 'You', day: MONDAY, area: 'Rooms', action: 'Changed', undone: false });
        expect(center.history()[0].label).not.toContain('Private');
        expect(center.saver.undoable()).toMatchObject({ label: center.history()[0].label });
        const undone = await center.saver.save({ type: 'undo' });
        expect(undone).toMatchObject({ ok: true, said: expect.stringMatching(/^Undone: /) });
        const back = center.data();
        expect(back.rooms.find((r) => r.id === 'r-pre').childCount).toBe(10);
        expect(back.absences.map((a) => [a.teacherId, a.reason])).toEqual([['t-ben', 'Private']]);
        expect(back.teachers.map((t) => t.name)).not.toContain('Eve New');
        expect(center.history().map((h) => [h.action, h.undone])).toEqual([['Undone', false], ['Changed', true]]);
        expect(await center.saver.save({ type: 'undo' })).toMatchObject({ ok: false, message: 'Nothing to undo.' });
    });
});

describe('special programs in the preview (D106)', () => {
    test('ACT-69 a special program and a day it is placed on are saved and removed as Salesforce would hold them', async () => {
        const center = open(programCenter());
        await center.saver.save({ type: 'saveRecord', kind: 'program', record: { name: 'Story Hour', place: 'Library', start: '10:00', end: '11:00', staffNeeded: 1 } });
        expect(center.data().programs.at(-1)).toMatchObject({ id: 'new-1', name: 'Story Hour', place: 'Library', start: '10:00', end: '11:00', staffNeeded: 1 });
        await center.saver.save({ type: 'saveRecord', kind: 'programDay', record: { programId: 'new-1', date: '2026-12-19' } });
        const day = center.data().programDays.at(-1);
        expect(day).toMatchObject({ programId: 'new-1', date: '2026-12-19' });
        await center.saver.save({ type: 'removeRecord', kind: 'programDay', id: day.id });
        expect(center.data().programDays.map((d) => d.id)).toEqual(['pd-gym', 'pd-club']);
    });

    test('ACT-68 a special program removed takes its days with it and Undo puts both back; one a cover staffs is refused, as Salesforce refuses it', async () => {
        const center = open(programCenter());
        const removed = await center.saver.save({ type: 'removeRecord', kind: 'program', id: 'p-gym' });
        expect(removed.ok).toBe(true);
        expect(center.history()[0].label).toBe('Removed the special program Saturday Family Gym and every day it was placed on');
        expect([center.data().programs.map((p) => p.id), center.data().programDays.map((d) => d.id)]).toEqual([['p-club'], ['pd-club']]);
        await center.saver.save({ type: 'undo' });
        expect(center.data().programs.map((p) => p.name).sort()).toEqual(['After-School Club', 'Saturday Family Gym']);
        expect(center.data().programDays.find((d) => d.date === '2026-12-12')).toMatchObject({ repeatUntil: '2026-12-19' });

        const covered = open(programCenter({ covers: [{ id: 'c1', teacherId: 't-cara', programId: 'p-club', date: MONDAY, start: '15:30', end: '18:00' }] }));
        const refused = await covered.saver.save({ type: 'removeRecord', kind: 'program', id: 'p-club', token: 't1' });
        expect(refused).toMatchObject({ ok: false, kind: 'refused', message: 'After-School Club still has covers. Remove them first, or make it inactive.' });
        expect(covered.data().programs).toHaveLength(2);
    });
});
