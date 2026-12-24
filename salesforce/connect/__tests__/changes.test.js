// Changes, asking first, the MCP server and the command line, with Salesforce stood in for (fakeOrg).
// Every name here is invented.
import { PassThrough } from 'node:stream';
import { KvellSession } from '../session.ts';
import { TOOLS, callTool, acceptChange, Refusal } from '../tools.ts';
import { NoAnswer } from '../salesforce.ts';
import { serve, VERSION } from '../mcp.ts';
import { runCli, parseArgs, usage, EXIT } from '../cli.ts';
import { GOLDEN_RULES } from '../rules.ts';
import { fakeOrg, NOW, CODE, SEEN } from './fakeOrg';

function setup() {
    const org = fakeOrg();
    const session = new KvellSession(org.api, { now: () => NOW });
    const call = (name, args, ctx) => callTool(session, name, args, ctx);
    return { org, session, call };
}
const changes = (org) => org.posts().filter((b) => b.action === 'change');

describe('API-8 a change goes through Kvell\'s door as the screen sends it, then messages are drafted as the screen drafts them', () => {
    test('a cover: the screen\'s change shape and label, what was read when, then a draft for the teacher saved through the door', async () => {
        const { org, call } = setup();
        const answer = await call('assign_cover', { teacher: 'Cara Float', room: 'Toddlers 1', date: 'today', start: '13:00', end: '15:00' });
        const [cover, drafts] = changes(org);
        expect(cover.change).toMatchObject({
            label: 'Added a cover, Cara Float in Toddlers 1 on Mon, Dec 7, 1:00 PM to 3:00 PM', area: 'Covers', action: 'Added', seen: SEEN,
            steps: [{ op: 'cover', ref: 'cover', teacherId: 't-cara', roomId: 'r1', date: '2026-12-07', start: '13:00', end: '15:00' }]
        });
        expect(cover.change.group).toMatch(/^g\d+-\d+$/);
        expect(drafts.change).toMatchObject({ label: 'Drafted a message to Cara Float on Mon, Dec 7', area: 'Messages', action: 'Added' });
        expect(drafts.change.steps[0]).toMatchObject({ op: 'create', o: 'Kvell_Message__c', fields: { Teacher__c: 't-cara', Date__c: '2026-12-07', Status__c: 'Draft', Channel__c: 'Salesforce Email' } });
        expect(answer.text).toContain('Cara Float is now covering Toddlers 1, 1:00 PM to 3:00 PM. What Assign cover showed for them: On shift, not in a room, 1:00 PM to 3:00 PM.');
        expect(answer.text).toContain('A message to Cara Float is ready to send.');
        expect(answer.text).toContain('Rooms needing a look that day · 0 rooms\n- Every room is fully staffed.');
        expect(answer.error).toBeUndefined();
    });

    test('removing that cover sets the unsent draft aside again (MSG-6), and says what was removed', async () => {
        const { org, call } = setup();
        await call('assign_cover', { teacher: 'Cara Float', room: 'Toddlers 1', date: 'today', start: '13:00', end: '15:00' });
        const answer = await call('remove_cover', { teacher: 'Cara Float', room: 'Toddlers 1', date: 'today' });
        const [, , removal, drafts] = changes(org);
        expect(removal.change).toMatchObject({ label: 'Removed a cover, Cara Float in Toddlers 1 on Mon, Dec 7, 1:00 PM to 3:00 PM', action: 'Removed' });
        expect(removal.change.steps).toEqual([{ op: 'delete', o: 'Kvell_Cover__c', id: 'new-1', name: 'Cara Float\'s cover in Toddlers 1' }]);
        expect(drafts.change.steps[0]).toMatchObject({ op: 'update', o: 'Kvell_Message__c', fields: { Status__c: 'Discarded' } });
        expect(answer.text).toContain('Removed: Cara Float is no longer covering Toddlers 1 on Mon, Dec 7, 1:00 PM to 3:00 PM.');
        expect(answer.text).toContain('The draft message to Cara Float isn\'t needed any more, so Kvell set it aside.');
        expect(answer.text).toContain('- Toddlers 1: 1 of 2 (1 under), 1:00 PM to 3:00 PM');
    });

    test('an absence, a set aside and an accept: the screens\' own records, nothing drafted for them (MSG-2)', async () => {
        const { org, call } = setup();
        const absent = await call('record_absence', { teacher: 'Dov Test', date: '2026-12-08', start: '09:00', end: '10:00', reason: 'sick' });
        expect(changes(org)[0].change).toMatchObject({
            label: 'Recorded an absence, Dov Test on Tue, Dec 8, 9:00 AM to 10:00 AM', area: 'Absences', action: 'Added',
            steps: [{ op: 'create', o: 'Kvell_Absence__c', ref: 'r0', fields: { Teacher__c: 't-dov', Date__c: '2026-12-08', Start_Time__c: '09:00:00.000Z', End_Time__c: '10:00:00.000Z', Reason__c: 'Sick' }, name: 'Dov Test\'s absence' }]
        });
        expect(absent.text).toContain('Saved: Dov Test, Tue, Dec 8, 9:00 AM to 10:00 AM.');
        expect(absent.text).toContain('- Infants 3: 0 of 1 (1 under), 9:00 AM to 10:00 AM');
        const aside = await call('set_aside_request', { teacher: 'Ana Example', first_day: '2026-12-09' });
        expect(changes(org)[1].change).toMatchObject({ label: 'Set aside Ana Example\'s request', area: 'Requests', steps: [{ op: 'update', o: 'Kvell_Request__c', id: 'q-1', fields: { Status__c: 'Set aside' } }] });
        expect(aside.text).toContain('Set aside. Find it under Set aside on Kvell\'s Time off screen.');
        const accepted = await call('accept_request', { teacher: 'Ana Example', first_day: '2026-12-09' });
        expect(changes(org)[2].change).toMatchObject({ label: 'Accepted Ana Example\'s request, 1 absence recorded', area: 'Requests' });
        expect(accepted.text).toContain("Accepted Ana Example's request. Time off: Wed, Dec 9.");
        expect(changes(org)).toHaveLength(3);
        const whole = await call('record_absence', { teacher: 'Cara Float', date: '2026-12-08' });
        expect(whole.text).toContain('Saved: Cara Float, Tue, Dec 8, whole day.');
    });

    test('a draft that couldn\'t be saved is said after the change, which stayed saved', async () => {
        const { org, call } = setup();
        org.next = [null, { ok: false, kind: 'refused', message: 'Insufficient access to create messages' }];
        const answer = await call('assign_cover', { teacher: 'Cara Float', room: 'Toddlers 1', date: 'today', start: '13:00', end: '15:00' });
        expect(answer.text).toContain('A message couldn\'t be drafted: Insufficient access to create messages.');
        org.records.covers = [];
        org.next = [null, undefined];
        expect((await call('assign_cover', { teacher: 'Cara Float', room: 'Toddlers 1', date: 'today', start: '13:00', end: '15:00' })).text).toContain('couldn\'t be drafted: .');
    });
});

describe('API-10 the screen\'s own checks before a change, in the screen\'s words', () => {
    test('an absence: an inactive teacher, a clash, times that won\'t do, a reason that isn\'t the center\'s', async () => {
        const { org, call } = setup();
        expect((await call('record_absence', { teacher: 'Eve Gone', date: 'today' })).text).toBe('Eve Gone is no longer an active teacher, so Kvell doesn\'t record an absence for them. Nothing was saved.');
        expect((await call('record_absence', { teacher: 'Ben Sample', date: 'today', start: '14:00', end: '16:00' })).text).toBe('Ben Sample is already absent at that time on Mon, Dec 7. Nothing was saved.');
        expect((await call('record_absence', { teacher: 'Ben Sample', date: 'today' })).text).toBe('Ben Sample is already absent at that time on Mon, Dec 7. Nothing was saved.');
        expect((await call('record_absence', { teacher: 'Ana Example', date: 'today', start: '14:00' })).text).toBe('Enter a start and an end time, or choose whole day. Nothing was saved.');
        expect((await call('record_absence', { teacher: 'Ana Example', date: 'today', start: '14:00', end: '13:00' })).text).toBe('The end time must be after the start time. Nothing was saved.');
        expect((await call('record_absence', { teacher: 'Ana Example', date: 'today', reason: 'Dentist' })).text).toBe('"Dentist" isn\'t one of the center\'s reasons. They are: Sick, Planned leave. Nothing was saved.');
        org.records.centers[0].Absence_Reasons__c = null;
        expect((await call('record_absence', { teacher: 'Ana Example', date: 'today', reason: 'Sick' })).text).toBe('"Sick" isn\'t one of the center\'s reasons. The center has none set up; leave it out. Nothing was saved.');
        expect((await call('record_absence', { teacher: 'Ana Example', date: 'today', start: '9', end: '10:00' })).text).toBe('"9" isn\'t a time. Use hours and minutes, like 09:30. (start) Nothing was saved.');
        org.records.absences.push({ Id: 'a-9', Teacher__c: 't-ana', Date__c: '2026-12-07' });
        expect((await call('record_absence', { teacher: 'Ana Example', date: 'today', start: '14:00', end: '15:00' })).text).toBe('Ana Example is already absent at that time on Mon, Dec 7. Nothing was saved.');
        expect(changes(org)).toEqual([]);
    });

    test('LEAVE-79 R39 an absence with only one of its times clashes as the shift it counts, as on the screen', async () => {
        const { org, call } = setup();
        // Dov works 7:00 AM to 6:00 PM; an older record holds only a start, 9:00, so it counts as that shift.
        org.records.absences.push({ Id: 'a-8', Teacher__c: 't-dov', Date__c: '2026-12-07', Start_Time__c: '09:00:00.000Z', End_Time__c: null });
        expect((await call('record_absence', { teacher: 'Dov Test', date: 'today', start: '14:00', end: '15:00' })).text).toBe('Dov Test is already absent at that time on Mon, Dec 7. Nothing was saved.');
        // Before its one time too: the whole shift counts.
        expect((await call('record_absence', { teacher: 'Dov Test', date: 'today', start: '07:00', end: '08:00' })).text).toBe('Dov Test is already absent at that time on Mon, Dec 7. Nothing was saved.');
        expect(changes(org)).toEqual([]);
    });

    test('a cover only for a teacher Assign cover lists; a removal only of a cover there is, by its start when there are two', async () => {
        const { org, call } = setup();
        expect((await call('assign_cover', { teacher: 'Eve Gone', room: 'Toddlers 1', date: 'today', start: '13:00', end: '15:00' })).text).toBe('Eve Gone isn\'t one of the teachers Assign cover lists (only active teachers can cover). Nothing was saved.');
        expect((await call('remove_cover', { teacher: 'Cara Float', room: 'Toddlers 1', date: 'today' })).text).toBe('Cara Float isn\'t covering Toddlers 1 on Mon, Dec 7. That day\'s covers: none. Nothing was saved.');
        org.records.covers.push(
            { Id: 'cv1', Teacher__c: 't-cara', Room__c: 'r1', Date__c: '2026-12-07', Start_Time__c: '09:00:00.000Z', End_Time__c: '10:00:00.000Z' },
            { Id: 'cv2', Teacher__c: 't-cara', Room__c: 'r1', Date__c: '2026-12-07', Start_Time__c: '13:00:00.000Z', End_Time__c: '15:00:00.000Z' }
        );
        expect((await call('remove_cover', { teacher: 'Cara Float', room: 'Toddlers 1', date: 'today' })).text).toBe('Cara Float has more than one cover in Toddlers 1 on Mon, Dec 7: 9:00 AM to 10:00 AM and 1:00 PM to 3:00 PM. Say which by its start time. Nothing was saved.');
        expect((await call('remove_cover', { teacher: 'Cara Float', room: 'Toddlers 1', date: 'today', start: '11:00' })).text).toBe('Cara Float isn\'t covering Toddlers 1 from 11:00 AM on Mon, Dec 7. That day\'s covers: Cara Float in Toddlers 1, 9:00 AM to 10:00 AM; Cara Float in Toddlers 1, 1:00 PM to 3:00 PM. Nothing was saved.');
        await call('remove_cover', { teacher: 'Cara Float', room: 'Toddlers 1', date: 'today', start: '13:00' });
        expect(changes(org)[0].change.steps[0].id).toBe('cv2');
    });

    test('API-500 hours for payroll are not offered through the connector (D199)', () => {
        expect(TOOLS.filter((t) => /payroll|pay period|hours worked|timesheet/i.test(`${t.name} ${t.description}`)).map((t) => t.name)).toEqual([]);
    });

    test('API-28 a cover that is part of a stand-in isn\'t removed here: stand-ins aren\'t offered through the connector yet', async () => {
        const { org, call } = setup();
        org.records.covers.push({ Id: 'cv1', Teacher__c: 't-cara', Room__c: 'r1', Date__c: '2026-12-07', Start_Time__c: '09:00:00.000Z', End_Time__c: '12:00:00.000Z', Stands_In_For__c: 't-ana' });
        expect((await call('remove_cover', { teacher: 'Cara Float', room: 'Toddlers 1', date: 'today' })).text).toBe('Cara Float is in Ana Example\'s place on Mon, Dec 7. Stand-ins aren\'t offered here yet: in Kvell\'s Coverage, choose "Take Cara Float out of Ana Example\'s place". Nothing was saved.');
        expect(changes(org)).toEqual([]);
        const tools = Object.fromEntries(TOOLS.map((t) => [t.name, t.description]));
        expect(tools.assign_cover).toContain('Stand-ins (one person in an absent teacher\'s place for the whole day) aren\'t offered here yet');
        expect(tools.remove_cover).toContain('stand-ins aren\'t offered here yet');
    });

    test('LEAVE-81 MSG-66 a request marked not approved changes its status alone; with the center telling the teacher, a message is drafted', async () => {
        const { org, call } = setup();
        org.records.centers[0].Tell_Teacher__c = true;
        const answer = await call('not_approve_request', { teacher: 'Ana Example', first_day: '2026-12-09' });
        const [decision, drafts] = changes(org);
        expect(decision.change).toMatchObject({ label: 'Not approved: Ana Example\'s request', area: 'Requests', steps: [{ op: 'update', o: 'Kvell_Request__c', id: 'q-1', fields: { Status__c: 'Not approved' } }] });
        expect(drafts.change.steps[0]).toMatchObject({ op: 'create', o: 'Kvell_Message__c', fields: { Teacher__c: 't-ana', Date__c: '2026-12-09', Kind__c: 'Time off', Status__c: 'Draft' } });
        expect(drafts.change.steps[0].fields.Body__c).toContain("can't be approved. Please talk to the office.");
        expect(answer.text).toContain('Marked not approved. Find it under Done on Kvell\'s Time off screen.');
        expect((await call('not_approve_request', { teacher: 'Ana Example', first_day: '2026-12-09' })).text).toBe('Ana Example\'s request starting Wed, Dec 9 is not approved, so it isn\'t marked not approved. Nothing was saved.');
        expect((await call('accept_request', { teacher: 'Ana Example', first_day: '2026-12-09' })).text).toBe('Ana Example\'s request is already not approved. Nothing was saved.');
        // Asked again for the same day: the new one is the one meant, not the one not approved.
        org.records.requests.push({ Id: 'q-9', Teacher__c: 't-ana', Status__c: 'New', Source__c: 'Paste', Start_Date__c: '2026-12-09', Text__c: 'Away Dec 9, please' });
        await call('set_aside_request', { teacher: 'Ana Example', first_day: '2026-12-09' });
        expect(changes(org).at(-1).change.steps[0]).toMatchObject({ id: 'q-9', fields: { Status__c: 'Set aside' } });
    });

    test('a request: found by its teacher and first day; one that changes an earlier one, or is already decided, isn\'t accepted here', async () => {
        const { org, call } = setup();
        expect((await call('accept_request', { teacher: 'Cara Float', first_day: '2026-12-10' })).text).toBe('This request changes an earlier one. Accept it on Kvell\'s Time off screen, where it shows what it will remove first. Nothing was saved.');
        expect((await call('accept_request', { teacher: 'Ana Example', first_day: '2026-12-10' })).text).toBe('Kvell has no request from Ana Example starting Thu, Dec 10. Theirs: Wed, Dec 9 (New). Nothing was saved.');
        expect((await call('accept_request', { teacher: 'Eve Gone', first_day: '2026-12-10' })).text).toBe('Kvell has no request from Eve Gone starting Thu, Dec 10. Theirs: none. Nothing was saved.');
        expect((await call('set_aside_request', { teacher: 'Ben Sample', first_day: '2026-12-11' })).text).toBe('Ben Sample\'s request starting Fri, Dec 11 is set aside, so it isn\'t set aside again. Nothing was saved.');
        org.records.requests.push({ Id: 'q-8', Teacher__c: 't-ana', Status__c: 'Accepted', Start_Date__c: '2026-12-09' });
        expect((await call('accept_request', { teacher: 'Ana Example', first_day: '2026-12-09' })).text).toBe('Ana Example has more than one request starting Wed, Dec 9, so Kvell can\'t tell which. Open them on Kvell\'s Time off screen. Nothing was saved.');
        org.records.requests = org.records.requests.filter((r) => r.Id !== 'q-1');
        expect((await call('accept_request', { teacher: 'Ana Example', first_day: '2026-12-09' })).text).toBe('Ana Example\'s request is already accepted. Nothing was saved.');
        expect((await call('set_aside_request', { teacher: 'Ana Example', first_day: '2026-12-09' })).text).toBe('Ana Example\'s request starting Wed, Dec 9 is accepted, so it isn\'t set aside again. Nothing was saved.');
        expect((await call('accept_request', { teacher: 'Ana Example', first_day: 'soon' })).error).toBe(true);
        expect(changes(org)).toEqual([]);
    });

    test('Accept\'s plan refuses as the Time off screen refuses', () => {
        const data = { teachers: [{ id: 't1', name: 'Ana Example', active: true }, { id: 't2', name: 'Old', active: false }], absences: [{ id: 'a', teacherId: 't1', date: '2026-12-09', start: '09:00', end: '10:00' }], center: { openWeekdays: [1, 2, 3, 4, 5], specialDays: [{ date: '2026-12-21', closed: true }], absenceReasons: ['Sick leave'] }, range: { from: '2026-11-24', to: '2027-01-01' } };
        const refused = (request) => {
            try {
                acceptChange(data, { id: 'q', teacherId: 't1', status: 'new', kind: 'sick', ...request });
            } catch (e) {
                expect(e).toBeInstanceOf(Refusal);
                return e.message;
            }
            return null;
        };
        // Records that don't say which days they cover are never accepted from (API-10).
        expect(() => acceptChange({ ...data, range: undefined }, { id: 'q', teacherId: 't1', status: 'new', kind: 'sick', startDate: '2026-12-10' })).toThrow("Kvell couldn't tell which days its records cover, so it can't check this request.");
        expect(refused({ startDate: '2026-12-10', endDate: '2026-12-08' })).toBe('The last day is before the first day.');
        expect(refused({ startDate: '2026-12-01', endDate: '2027-03-01' })).toBe('That is more than 60 days. Check the dates.');
        expect(refused({ startDate: '2026-12-01', endDate: '2027-01-15' })).toBe('This is too many days to accept at once. Shorten it to Tue, Dec 1 to Fri, Jan 1, then add the rest as another request.');
        expect(refused({ startDate: '2026-12-10', start: '09:00', end: '09:02' })).toBe('Use times on 5-minute marks, such as 7:30 or 7:35.');
        expect(refused({ startDate: '2026-12-10', teacherId: 't2' })).toBe('Old is no longer an active teacher. Choose who it is from on Kvell\'s Time off screen.');
        expect(refused({ startDate: '2026-12-09' })).toBe('Wed, Dec 9: Ana Example already has an absence recorded (9:00 AM to 10:00 AM). Please change that one, or the times here.');
        expect(refused({ startDate: '2026-12-12', endDate: '2026-12-13' })).toBe('The center is closed on every one of these days.');
        const plan = acceptChange(data, { id: 'q', teacherId: 't1', status: 'setAside', kind: 'odd', startDate: '2026-12-09', endDate: '2026-12-09', start: '09:00', end: '09:30' });
        expect(plan.done).toBe("Accepted Ana Example's request. Nothing new to record for Ana Example; 1 day already recorded.");
        expect(plan.change.changes).toEqual([{ type: 'saveRecord', kind: 'request', record: { id: 'q', teacherId: 't1', reason: null, startDate: '2026-12-09', endDate: null, start: '09:00', end: '09:30', status: 'accepted', checked: true } }]);
        const joined = acceptChange({ ...data, absences: [{ teacherId: 't1', date: '2026-12-10', start: '10:00', end: '11:00' }, { teacherId: 't1', date: '2026-12-10', start: '09:00', end: '10:00' }] }, { id: 'q', teacherId: 't1', kind: 'sick', startDate: '2026-12-10', start: '09:00', end: '11:00' });
        expect(joined.done).toBe("Accepted Ana Example's request. Nothing new to record for Ana Example; 1 day already recorded.");
        const sick = acceptChange(data, { id: 'q', teacherId: 't1', kind: 'sick', startDate: '2026-12-18', endDate: '2026-12-22' });
        expect(sick.done).toBe("Accepted Ana Example's request. Time off: Fri, Dec 18 to Tue, Dec 22; 3 closed days skipped.");
        expect(sick.change.changes[0].record.reason).toBe('Sick leave');
        // A closed day that repeats weekly (R23) is closed on every week it repeats, as on the Time off screen.
        const fridays = acceptChange({ ...data, center: { ...data.center, specialDays: [{ date: '2026-12-04', repeatUntil: '2027-01-01', closed: true }] } }, { id: 'q', teacherId: 't1', kind: 'sick', startDate: '2026-12-17', endDate: '2026-12-18' });
        expect(fridays.done).toBe("Accepted Ana Example's request. Time off: Thu, Dec 17; 1 closed day skipped.");
        // R34: with no open weekdays set the center opens Monday to Friday, as the rules plan it.
        delete data.center.openWeekdays;
        expect(acceptChange({ ...data, absences: undefined, center: { specialDays: [] } }, { id: 'q', teacherId: 't1', kind: 'sick', startDate: '2026-12-21' }).change.changes[0].record).toMatchObject({ date: '2026-12-21', reason: null });
        expect(acceptChange({ teachers: [], center: {}, range: data.range }, { id: 'q', teacherId: 'gone', kind: 'vacation', startDate: '2026-12-21' }).done).toBe("Accepted (no name)'s request. Time off: Mon, Dec 21.");
        expect(() => acceptChange({ teachers: [], center: {}, range: data.range }, { id: 'q', teacherId: 'gone', kind: 'vacation', startDate: '2026-12-19' })).toThrow('The center is closed on every one of these days.');
    });
});

describe('API-11 API-16 Kvell\'s refusals and support codes are passed on word for word', () => {
    test('refused, changed since, and a problem with its code', async () => {
        const { org, call } = setup();
        org.next = [{ ok: false, kind: 'refused', message: 'That teacher is no longer available.' }];
        expect(await call('assign_cover', { teacher: 'Cara Float', room: 'Toddlers 1', date: 'today', start: '13:00', end: '15:00' })).toEqual({
            text: 'Maple Test Center · Mon, Dec 7, 2026 (today at the center)\nNot done: That teacher is no longer available.', error: true
        });
        org.next = [{ ok: false, kind: 'changed', message: 'Ana Example is now in Toddlers 1, 1:00 PM to 3:00 PM. Jordan added it at 9:12 AM. Nothing was saved.' }];
        expect((await call('assign_cover', { teacher: 'Cara Float', room: 'Toddlers 1', date: 'today', start: '13:00', end: '15:00' })).text.split('\n')[1]).toBe('Ana Example is now in Toddlers 1, 1:00 PM to 3:00 PM. Jordan added it at 9:12 AM. Nothing was saved.');
        const problem = 'Something went wrong, and nothing was saved. Please try again. For support: K7Q-4MX.';
        org.next = [{ ok: false, kind: 'problem', message: problem, code: 'K7Q-4MX' }];
        expect((await call('record_absence', { teacher: 'Ana Example', date: 'today' })).text).toContain(`Not done: ${problem}`);
        org.next = [{ ok: false, kind: 'problem', message: problem.replace('saved', 'done'), code: 'K7Q-4MX' }];
        expect((await call('send_messages', {})).text).toContain('No messages can go by email now. Nothing was sent.');
    });
});

describe('API-12 when Salesforce doesn\'t answer, whether it was done can\'t be told', () => {
    test('a change says read before trying again; a read says nothing was changed; anything else is said too', async () => {
        const { org, call } = setup();
        await call('read_day', {});
        org.api.post = async () => {
            throw new NoAnswer('timeout');
        };
        expect((await call('record_absence', { teacher: 'Ana Example', date: 'today' })).text).toBe('Salesforce didn\'t answer within 60 seconds, so Kvell can\'t tell whether it was done. Read before trying again.');
        org.api.get = async () => {
            throw new NoAnswer('timeout');
        };
        expect((await call('read_day', {})).text).toBe('Salesforce didn\'t answer within 60 seconds. Nothing was changed; try again.');
        org.api.get = async () => {
            throw new Error('socket closed');
        };
        expect((await call('read_day', {})).text).toBe('The connector met a problem it can\'t explain (socket closed), so it can\'t tell whether anything was done. Read before trying again.');
    });
});

describe('API-13 API-14 sending and big changes ask first; only the code Kvell gave goes back', () => {
    function withDrafts(org) {
        org.records.teachers[3].Email__c = null;
        org.records.messages.push(
            { Id: 'm1', Teacher__c: 't-ana', Date__c: '2026-12-08', Status__c: 'Draft', Channel__c: 'Salesforce Email', Body__c: 'Hi Ana' },
            { Id: 'm2', Teacher__c: 't-cara', Date__c: '2026-12-09', Status__c: 'Draft', Channel__c: 'Salesforce Email', Body__c: 'Hi Cara' },
            { Id: 'm3', Teacher__c: 't-dov', Date__c: '2026-12-08', Status__c: 'Draft', Channel__c: 'Salesforce Email', Body__c: 'Hi Dov' },
            { Id: 'm4', Teacher__c: 't-ben', Date__c: '2026-12-08', Status__c: 'Draft', Channel__c: 'Copy', Body__c: 'Hi Ben' }
        );
    }

    test('only drafts that can go by email are sent, after Kvell asks; with the code they go and the rest stay', async () => {
        const { org, call } = setup();
        withDrafts(org);
        const first = await call('send_messages', {});
        expect(first.ask).toMatchObject({ confirm: CODE, message: 'Send 2 messages? This can\'t be undone.' });
        expect(org.posts()[0]).toEqual({ action: 'send', ids: ['m1', 'm2'] });
        const done = await call('send_messages', {}, { confirm: CODE });
        expect(org.posts()[1]).toEqual({ action: 'send', ids: ['m1', 'm2'], confirm: CODE });
        expect(done.text).toContain('Sent 2 messages.\n2 to copy yourself, still in To send.');
        const { org: one, call: callOne } = setup();
        withDrafts(one);
        one.next = [{ ok: true, results: [{ teacher: 'Ana Example', date: '2026-12-08', status: 'Sent' }, { teacher: 'Cara Float', date: '2026-12-09', status: 'Failed', result: 'Salesforce didn\'t send it: bad address' }] }];
        const half = await callOne('send_messages', { date: '2026-12-08', teacher: 'Ana Example' });
        expect(half).toEqual({ text: 'Maple Test Center · Mon, Dec 7, 2026 (today at the center)\nSent 1 message.\nDidn\'t go: to Cara Float, Wed, Dec 9: Salesforce didn\'t send it: bad address', error: true });
        one.next = [{ ok: false, kind: 'refused', message: 'The message to Ana Example, Tue, Dec 8 was already sent or set aside, so nothing was sent.' }];
        expect((await callOne('send_messages', { teacher: 'Ana Example' })).text).toContain('Not sent: The message to Ana Example');
        expect((await callOne('send_messages', { teacher: 'Ben Sample' })).text).toBe('No messages chosen can go by email: 1 to copy and send yourself from To send. Nothing was sent.');
    });

    test('an accept of more than five records asks first; with the code it saves', async () => {
        const { org, call } = setup();
        const first = await call('accept_request', { teacher: 'Dov Test', first_day: '2026-12-14' });
        expect(first.ask.message).toBe('This saves 6 records (Accepted Dov Test\'s request, 5 absences recorded). Go ahead?');
        expect(org.records.absences).toHaveLength(1);
        const done = await call('accept_request', { teacher: 'Dov Test', first_day: '2026-12-14' }, { confirm: CODE });
        expect(changes(org)[1].confirm).toBe(CODE);
        expect(done.text).toContain("Accepted Dov Test's request. Time off: Mon, Dec 14 to Fri, Dec 18.");
        expect(org.records.absences).toHaveLength(6);
    });
});

describe('API-15 the yes is the person\'s', () => {
    function client(session, capabilities, answerAsk, where) {
        const input = new PassThrough();
        const output = new PassThrough();
        const replies = new Map();
        const asks = [];
        output.on('data', (chunk) => {
            for (const line of String(chunk).split('\n').filter(Boolean)) {
                const m = JSON.parse(line);
                if (m.method === 'elicitation/create') {
                    asks.push(m.params);
                    const reply = answerAsk(m.params);
                    if (reply) input.write(`${JSON.stringify({ jsonrpc: '2.0', id: m.id, result: reply })}\n`);
                } else replies.set(m.id, m);
            }
        });
        const { done } = serve({ session, input, output, where, askMs: 50 });
        let n = 0;
        const request = (method, params) =>
            new Promise((resolve) => {
                const id = ++n;
                input.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
                const look = () => (replies.has(id) ? resolve(replies.get(id)) : setTimeout(look, 2));
                look();
            });
        request('initialize', { protocolVersion: '2025-06-18', capabilities });
        return { request, asks, input, done };
    }
    const sendAll = (c) => c.request('tools/call', { name: 'send_messages', arguments: {} });
    function drafted() {
        const s = setup();
        s.org.records.messages.push({ Id: 'm1', Teacher__c: 't-ana', Date__c: '2026-12-08', Status__c: 'Draft', Channel__c: 'Salesforce Email', Body__c: 'Hi Ana' });
        return s;
    }

    test('over MCP Kvell\'s question goes to the person, naming the Salesforce; only their Accept sends the code, which the assistant never sees', async () => {
        const { org, session } = drafted();
        const c = client(session, { elicitation: {} }, () => ({ action: 'accept', content: {} }), async () => 'maple.my.salesforce.com');
        const reply = await sendAll(c);
        expect(c.asks[0].message).toBe('Send 1 messages? This can\'t be undone.\n- to m1\n\nIn Salesforce: maple.my.salesforce.com.\nAccept to go ahead; Decline to leave it as it is.');
        expect(c.asks[0].requestedSchema).toEqual({ type: 'object', properties: {} });
        expect(org.posts().map((b) => b.confirm)).toEqual([undefined, CODE]);
        expect(reply.result.content[0].text).toMatch(/^The person said yes on their own screen.\nMaple Test Center/);
        expect(JSON.stringify(reply)).not.toContain(CODE);
        c.input.end();
        await c.done;
    });

    test('a problem asking the person is answered as an error, with nothing done', async () => {
        const { org, session } = drafted();
        const c = client(session, { elicitation: {} }, () => ({ action: 'accept' }), async () => {
            throw new Error('no window');
        });
        expect((await sendAll(c)).error).toEqual({ code: -32603, message: 'The connector met a problem it can\'t explain: no window' });
        expect(org.posts()).toHaveLength(1);
    });

    test('a Decline, no answer, or something changed by then does nothing', async () => {
        const no = drafted();
        const declined = client(no.session, { elicitation: {} }, () => ({ action: 'decline' }));
        expect((await sendAll(declined)).result).toEqual({ content: [{ type: 'text', text: 'The person said no on their own screen, so nothing was done.' }], isError: true });
        expect(no.org.posts()).toHaveLength(1);
        const quiet = drafted();
        const silent = client(quiet.session, { elicitation: {} }, () => null);
        expect((await sendAll(silent)).result.content[0].text).toBe('The person didn\'t answer within 2 minutes on their own screen, so nothing was done.');
        const late = drafted();
        late.org.next = [{ ok: false, kind: 'ask', message: 'Send 1 message?', confirm: 'AAAAAA' }, { ok: false, kind: 'ask', message: 'Nothing was done: something changed, or more than 5 minutes passed.', confirm: 'BBBBBB' }];
        const changed = client(late.session, { elicitation: {} }, () => ({ action: 'accept' }));
        const text = (await sendAll(changed)).result.content[0].text;
        expect(text).toBe('The person said yes, but by then something had changed, so nothing was done:\nNothing was done: something changed, or more than 5 minutes passed.\nRead again and ask once more if the person still wants it.');
        expect(text).not.toMatch(/AAAAAA|BBBBBB/);
        expect(changed.asks[0].message).toContain('In Salesforce: Salesforce.');
    });

    test('an app that can\'t ask the person gets nothing done and the command for the person, never the code', async () => {
        const { org, session } = setup();
        const c = client(session, {}, () => null);
        const reply = await c.request('tools/call', { name: 'accept_request', arguments: { teacher: 'Dov Test', first_day: '2026-12-14' } });
        const text = reply.result.content[0].text;
        expect(reply.result.isError).toBe(true);
        expect(text).toContain('Kvell asks the person first, and this app can\'t show them Kvell\'s question, so nothing was done.');
        expect(text).toContain('npm run -s kvell -- accept_request --teacher "Dov Test" --first-day "2026-12-14"');
        expect(text).not.toContain(CODE);
        expect(org.records.absences).toHaveLength(1);
        const asked = await c.request('tools/call', { name: 'send_messages' });
        expect(asked.result.content[0].text).toBe('No messages can go by email now. Nothing was sent.');
    });

    test('on the command line, an answer that asks exits 3 with the code to type; with --confirm it goes ahead', async () => {
        const { org, session } = setup();
        const asked = await runCli(session, ['accept_request', '--teacher', 'Dov Test', '--first-day', '2026-12-14']);
        expect(asked.code).toBe(EXIT.asked);
        expect(asked.out).toBe([
            'This saves 6 records (Accepted Dov Test\'s request, 5 absences recorded). Go ahead?', '- 5 absences recorded', '- 1 request changed', '',
            `Nothing was done yet. If you want it, run the same command again adding:  --confirm ${CODE}`, '(good once, for 5 minutes)'
        ].join('\n'));
        const done = await runCli(session, ['accept_request', '--teacher', 'Dov Test', '--first-day', '2026-12-14', '--confirm', CODE]);
        expect(done.code).toBe(EXIT.done);
        expect(org.records.absences).toHaveLength(6);
        org.next = [{ ok: false, kind: 'ask', message: 'Ask.' }];
        expect((await runCli(session, ['set_aside_request', '--teacher', 'Ana Example', '--first-day', '2026-12-09'])).out).toBe('Ask.\n\nNothing was done yet. If you want it, run the same command again adding:  --confirm undefined\n(good once, for 5 minutes)');
        expect((await runCli(session, ['read_day', '--date', 'nope'])).code).toBe(EXIT.refused);
    });
});

describe('API-17 API-18 the MCP server carries the golden rules; its tools are the command line\'s', () => {
    test('initialize gives the rules as instructions; tools/list gives each tool with its inputs; ping and odd messages are answered', async () => {
        const { session } = setup();
        const input = new PassThrough();
        const output = new PassThrough();
        const lines = [];
        output.on('data', (c) => lines.push(...String(c).split('\n').filter(Boolean).map((l) => JSON.parse(l))));
        const { done } = serve({ session, input, output });
        const send = (m) => input.write(`${typeof m === 'string' ? m : JSON.stringify({ jsonrpc: '2.0', ...m })}\n`);
        send({ id: 1, method: 'initialize', params: {} });
        send({ method: 'notifications/initialized' });
        send({ id: 2, method: 'tools/list' });
        send({ id: 3, method: 'ping' });
        send({ id: 4, method: 'resources/list' });
        send('not json');
        send('');
        send({ id: 99, result: {} });
        send({ id: 5, method: 'tools/call', params: { name: 'read_day' } });
        input.end();
        await done;
        const byId = (id) => lines.find((l) => l.id === id);
        expect(byId(1).result).toEqual({ protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'kvell', version: VERSION }, instructions: GOLDEN_RULES });
        for (const rule of ['Show problems; never resolve them out of sight', 'Never invent people or data', 'Never suggest, rank or pick who should cover', 'The yes is the person\'s', 'Pass refusals on word for word', 'A support code goes to the person word for word', 'Do only what was asked']) {
            expect(GOLDEN_RULES).toContain(rule);
        }
        expect(byId(2).result.tools.map((t) => t.name)).toEqual(TOOLS.map((t) => t.name));
        expect(byId(2).result.tools[7]).toEqual({ name: 'record_absence', title: 'Record an absence', description: TOOLS[7].description, inputSchema: { type: 'object', properties: TOOLS[7].params, required: ['teacher', 'date'], additionalProperties: false } });
        expect(byId(3).result).toEqual({});
        expect(byId(4).error).toEqual({ code: -32601, message: 'Kvell doesn\'t answer resources/list.' });
        expect(lines.find((l) => l.id === null).error.code).toBe(-32700);
        expect(byId(5).result.content[0].text).toMatch(/^Maple Test Center/);
    });

    test('a tool that throws inside the server is answered as an error, not a crash', async () => {
        const input = new PassThrough();
        const output = new PassThrough();
        const lines = [];
        output.on('data', (c) => lines.push(...String(c).split('\n').filter(Boolean).map((l) => JSON.parse(l))));
        const { done } = serve({ session: null, input, output });
        input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: null })}\n`);
        input.end();
        await done;
        expect(lines[0].result.content[0].text).toMatch(/^Kvell has no tool called "undefined"/);
    });

    test('the command line takes the same names and inputs, --first-day for first_day, and lists them under help', async () => {
        const { session } = setup();
        expect(parseArgs(['accept_request', '--teacher', 'Dov Test', '--first-day', '2026-12-14', '--confirm', 'K7QXMN'])).toEqual({ name: 'accept_request', args: { teacher: 'Dov Test', first_day: '2026-12-14' }, confirm: 'K7QXMN' });
        expect(parseArgs(['read_day', 'today']).problem).toBe('"today" isn\'t an input Kvell can read. Write inputs as --teacher "Ana Example".');
        expect(parseArgs(['read_day', '--date']).problem).toContain('"--date"');
        for (const t of TOOLS) expect(usage()).toContain(`\n${t.name} `);
        expect(usage()).toContain('accept_request --teacher … --first-day …');
        expect(usage()).toContain('read_day [--date …]');
        expect(await runCli(session, [])).toEqual({ out: usage(), code: EXIT.done });
        expect((await runCli(session, ['--help'])).code).toBe(EXIT.done);
        expect(await runCli(session, ['read_day', 'x'])).toEqual({ out: '"x" isn\'t an input Kvell can read. Write inputs as --teacher "Ana Example".', code: EXIT.usage });
        expect((await runCli(session, ['read_day'])).code).toBe(EXIT.done);
    });
});

describe('API-25 HIST-3 HIST-4 two changes through the connector at once go one at a time', () => {
    test('two tool calls at once: one whole tool call, its change, read and drafts, before the next begins', async () => {
        const { org, call } = setup();
        const [cover, absence] = await Promise.all([
            call('assign_cover', { teacher: 'Cara Float', room: 'Toddlers 1', date: 'today', start: '13:00', end: '15:00' }),
            call('record_absence', { teacher: 'Dov Test', date: '2026-12-08', start: '09:00', end: '10:00', reason: 'sick' })
        ]);
        expect(cover.error).toBeUndefined();
        expect(absence.error).toBeUndefined();
        const order = org.calls.map((c) => (c.get ? 'read' : c.body.change.area));
        expect(order.slice(0, 5)).toEqual(['read', 'Covers', 'read', 'Messages', 'read']);
        expect(order.indexOf('Absences')).toBeGreaterThan(4);
        // One draft only, for the teacher the cover moved: the absence's turn never drafted the cover's again.
        expect(org.records.messages.map((m) => m.Teacher__c)).toEqual(['t-cara']);
    });

    test('a change and a read of other dates at once: the change is read again and drafted around its own dates', async () => {
        const { org, call } = setup();
        await call('assign_cover', { teacher: 'Cara Float', room: 'Toddlers 1', date: '2026-12-07', start: '13:00', end: '15:00' });
        expect(org.records.messages.map((m) => m.Status__c)).toEqual(['Draft']);
        const [removed, march] = await Promise.all([
            call('remove_cover', { teacher: 'Cara Float', room: 'Toddlers 1', date: '2026-12-07' }),
            call('read_day', { date: '2027-03-15' })
        ]);
        expect(removed.error).toBeUndefined();
        expect(march.text).toContain('Mar 15');
        // The draft for the cover taken away is set aside (MSG-6), not left waiting in To send.
        expect(org.records.messages.map((m) => m.Status__c)).toEqual(['Discarded']);
    });

    test('without tool calls too: a change is worked out, read again and drafted against the records it came from', async () => {
        const { org, session } = setup();
        await session.load('2026-12-07');
        await session.save({ type: 'addCover', cover: { teacherId: 't-cara', roomId: 'r1', date: '2026-12-07', start: '13:00', end: '15:00' } });
        const cover = org.records.covers[0].Id;
        const march = session.load('2027-03-15'); // asked for first, so read before the change goes
        const removing = session.save({ type: 'removeRecord', kind: 'cover', id: cover });
        await march;
        expect((await removing).ok).toBe(true);
        const reads = org.calls.filter((c) => c.get).map((c) => c.params.from);
        expect(reads.slice(-3)).toEqual(['2027-03-01', '2026-11-30', '2026-11-30']);
        expect(org.records.messages.map((m) => m.Status__c)).toEqual(['Discarded']);
    });

    test('D93 two of the session\'s own changes to one record from one read: both save, never refused over its own first', async () => {
        const { org, session } = setup();
        await session.load('2026-12-07');
        const [first, second] = await Promise.all([
            session.save({ type: 'saveRecord', kind: 'teacher', record: { id: 't-ana', email: 'ana.new@center.test' } }),
            session.save({ type: 'saveRecord', kind: 'teacher', record: { id: 't-ana', mobile: '555-0100' } })
        ]);
        expect([first.ok, second.ok]).toEqual([true, true]);
        expect(org.records.teachers[0]).toMatchObject({ Email__c: 'ana.new@center.test', Mobile__c: '555-0100' });
        const [seenFirst, seenSecond] = changes(org).map((b) => b.change.seen);
        expect(seenFirst).toBe(SEEN);
        expect(seenSecond > SEEN).toBe(true); // moved on to the re-read after its own first change
    });

    test('D93 the session\'s change, then another admin\'s, then its second worked out before both: refused over the other admin\'s', async () => {
        const { org, session } = setup();
        await session.load('2026-12-07');
        const post = org.api.post;
        org.api.post = async (resource, body) => {
            const answer = await post(resource, body);
            // Jordan saves the same teacher right after the first change.
            if (body.change?.label?.startsWith('Changed') && org.door.history.length === 1) {
                org.door.apply({ label: 'Changed Ana Example', seen: org.door.now(), steps: [{ op: 'update', o: 'Kvell_Teacher__c', id: 't-ana', fields: { Mobile__c: '555-0199' }, name: 'Ana Example' }] }, { by: 'u2' });
            }
            return answer;
        };
        const [first, second] = await Promise.all([
            session.save({ type: 'saveRecord', kind: 'teacher', record: { id: 't-ana', email: 'ana.new@center.test' } }),
            session.save({ type: 'saveRecord', kind: 'teacher', record: { id: 't-ana', mobile: '555-0100' } })
        ]);
        expect(first.ok).toBe(true);
        expect(second).toMatchObject({ ok: false, kind: 'changed', message: expect.stringMatching(/^Jordan changed Ana Example at \d+:\d\d [AP]M since you opened it\. Nothing was saved\.$/) });
        expect(org.records.teachers[0].Mobile__c).toBe('555-0199');
    });

    test('only the tool call holding the session skips the queue: a read from outside it waits until the call is done', async () => {
        const { session } = setup();
        let release;
        const held = new Promise((resolve) => (release = resolve));
        const order = [];
        const call = session.exclusive(async () => {
            await session.load('2026-12-07');
            order.push('tool read');
            await held;
            order.push('tool done');
        });
        await new Promise((resolve) => setTimeout(resolve, 0));
        const outside = session.load('2027-03-15').then(() => order.push('outside read'));
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(order).toEqual(['tool read']);
        release();
        await Promise.all([call, outside]);
        expect(order).toEqual(['tool read', 'tool done', 'outside read']);
    });

    test('a read asked for while a change is under way waits for it, so it shows what the change saved', async () => {
        const { session } = setup();
        await session.load('2026-12-07');
        const saving = session.save({ type: 'addCover', cover: { teacherId: 't-cara', roomId: 'r1', date: '2026-12-07', start: '13:00', end: '15:00' } });
        const read = await session.load('2026-12-07');
        expect(read.covers).toHaveLength(1);
        expect((await saving).ok).toBe(true);
    });

    test('API-11 API-16 a send refused when the records then can\'t be read says the send\'s own words and support code', async () => {
        const { org, session } = setup();
        await session.load('2026-12-07');
        org.next = [{ ok: false, kind: 'problem', message: 'Something went wrong, and nothing was done. For support: K7Q-4MX.', code: 'K7Q-4MX' }];
        org.api.get = async () => ({ ok: false, kind: 'refused', message: 'Kvell couldn\'t reach Salesforce.' });
        expect(await session.send(['m1'], { confirm: CODE })).toMatchObject({ ok: false, kind: 'problem', code: 'K7Q-4MX', message: expect.stringContaining('For support: K7Q-4MX.') });
    });
});

describe('DATA-68 someone whose first day is still to come, through the connector', () => {
    test('DATA-68 API-8 their week says the day they start, and an absence before it is refused with that day', async () => {
        const { org, call } = setup();
        org.records.teachers.push({ Id: 't-noa', Name: 'Noa Later', Role__c: 'Float', Active__c: true, First_Day__c: '2026-12-15' });
        expect((await call('read_teacher_week', { teacher: 'Noa Later' })).text).toContain('Noa Later\'s week (starts Tue, Dec 15)\n');
        expect((await call('record_absence', { teacher: 'Noa Later', date: 'today' })).text).toBe('Noa Later starts Tue, Dec 15, so Kvell doesn\'t record an absence for them before that. Nothing was saved.');
        expect(changes(org)).toEqual([]);
        expect((await call('record_absence', { teacher: 'Noa Later', date: '2026-12-15' })).text).toContain('Saved: Noa Later, Tue, Dec 15');
    });
});
