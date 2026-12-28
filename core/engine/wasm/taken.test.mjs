/**
 * R63 through the WebAssembly build: when each person is taken, as kept, against the center's whole plan with
 * no time out in it, day by day, on the random made-up centers the recorded comparison uses
 * (core/engine/compare/centers.mjs), whose records are awkward in every way they can arrive: ids repeated,
 * times and dates that aren't, weekdays as text. Here they also repeat over weeks and have first days and
 * dates far off. core/engine/rules/tests/taken_random.rs does the same natively, on centers of its own.
 * Needs the release build:
 *
 *   (cd core/engine && cargo build -p kvell-engine-wasm --release --target wasm32-unknown-unknown)
 *   node --test core/engine/wasm/taken.test.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { startEngine } from '../../screens/lwc/kvellEngine/kvellEngine.ts';
import { centerFrom, dateFrom, randomFrom } from '../compare/centers.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const BUILD = fs.readFileSync(path.join(here, '../target/wasm32-unknown-unknown/release/kvell_engine_wasm.wasm'));
const FIRST = '2026-12-07';
const CENTERS = 400;

const addDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

/** One of those centers, repeating over 1 to 8 weeks, some weeks numbered, with first days and far dates. */
function center(seed) {
    const r = randomFrom(seed);
    const data = centerFrom(r, FIRST, 28);
    const cycleWeeks = (seed % 8) + 1;
    data.center.cycleWeeks = cycleWeeks;
    data.center.weekMarks = Array.from({ length: r.int(0, 2) }, () => ({ date: dateFrom(FIRST, 80, r), week: r.int(1, cycleWeeks) }));
    for (const b of data.usualBlocks) {
        if (r.chance(0.5)) b.weeks = Array.from({ length: cycleWeeks }, (_, i) => i + 1).filter(() => r.chance(0.5));
        if (b.effectiveUntil && r.chance(0.3)) b.effectiveUntil = '2099-12-31';
    }
    for (const t of data.teachers) if (r.chance(0.15)) t.firstDay = dateFrom(FIRST, 80, r);
    for (const d of [...data.center.specialDays, ...data.programDays]) if (r.chance(0.2)) d.repeatUntil = r.pick(['2099-12-31', dateFrom(FIRST, 80, r)]);
    return data;
}

/** Someone's stretches on a planned day, joined where they meet. */
function planned(segments) {
    const out = [];
    for (const { start, end } of segments) {
        const last = out[out.length - 1];
        if (last?.end === start) last.end = end;
        else out.push({ start, end });
    }
    return out;
}

test('the kept form is the plan on every day, on random awkward centers', async () => {
    const engine = await startEngine(BUILD);
    const days = [];
    for (let n = 0; n < 84; n += 1) days.push(addDays(FIRST, n));
    for (let n = -9; n < 9; n += 1) days.push(addDays('2099-12-31', n));
    let taken = 0;
    let refused = 0;
    for (let seed = 1; seed <= CENTERS; seed += 1) {
        const data = center(seed);
        const bare = engine.hold({ ...data, absences: [] });
        // The first with each id, as the plan keeps them.
        const ids = [...new Set(data.teachers.map((t) => t.id))].filter((id) => id !== undefined);
        const near = days.filter((_, i) => i < 84 ? (i + seed) % 3 === 0 : true);
        let kept;
        try {
            kept = engine.ask('takenFrom', data, ids, FIRST);
        } catch (e) {
            // Records the plan itself refuses (a center's hours that aren't times) are refused, not kept.
            assert.throws(() => engine.ask('planDay', bare, FIRST), { name: e.name, message: e.message }, `seed ${seed}`);
            refused += 1;
            engine.release(bare);
            continue;
        }
        for (const date of near) {
            const plan = engine.ask('planDay', bare, date);
            ids.forEach((id, i) => {
                const person = plan.teachers.find((t) => t.teacherId === id);
                const want = planned(person?.segments ?? []).map((t) => ({ date, ...t }));
                assert.deepEqual(engine.ask('takenBetween', kept[i], date, date), want, `seed ${seed}, ${id} on ${date}`);
                taken += want.length > 0 ? 1 : 0;
            });
        }
        engine.release(bare);
    }
    // The run says something: most centers are kept, and people are taken on many of the days.
    assert.ok(taken > 20000 && refused < CENTERS / 4, `${taken} days taken, ${refused} centers refused`);
});
