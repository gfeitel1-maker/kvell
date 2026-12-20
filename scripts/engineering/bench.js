/**
 * The engine's benchmark (docs/engineering/benchmarks.md): small, medium and large synthetic centers,
 * timed cold (a data set the rules haven't seen) and warm (the same data set asked again), for the
 * calls the review named: a pay period's hours (LEAVE-500, R60), and every teacher's usual hours on a
 * day (the shift switch's list, R46). Not part of the test suite: it runs on its own, one job at a time,
 * with `npm run -s bench`, and writes what it measured to the console as one JSON line per measure.
 * GitHub runs it on every pull request (T6). Times differ from one machine to the next, so it fails on
 * none of them; it fails when a call grows many times slower than planning the same days, timed in the
 * same run, which is what the slowness T8 fixed looked like on any machine.
 * Every name is invented; nothing here is random.
 */
import { hoursFor } from 'c/kvellHours';
import { switchable } from 'c/kvellShiftSwitch';
import { planDay, usualDay } from 'c/kvellRules';
import { MONTH, sizedCenter } from './centers';
import { addDays } from 'c/kvellDateTime';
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
            // The yardsticks, timed here and now: every day of the period planned, and one usual day.
            const planned = timed(cold, (d) => days.forEach((date) => planDay(d, date)));
            const usual = timed(cold, (d) => usualDay(d, '2026-12-09'));
            results.push({ size, measure: 'a day planned, 31 days, cold', ...planned });
            results.push({ size, measure: 'the usual day, cold', ...usual });
            const at = (m) => results.find((x) => x.size === size && x.measure === m).ms;
            ratios.push({ size, measure: 'hours per day planned', ratio: at('hours, 31 days, cold') / Math.max(planned.ms, 0.1), most: LIMITS.hours });
            ratios.push({ size, measure: 'usual hours per usual day', ratio: at('usual hours, every teacher, cold') / Math.max(usual.ms, 0.1), most: LIMITS.usual });
        }
        const wasm = fs.statSync(path.join(__dirname, '../../core/screens/staticresources/kvellRules.resource')).size;
        results.push({ measure: 'rules WebAssembly, bytes', bytes: wasm });
        for (const r of [...results, ...ratios]) console.log(JSON.stringify(r));
        // Only the large and medium centers: a small one's times are too short to compare.
        const over = ratios.filter((r) => r.size !== 'small' && r.ratio > r.most);
        expect(over).toEqual([]);
    });
});
