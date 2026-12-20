/**
 * The engine's benchmark (docs/engineering/benchmarks.md): small, medium and large synthetic centers,
 * timed cold (a data set the rules haven't seen) and warm (the same data set asked again), for the
 * calls the review named: a pay period's hours (LEAVE-500, R60), and every teacher's usual hours on a
 * day (the shift switch's list, R46). Not part of the test suite: it runs on its own, one job at a time,
 * with `npm run -s bench`, and writes what it measured to the console as one JSON line per measure.
 * Every name is invented; nothing here is random.
 */
import { hoursFor } from 'c/kvellHours';
import { switchable } from 'c/kvellShiftSwitch';
import { MONTH, sizedCenter } from './centers';
import fs from 'fs';
import path from 'path';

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
        }
        const wasm = fs.statSync(path.join(__dirname, '../../core/screens/staticresources/kvellRules.resource')).size;
        results.push({ measure: 'rules WebAssembly, bytes', bytes: wasm });
        for (const r of results) console.log(JSON.stringify(r));
        expect(results.length).toBeGreaterThan(0);
    });
});
