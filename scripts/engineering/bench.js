/**
 * The engine's benchmark (docs/engineering/benchmarks.md): small, medium and large synthetic centers,
 * timed cold (a data set the rules haven't seen) and warm (the same data set asked again), for the
 * calls the review named: a pay period's hours (LEAVE-500, R60), and every teacher's usual hours on a
 * day (the shift switch's list, R46). Not part of the test suite: it runs on its own, one job at a time,
 * with `npm run -s bench`, and writes what it measured to the console as one JSON line per measure.
 * GitHub runs it on every pull request and every push to main (T6). Times differ from one machine to the
 * next, so it compares no time with a fixed number; it fails when a call grows many times slower than
 * its yardstick timed beside it, which is what the slowness T8 fixed looked like on any machine.
 * Every name is invented; nothing here is random.
 */
import { hoursFor } from 'c/kvellHours';
import { switchable } from 'c/kvellShiftSwitch';
import { planDay, usualDay } from 'c/kvellRules';
import { addDays } from 'c/kvellDateTime';
import { MONTH, sizedCenter } from './centers';
import fs from 'fs';
import path from 'path';

/**
 * How many times slower a call may be than its yardstick before the benchmark fails. Measured on the
 * development Mac, medium and large centers: a pay period's hours 0.8 of the 31 days planned (1.9 before
 * T8b), everyone's usual hours 1.2 of one usual day (39 to 60 before T8a). Set between the two, so the
 * old slowness fails it and ordinary differences between machines don't.
 */
const LIMITS = { hours: 1.4, usual: 10 };

const SIZES = [
    ['small', 6, 14],
    ['medium', 30, 95],
    ['large', 60, 140]
];

/**
 * A call and its yardstick, timed by turns (call, yardstick, call, ...) five times each on fresh data
 * sets, so a slow moment on a shared machine falls on both alike: the middle of each, in milliseconds.
 */
function timedBeside(fresh, work, yardstick) {
    const once = (job) => {
        const data = fresh();
        const start = performance.now();
        job(data);
        return performance.now() - start;
    };
    const a = [];
    const b = [];
    for (let i = 0; i < 5; i++) {
        a.push(once(work));
        b.push(once(yardstick));
    }
    const middle = (runs) => Math.round(runs.sort((x, y) => x - y)[2] * 10) / 10;
    return [middle(a), middle(b)];
}

/** The middle of three timings of `work`, in milliseconds; `fresh` gives each run its own data set. */
function timed(fresh, work) {
    const runs = [0, 1, 2].map(() => {
        const data = fresh();
        const start = performance.now();
        work(data);
        return performance.now() - start;
    });
    return { ms: Math.round(runs.sort((a, b) => a - b)[1] * 10) / 10 };
}

describe('engine benchmark', () => {
    test('small, medium and large, cold and warm', () => {
        const results = [];
        const ratios = [];
        const days = [];
        for (let date = MONTH.from; date <= MONTH.to; date = addDays(date, 1)) days.push(date);
        for (const [size, rooms, staff] of SIZES) {
            const cold = () => sizedCenter(rooms, staff);
            const one = sizedCenter(rooms, staff);
            const warm = () => one;
            hoursFor(one, MONTH);
            switchable(one, '2026-12-09');
            results.push({ size, measure: 'hours, 31 days, cold', ...timed(cold, (d) => hoursFor(d, MONTH)) });
            results.push({ size, measure: 'hours, 31 days, warm', ...timed(warm, (d) => hoursFor(d, MONTH)) });
            results.push({ size, measure: 'usual hours, every teacher, cold', ...timed(cold, (d) => switchable(d, '2026-12-09')) });
            results.push({ size, measure: 'usual hours, every teacher, warm', ...timed(warm, (d) => switchable(d, '2026-12-09')) });
            // The yardsticks, timed by turns with their call: every day of the period planned, and one usual day.
            const [hours, planned] = timedBeside(cold, (d) => hoursFor(d, MONTH), (d) => days.forEach((date) => planDay(d, date)));
            const [usualAll, usual] = timedBeside(cold, (d) => switchable(d, '2026-12-09'), (d) => usualDay(d, '2026-12-09'));
            results.push({ size, measure: 'a day planned, 31 days, cold', ms: planned });
            results.push({ size, measure: 'the usual day, cold', ms: usual });
            ratios.push({ size, measure: 'hours per day planned', ratio: hours / Math.max(planned, 0.1), most: LIMITS.hours });
            ratios.push({ size, measure: 'usual hours per usual day', ratio: usualAll / Math.max(usual, 0.1), most: LIMITS.usual });
        }
        const wasm = fs.statSync(path.join(__dirname, '../../core/screens/staticresources/kvellRules.resource')).size;
        results.push({ measure: 'rules WebAssembly, bytes', bytes: wasm });
        for (const r of [...results, ...ratios]) console.log(JSON.stringify(r));
        // Only the large and medium centers: a small one's times are too short to compare.
        const over = ratios.filter((r) => r.size !== 'small' && r.ratio > r.most);
        expect(over).toEqual([]);
    });
});
