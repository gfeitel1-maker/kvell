import { draftsFor, timeOffDrafts, wordingFor, KIND_FIELDS, FIELDS } from 'c/kvellMessages';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';

// D199, MSG-66: telling the teacher when time off is approved or not. Every name is invented.
// smallCenter: Ana and Ben in Toddlers, Cara a float, Dov in Pre-K.
const center = (settings = {}) => {
    const data = smallCenter();
    return {
        ...data,
        center: { ...data.center, name: 'Sample Center', channels: ['email', 'copy'], defaultChannel: 'email', tellTeacher: true, ...settings },
        teachers: data.teachers.map((t) => ({ ...t, email: `${t.id}@example.invalid` })),
        requests: [
            { id: 'rq-1', teacherId: 't-ana', status: 'new', startDate: '2026-12-09', endDate: '2026-12-11', start: null, end: null },
            { id: 'rq-2', teacherId: 't-ben', status: 'setAside', startDate: '2026-12-10', endDate: null, start: '13:00', end: '17:00' },
            { id: 'rq-3', teacherId: null, status: 'new', startDate: '2026-12-10', endDate: null },
            { id: 'rq-4', teacherId: 't-dov', status: 'accepted', startDate: '2026-12-14', endDate: null }
        ],
        messages: []
    };
};
const decide = (id, status, extra = []) => ({ type: 'saveRecords', changes: [...extra, { type: 'saveRecord', kind: 'request', record: { id, status } }] });
// The records after a decision saved: the request with its new status.
const decided = (data, id, status) => ({ ...data, requests: data.requests.map((r) => (r.id === id ? { ...r, status } : r)) });
const records = (out) => out.map((d) => d.record);

describe('MSG-66 telling the teacher (a center setting, off by default)', () => {
    test('MSG-66 accepting drafts one message to its teacher, dated its first day, its dates said; nothing is sent', () => {
        const before = center();
        const absences = [0, 1, 2].map((i) => ({ type: 'saveRecord', kind: 'absence', record: { teacherId: 't-ana', date: `2026-12-${String(9 + i).padStart(2, '0')}` } }));
        const out = records(draftsFor({ before, after: decided(before, 'rq-1', 'accepted'), change: decide('rq-1', 'accepted', absences), today: MONDAY }));
        expect(out).toEqual([{
            teacherId: 't-ana', date: '2026-12-09', status: 'draft', kind: 'timeOff', channel: 'email', before: '[]',
            subject: 'Your time off on Wed, Dec 9 to Fri, Dec 11',
            body: 'Hi Ana,\n\nYour time off on Wed, Dec 9 to Fri, Dec 11 is approved.\n\nThank you,\nSample Center',
            kvellText: 'Hi Ana,\n\nYour time off on Wed, Dec 9 to Fri, Dec 11 is approved.\n\nThank you,\nSample Center',
            edited: false, changedSinceEdit: false
        }]);
    });

    test('MSG-66 LEAVE-81 not approved drafts the same shape, with its times and the center\'s contact, or "the office"', () => {
        const [plain] = records(timeOffDrafts(center(), decided(center(), 'rq-2', 'notApproved'), decide('rq-2', 'notApproved')));
        expect(plain.body).toBe("Hi Ben,\n\nYour time off on Thu, Dec 10, 1:00 PM to 5:00 PM can't be approved. Please talk to the office.\n\nThank you,\nSample Center");
        const own = center({ centerContact: ' Robin in the front office ' });
        expect(records(timeOffDrafts(own, decided(own, 'rq-2', 'notApproved'), decide('rq-2', 'notApproved')))[0].body).toContain('Please talk to Robin in the front office.');
    });

    test('MSG-66 MSG-44 the center\'s own wording for each, with its fields', () => {
        const data = { ...center(), messageTemplates: [{ id: 'mt-1', kind: 'approved', subject: 'Approved', body: '{First name}: {Dates} is fine.' }] };
        expect(wordingFor(data, 'approved')).toMatchObject({ subject: 'Approved', own: true });
        expect(records(timeOffDrafts(data, decided(data, 'rq-1', 'accepted'), decide('rq-1', 'accepted')))[0]).toMatchObject({ subject: 'Approved', body: 'Ana: Wed, Dec 9 to Fri, Dec 11 is fine.' });
        expect(KIND_FIELDS.notApproved).toEqual([FIELDS.firstName, FIELDS.dates, FIELDS.contact, FIELDS.center]);
    });

    test('MSG-66 nothing when the setting is off, the teacher isn\'t known, the request was already decided, or for another change', () => {
        const off = center({ tellTeacher: false });
        expect(timeOffDrafts(off, decided(off, 'rq-1', 'accepted'), decide('rq-1', 'accepted'))).toEqual([]);
        const on = center();
        expect(timeOffDrafts(on, decided(on, 'rq-3', 'notApproved'), decide('rq-3', 'notApproved'))).toEqual([]);
        // A decision refused (the records still say New) drafts nothing.
        expect(timeOffDrafts(on, on, decide('rq-1', 'accepted'))).toEqual([]);
        expect(timeOffDrafts(on, on, decide('rq-4', 'accepted'))).toEqual([]);
        expect(timeOffDrafts(on, decided(on, 'rq-1', 'setAside'), decide('rq-1', 'setAside'))).toEqual([]);
        expect(timeOffDrafts(on, on, { type: 'saveRecord', kind: 'request', record: { id: 'rq-1', startDate: '2026-12-10' } })).toEqual([]);
    });

    test('MSG-66 MSG-6 a decision taken back (Undo) sets aside its unsent message; one sent stays', () => {
        const before = { ...center(), requests: [{ id: 'rq-1', teacherId: 't-ana', status: 'accepted', startDate: '2026-12-09' }], messages: [
            { id: 'm-1', teacherId: 't-ana', date: '2026-12-09', status: 'draft', kind: 'timeOff' },
            { id: 'm-2', teacherId: 't-ana', date: '2026-12-09', status: 'sent', kind: 'timeOff' },
            { id: 'm-3', teacherId: 't-ana', date: '2026-12-09', status: 'draft', kind: 'new' }
        ] };
        const after = decided(before, 'rq-1', 'new');
        expect(records(timeOffDrafts(before, after, { type: 'saveRecord', kind: 'request', record: { id: 'rq-1', status: 'new' } }))).toEqual([{ id: 'm-1', status: 'discarded' }]);
    });

    test('MSG-66 MSG-5 a later change to that day drafts its own message and leaves the time-off one alone', () => {
        const before = { ...center(), messages: [{ id: 'm-1', teacherId: 't-cara', date: MONDAY, status: 'draft', kind: 'timeOff', before: '[]', body: 'Approved.', edited: false }] };
        const cover = { id: 'v1', teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '09:00', end: '10:00' };
        const after = { ...before, covers: [...before.covers, cover] };
        const out = records(draftsFor({ before, after, change: { type: 'addCover', cover }, today: MONDAY }));
        expect(out).toHaveLength(1);
        expect(out[0]).toMatchObject({ teacherId: 't-cara', date: MONDAY, kind: 'new' });
        expect(out[0].id).toBeUndefined();
    });
});
