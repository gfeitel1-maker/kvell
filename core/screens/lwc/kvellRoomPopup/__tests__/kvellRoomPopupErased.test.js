// TEACH-670 (HIST-29): on a day an erased person worked, their covers and covers in their place are shown, with
// nothing to remove or take out. Every name is invented.
import KvellRoomPopup from 'c/kvellRoomPopup';
import KvellStandIn from 'c/kvellStandIn';
import { assignCover } from 'c/kvellCoverSession';
import { planDay, standInPieces } from 'kvell-test/testRules';
import { placesById } from 'c/coveragePlaces';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flushTask as flush, clearPage, mount } from 'kvell-test/testSupport';

const LEFT = '2026-12-08';
const erase = (data, id) => ({ ...data, teachers: data.teachers.map((t) => (t.id === id ? { ...t, name: 'Former teacher', inactiveFrom: LEFT, erased: true } : t)) });
// Dov out all Monday; Cara (on shift) covering Pre-K 9:00 to 10:00, Ana in his place for the afternoon.
const base = () =>
    smallCenter({
        absences: [{ id: 'ab1', teacherId: 't-dov', date: MONDAY, start: null, end: null, reason: 'Sick' }],
        covers: [
            { id: 'c1', teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '09:00', end: '10:00' },
            { id: 'c2', teacherId: 't-ben', roomId: 'r-pre', date: MONDAY, start: '13:00', end: '14:00', standsInFor: 't-dov' }
        ]
    });
const dayCovers = (data) => data.covers.map((c) => ({ ...c }));
const request = { roomId: 'r-pre', start: '09:00', end: '18:00' };
const q = (el, s) => el.shadowRoot.querySelector(s);
const all = (el, s) => [...el.shadowRoot.querySelectorAll(s)];

afterEach(() => {
    clearPage();
});

describe('TEACH-670 an erased person\'s covers are read only', () => {
    test('TEACH-670 Assign cover marks a cover of theirs, or one in their place, locked; the others are not', () => {
        const kept = base();
        const plain = assignCover({ data: kept, date: MONDAY, plan: planDay(kept, MONDAY), dayCovers: dayCovers(kept), request: { ...request, assign: false } });
        expect(plain.covers.map((c) => [c.id, Boolean(c.locked)])).toEqual([['c1', false], ['c2', false]]);
        const caraGone = erase(kept, 't-cara');
        expect(assignCover({ data: caraGone, date: MONDAY, plan: planDay(caraGone, MONDAY), dayCovers: dayCovers(caraGone), request: { ...request, assign: false } }).covers.map((c) => [c.id, Boolean(c.locked)])).toEqual([
            ['c1', true],
            ['c2', false]
        ]);
        const dovGone = erase(kept, 't-dov');
        expect(assignCover({ data: dovGone, date: MONDAY, plan: planDay(dovGone, MONDAY), dayCovers: dayCovers(dovGone), request: { ...request, assign: false } }).covers.map((c) => [c.id, Boolean(c.locked)])).toEqual([
            ['c1', false],
            ['c2', true]
        ]);
    });

    test('TEACH-670 the room\'s pop-up shows a locked cover with no Remove or Take out', async () => {
        const data = erase(base(), 't-cara');
        const { covers } = assignCover({ data, date: MONDAY, plan: planDay(data, MONDAY), dayCovers: dayCovers(data), request: { ...request, assign: false } });
        const el = mount('c-kvell-room-popup', KvellRoomPopup, { data, date: MONDAY, plan: planDay(data, MONDAY), request, covers, rooms: [...placesById(data).values()], teachers: data.teachers });
        await flush();
        const rows = all(el, '.cover-row');
        expect(rows.map((r) => r.querySelector('.card-name').textContent)).toEqual(['Former teacher', 'Ben Sample']);
        expect(rows[0].querySelector('[data-action="ask-remove"]')).toBeNull();
        expect(rows[1].querySelector('[data-action="ask-remove"]').textContent).toBe('Take out');
        expect(q(el, '[data-cover-id="c1"] button')).toBeNull();
    });

    test('TEACH-670 the stand-in panel offers no Take out for an erased person, in their place or put in', async () => {
        const center = (gone) => {
            const d = smallCenter({ absences: [{ id: 'ab1', teacherId: 't-ana', date: MONDAY, start: null, end: null, reason: 'Sick' }] });
            const covers = standInPieces(d, MONDAY, 't-ana').map((p, i) => ({ id: `cv${i}`, teacherId: 't-cara', date: MONDAY, ...p, standsInFor: 't-ana' }));
            return erase({ ...d, covers }, gone);
        };
        for (const [gone, offered] of [
            ['t-nobody', true],
            ['t-cara', false],
            ['t-ana', false]
        ]) {
            const el = mount('c-kvell-stand-in', KvellStandIn, { data: center(gone), date: MONDAY, teacherId: 't-ana' });
            await flush();
            expect(q(el, '[data-note="stand-in"]')).not.toBeNull();
            expect(Boolean(q(el, '[data-action="ask-take-out"]'))).toBe(offered);
            clearPage();
        }
    });
});
