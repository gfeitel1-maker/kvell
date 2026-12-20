/**
 * A center whose usual schedules repeat over two weeks (D197, R45): the small center, with the week of the
 * demo Monday numbered week 1. Its first float covers Pre-K's afternoons in week 1 and Threes 2's in
 * week 2 (so Pre-K is short those afternoons), and the leads of Infants 1 and Ones 1 meet on Mondays in
 * week 2 only (R44). Every name is invented.
 */
import { DEMO_DATE } from '../syntheticCenter.js';
import { smallExampleCenter } from './small.js';

export function cycleExampleCenter(day = DEMO_DATE) {
    const data = smallExampleCenter(day);
    const float = data.teachers.find((t) => t.role === 'float');
    const leads = data.teachers.filter((t) => t.role === 'lead');
    const [infants, ones] = [leads[0], leads[3]];
    const afternoons = data.usualBlocks.filter((b) => b.teacherId === float?.id && b.roomId === 'room-10' && b.start === '14:30');
    return {
        ...data,
        center: { ...data.center, name: 'Two-Week Center (synthetic)', cycleWeeks: 2, weekMarks: [{ date: day, week: 1 }] },
        usualBlocks: [
            ...data.usualBlocks.map((b) => (afternoons.includes(b) ? { ...b, weeks: [1] } : b)),
            ...afternoons.map((b, i) => ({ ...b, id: `ub-w2-${i + 1}`, roomId: 'room-09', weeks: [2] }))
        ],
        meetings: [infants, ones].map((t, i) => ({
            id: `mt-${i + 1}`, teacherId: t.id, name: 'Lead check-in', key: 'mk-leads', repeats: 'weekly', weekday: 1, dates: [], weeks: [2], start: '13:30', end: '14:00'
        }))
    };
}
