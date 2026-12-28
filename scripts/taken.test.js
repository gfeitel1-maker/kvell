/**
 * When a person is taken by the center's own plan (R62), and the kept form of it (R63), asked of the rules
 * as every part ships them: the cases core/engine/rules/tests/taken.rs asks natively, from one file, so the
 * two can't differ. These questions are in no list of the recorded cases' (scripts/coverCases/questions.js):
 * the random comparison asks every question there and holds it to its recording. Their own random centers are
 * in core/engine/rules/tests/taken_random.rs and core/engine/wasm/taken.test.mjs.
 */
import fs from 'fs';
import path from 'path';
import { planDay, takenBetween, takenFrom, takenOn } from 'kvell-test/testRules';

const { base, cases, oneTime } = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'core/engine/rules/tests/taken/cases.json'), 'utf8'));

const of = (rule) => cases.filter((c) => c.rule === rule).map((c) => [c.name, c]);

/** Each day of a case by the plan, and by the kept form; and the kept form itself, when the case gives it. */
function holds(c) {
    const data = { ...base, ...c.with, center: { ...base.center, ...c.center } };
    const teacherId = c.teacher ?? 'noa';
    const [kept] = takenFrom(data, [teacherId], c.from);
    expect(kept).toEqual({ teacherId, version: expect.any(Number), stretches: expect.any(Array), days: expect.any(Array) });
    for (const [date, times] of Object.entries(c.on)) {
        expect([date, takenOn(data, [teacherId], date)]).toEqual([date, [{ teacherId, times }]]);
        // Written down and read back, as it will be.
        expect([date, takenBetween(JSON.parse(JSON.stringify(kept)), date, date)]).toEqual([date, times.map((t) => ({ date, ...t }))]);
    }
    if (c.kept) expect(kept).toMatchObject(c.kept);
}

test('R62 the cases hold when each person is taken', () => {
    expect(of('R62').length).toBeGreaterThan(8);
    expect(cases.every((c) => ['R62', 'R63'].includes(c.rule))).toBe(true);
});

test.each(of('R62'))('R62 %s', (name, c) => holds(c));

test.each(of('R63'))('R63 %s', (name, c) => holds(c));

test.each(oneTime.map((c) => [c.name, c]))('R62 R39 an absence with one time: %s', (name, c) => {
    const [teacherId, date] = [c.teacher ?? 'noa', c.date ?? '2026-12-07'];
    const data = { ...base, absences: [{ id: 'a', teacherId, date, ...c.absence }] };
    const { start, end } = planDay(data, date).problems.find((p) => p.kind === 'oneTimeAbsence');
    expect([start, end]).toEqual(c.counted);
    const [{ times }] = takenOn(data, [teacherId], date);
    expect(times.some((t) => t.start <= start && end <= t.end)).toBe(c.inside);
});

test('R63 a kept form that can\'t be read is refused, never read as not taken', () => {
    const [kept] = takenFrom(base, ['noa'], '2026-12-07');
    const day = ['2026-12-07', '2026-12-07'];
    expect(takenBetween(kept, ...day)).toEqual([{ date: '2026-12-07', start: '09:00', end: '15:00' }]);
    for (const broken of [null, {}, { ...kept, stretches: [] }, { ...kept, days: undefined }, { ...kept, stretches: [{ ...kept.stretches[0], weeks: [] }] }, { ...kept, stretches: [{ ...kept.stretches[0], to: '2026-12-31' }] }]) {
        expect(() => takenBetween(broken, ...day)).toThrow(TypeError);
    }
});
