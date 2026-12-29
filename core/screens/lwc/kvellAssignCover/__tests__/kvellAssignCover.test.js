import { schoolCover, staffingCover } from 'c/kvellAssignCover';
import { toDoorSteps } from 'c/kvellRecords';

const span = { date: '2028-02-29', start: '09:00', end: '11:30' };
const school = { ...span, teacherId: 'teacher', roomId: 'room' };
const post = { ...span, kind: 'post', person: 0, target: 2 };

describe('ACT-7 cover intents across the school and staffing adapters', () => {
    test('the caller can neither grant access nor supply an observed revision in a cover', () => {
        expect(toDoorSteps({ type: 'addCover', cover: { ...school, owner: true, actor: 'elsewhere', seen: 123 } }))
            .toEqual([{ ...school, ref: 'cover', op: 'cover' }]);
        expect(staffingCover({ ...post, shared: true, owner: true }))
            .toEqual({ date: span.date, from: 540, until: 690, kind: 'post', person: 0, target: 2 });
    });
    test('a program cannot silently override a room, even in a stand-in bundle', () => {
        const both = { ...school, programId: 'gym' };
        expect(() => toDoorSteps({ type: 'addCover', cover: both })).toThrow();
        expect(() => toDoorSteps({ type: 'standIn', standIn: { ...school, pieces: [school, both] } })).toThrow();
        expect(() => schoolCover({ ...school, roomId: undefined })).toThrow();
    });
    test.each([{ date: '2027-02-29' }, { date: [span.date] }, { end: '08:00' }, { start: '07:60' }, { start: '11:30' }])('rejects invalid service windows %p', patch => {
        expect(() => schoolCover({ ...school, ...patch })).toThrow();
        expect(() => staffingCover({ ...post, ...patch })).toThrow();
    });
    test('post time remains attached to opening date after midnight', () => {
        expect(staffingCover({ ...post, start: '24:15', end: '30:00' })).toMatchObject({ date: span.date, from: 1455, until: 1800 });
        expect(() => schoolCover({ ...school, start: '24:15', end: '30:00' })).toThrow();
    });
    test.each([-1, 0xffffffff, 0x100000000, 0x100000001, Number.MAX_SAFE_INTEGER])('rejects reserved and unrepresentable WASM indexes %p', value => {
        for (const field of ['person', 'target'])
            expect(() => staffingCover({ ...post, [field]: value })).toThrow();
    });
    test('whole-day groups and timed posts keep distinct identifiers', () => {
        expect(staffingCover({ ...post, kind: 'group' }).kind).toBe('group');
        for (const patch of [{ target: 0 }, { person: -1 }, { person: 1.5 }, { kind: 'unknown' }])
            expect(() => staffingCover({ ...post, ...patch })).toThrow();
    });
});
