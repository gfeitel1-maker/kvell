import { relatedRequest, messageBody, subjectOf, cancels, isEarlier, NEAR_DAYS } from 'c/kvellRelated';

// Every name, address and message here is invented.
const earlier = (fields) => ({ id: 'rq-a', teacherId: 't-ana', status: 'accepted', text: 'Out Dec 14-16', startDate: '2026-12-14', endDate: '2026-12-16', added: '2026-12-04T15:00:00.000Z', ...fields });
const later = (fields) => ({ id: 'rq-b', teacherId: 't-ana', status: 'new', text: 'Something else', startDate: null, endDate: null, added: '2026-12-06T15:00:00.000Z', ...fields });

describe('LEAVE-25 a request is compared with the same teacher\'s earlier ones', () => {
    test('the same message, without email lines, quoted lines or spacing, is a likely duplicate', () => {
        const first = earlier({ text: 'I need Dec 14 to 16 off.\nThanks, Ana' });
        const pasted = later({ text: 'From: ana@center.test\nSubject: Time off\nDate: Fri, Dec 4\n\n  I need Dec 14 to 16 off.\n\nThanks,   Ana\n\nOn Dec 3, 2026, Ben wrote:\n> anything else?' });
        expect(relatedRequest(pasted, [first, pasted])).toEqual({ kind: 'duplicate', request: first });
        expect(messageBody('  Hello\n> quoted\nTo: x\n  World ')).toBe('hello world');
        expect(messageBody(null)).toBe('');
    });

    test('the same subject once Re:, Fwd: and FW: are taken off is a likely change', () => {
        const first = earlier({ text: 'Subject: Time off next week\nOut Dec 14-16', startDate: '2026-12-14' });
        const reply = later({ text: 'Subject: RE: Fwd: FW:  Time off next week\nMake that Jan 4 instead', startDate: '2027-01-04' });
        expect(relatedRequest(reply, [first, reply])).toEqual({ kind: 'change', request: first });
        expect(subjectOf('subject: Re:re: Hello   there')).toBe('hello there');
        expect(subjectOf('No subject line')).toBe('');
        expect(subjectOf(undefined)).toBe('');
    });

    test('dates that overlap or are at most 3 days apart are a likely change; further apart are not', () => {
        const first = earlier();
        const at = (startDate, endDate = null) => relatedRequest(later({ startDate, endDate }), [first]);
        expect(NEAR_DAYS).toBe(3);
        expect(at('2026-12-15')).toEqual({ kind: 'change', request: first });
        expect(at('2026-12-19')).toEqual({ kind: 'change', request: first }); // 3 days after the 16th
        expect(at('2026-12-20')).toBeNull();
        expect(at('2026-12-08', '2026-12-11')).toEqual({ kind: 'change', request: first }); // 3 days before the 14th
        expect(at('2026-12-08', '2026-12-10')).toBeNull();
        // "Out until the 15th": a last day alone counts as that day.
        expect(relatedRequest(later({ endDate: '2026-12-15' }), [first])).toEqual({ kind: 'change', request: first });
        // An earlier request with no dates, or dates that aren't dates, is not near anything.
        expect(relatedRequest(later({ startDate: '2026-12-15' }), [earlier({ startDate: null, endDate: null })])).toBeNull();
        expect(relatedRequest(later({ startDate: '2026-12-15' }), [earlier({ startDate: 'soon', endDate: null })])).toBeNull();
    });

    test('a message with no days that takes a request back is a likely change to the newest earlier one', () => {
        const older = earlier({ id: 'rq-0', startDate: '2026-11-02', endDate: null, added: '2026-10-20T15:00:00.000Z' });
        const newest = earlier();
        for (const text of ['Never mind about next week!', 'Please cancel my day off', "I won't need those days after all", 'Cancellation: no time off needed']) {
            expect([text, relatedRequest(later({ text }), [older, newest])]).toEqual([text, { kind: 'change', request: newest }]);
        }
        expect(cancels('I am cancelling')).toBe(true);
        expect(cancels('Out Monday')).toBe(false);
        // With days of its own it is compared by its days; with nothing earlier there is nothing to change.
        expect(relatedRequest(later({ text: 'Cancel Monday, make it Jan 20', startDate: '2027-01-20' }), [older, newest])).toBeNull();
        expect(relatedRequest(later({ text: 'Never mind' }), [])).toBeNull();
    });

    test('only the same teacher\'s, only earlier ones, never a replaced one, newest first; none with no teacher', () => {
        const mine = earlier();
        const replaced = earlier({ id: 'rq-r', status: 'replaced', added: '2026-12-05T15:00:00.000Z' });
        const someoneElse = earlier({ id: 'rq-x', teacherId: 't-ben', added: '2026-12-05T16:00:00.000Z' });
        const afterwards = earlier({ id: 'rq-z', added: '2026-12-07T15:00:00.000Z' });
        const request = later({ startDate: '2026-12-15' });
        expect(relatedRequest(request, [afterwards, someoneElse, replaced, mine, request])).toEqual({ kind: 'change', request: mine });
        const newer = earlier({ id: 'rq-n', added: '2026-12-05T10:00:00.000Z' });
        expect(relatedRequest(request, [mine, newer]).request.id).toBe('rq-n');
        // No teacher yet: nothing is compared until one is chosen, then with the one chosen.
        const unmatched = later({ teacherId: null, startDate: '2026-12-15' });
        expect(relatedRequest(unmatched, [mine])).toBeNull();
        expect(relatedRequest(unmatched, [mine], 't-ana')).toEqual({ kind: 'change', request: mine });
        expect(relatedRequest(null, [mine])).toBeNull();
        expect(relatedRequest(request, undefined)).toBeNull();
    });

    test('which came first: by when each was added, then by id; one with no day added counts as oldest', () => {
        expect(isEarlier({ id: 'b', added: '2026-12-01' }, { id: 'a', added: '2026-12-02' })).toBe(true);
        expect(isEarlier({ id: 'a', added: '2026-12-02' }, { id: 'b', added: '2026-12-01' })).toBe(false);
        expect(isEarlier({ id: 'a' }, { id: 'b' })).toBe(true);
        expect(isEarlier({ id: 'b' }, { id: 'a' })).toBe(false);
        expect(isEarlier({ id: 'z' }, { id: 'a', added: '2026-12-01' })).toBe(true);
    });
});
