/**
 * The rules' doorway over the rules as WebAssembly: every case of the rules (core/engine/rules/cases)
 * whose question the doorway offers, asked through the doorway, with its holding of records and its
 * kept answers in the way; then what the doorway itself does.
 */
const fs = require('fs');
const path = require('path');
const { encode, decode } = require('c/kvellEngine');
const doorway = require('c/kvellRules');

const CASES = path.join(__dirname, '..', '..', '..', '..', 'engine', 'rules', 'cases');

/** The cases whose question the doorway offers by the same name, each with its arguments ready. */
function doorwayCases() {
    const out = [];
    for (const file of fs.readdirSync(CASES).filter((f) => f.endsWith('.json')).sort()) {
        const { centers, cases } = JSON.parse(fs.readFileSync(path.join(CASES, file), 'utf8'));
        for (const c of cases) {
            if (typeof doorway[c.ask] !== 'function' || c.ask === 'rulesReady') continue;
            const args = () => c.with.map((a) => (a && typeof a === 'object' && typeof a.$center === 'string' ? decode(centers[a.$center]) : decode(a)));
            out.push({ file, ...c, args });
        }
    }
    return out;
}

const outcome = (run) => {
    try {
        return encode(run());
    } catch (e) {
        const words = e?.name === 'Error' || e?.name === 'CoverRefused' ? { message: e.message } : {};
        return `throws ${JSON.stringify({ name: e?.name ?? null, kind: e?.kind ?? null, ...words })}`;
    }
};
const expected = (c) => (c.throws ? `throws ${JSON.stringify({ name: c.throws.name, kind: c.throws.kind ?? null, ...(c.throws.message !== undefined ? { message: c.throws.message } : {}) })}` : encode(decode(c.answer)));

describe('every case of the rules the doorway offers, asked through it', () => {
    const cases = doorwayCases();

    test('the doorway is asked a good share of the cases', () => {
        expect(cases.length).toBeGreaterThan(300);
    });

    test.each(cases.map((c, i) => [`${c.file} ${i} ${c.ask}: ${c.name}`, c]))('%s', (_, c) => {
        expect(outcome(() => doorway[c.ask](...c.args()))).toBe(expected(c));
        // Asked again (held records, kept answers): the same.
        const args = c.args();
        expect(outcome(() => doorway[c.ask](...args))).toBe(outcome(() => doorway[c.ask](...args)));
    });
});

describe('what the doorway keeps, and how it starts the rules', () => {
    const { smallCenter, MONDAY, TUESDAY } = require('kvell-test/testCenters');
    const away = () => smallCenter({ absences: [{ id: 'a1', teacherId: 't-ana', date: MONDAY }] });

    test('R1 a day planned once per data set: asked again, the same plan; another data set, its own', () => {
        const data = smallCenter();
        const plan = doorway.planDay(data, MONDAY);
        expect(doorway.planDay(data, MONDAY)).toBe(plan);
        expect(doorway.planDay(data, TUESDAY)).not.toBe(plan);
        expect(doorway.planDay(smallCenter(), MONDAY)).not.toBe(plan);
        expect(doorway.planDay(smallCenter(), MONDAY)).toEqual(plan);
        expect(doorway.usualRoomBlocks(data, MONDAY)).toBe(doorway.usualRoomBlocks(data, MONDAY));
        expect(doorway.usualDay(data, MONDAY)).toBe(doorway.usualDay(data, MONDAY));
    });

    test('R5 the records as of today are the same object when nobody\'s day has come, and keep every teacher not changed', () => {
        const data = smallCenter();
        expect(doorway.teachersAsOf(data, MONDAY)).toBe(data);
        const leaving = smallCenter({ teachers: [...smallCenter().teachers.slice(0, 3), { id: 't-dov', name: 'Dov Test', role: 'lead', active: true, inactiveFrom: MONDAY }] });
        const asOf = doorway.teachersAsOf(leaving, MONDAY);
        expect(asOf).not.toBe(leaving);
        expect(doorway.teachersAsOf(leaving, MONDAY)).toBe(asOf);
        expect(asOf.teachers.slice(0, 3).every((t, i) => t === leaving.teachers[i])).toBe(true);
        expect(asOf.teachers[3]).toEqual({ ...leaving.teachers[3], active: false });
        expect(asOf.usualBlocks).toBe(leaving.usualBlocks);
        expect(doorway.teachersAsOf(leaving, '2026-12-01')).toBe(leaving);
        expect(doorway.teachersAsOf(null, MONDAY)).toBeNull();
    });

    test('R38 a stand-in\'s answer is kept, and its pieces, block ids and options are worked out only when read', () => {
        const data = away();
        const answer = doorway.standInFor(data, MONDAY, 't-ana');
        expect(doorway.standInFor(data, MONDAY, 't-ana')).toBe(answer);
        for (const later of ['pieces', 'blockIds', 'options']) expect(typeof Object.getOwnPropertyDescriptor(answer, later).get).toBe('function');
        expect(answer.allDay).toBe(true);
        expect(answer.pieces).toEqual([{ roomId: 'r-tod', start: '07:00', end: '18:00' }]);
        expect(answer.pieces).toBe(answer.pieces);
        expect(answer.blockIds).toEqual(['b1']);
        expect(answer.options.map((o) => o.teacherId)).toEqual(['t-ben', 't-cara', 't-dov']);
    });

    test('R14 cover is said, never thrown; a refusal asked of the rules throws their CoverRefused', () => {
        const data = smallCenter();
        expect(doorway.coverFor(data, MONDAY, 'r-gone', '09:00', '10:00')).toEqual({ refused: 'noSuchRoom', options: [] });
        expect(doorway.coverFor(data, MONDAY, 'r-tod', '09:00', '10:00').refused).toBeNull();
        const refused = new doorway.CoverRefused('noSuchRoom');
        expect(refused).toBeInstanceOf(Error);
        expect([refused.name, refused.kind, refused.message]).toEqual(['CoverRefused', 'noSuchRoom', 'Refused: noSuchRoom']);
    });

    test('R35 names in the order the rules give them', () => {
        const names = ['Room 10', 'room 2', undefined, 'Ana', 'Émile'];
        const pairs = names.flatMap((a) => names.map((b) => [a, b]));
        const { startEngineNow } = require('c/kvellEngine');
        const engine = startEngineNow(require('@salesforce/resourceUrl/kvellRules').default);
        for (const [a, b] of pairs) expect([a, b, doorway.compareNames(a, b)]).toEqual([a, b, engine.ask('compareNames', a, b)]);
    });

    test('R36 the repeats a usual block may have are the ones the rules read', () => {
        for (const repeat of doorway.REPEATS) expect(doorway.repeatOf({ repeats: repeat })).toBe(repeat);
        expect(doorway.REPEATS).toEqual(['weekly', 'dates']);
        expect(Object.isFrozen(doorway.REPEATS)).toBe(true);
    });
});

describe('the doorway holds a few data sets, and starts the rules again when they fail', () => {
    beforeEach(() => jest.resetModules());
    afterEach(() => jest.resetModules());

    /** The doorway over the real rules, with every engine it starts watched (and its first question failing, when asked). */
    function watched({ failFirst = false } = {}) {
        const engines = [];
        let failed = !failFirst;
        jest.doMock('c/kvellEngine', () => {
            const real = jest.requireActual('c/kvellEngine');
            return {
                ...real,
                startEngineNow: (module) => {
                    const engine = real.startEngineNow(module);
                    const seen = {
                        ...engine,
                        ask: (...args) => {
                            if (!failed) {
                                failed = true;
                                throw Object.assign(new Error('The rules stopped working (unreachable); start them again.'), { stopped: true });
                            }
                            return engine.ask(...args);
                        }
                    };
                    engines.push(engine);
                    return seen;
                }
            };
        });
        return { engines, rules: require('c/kvellRules') };
    }

    test('at most four data sets are held; an older one is held again when it is asked about', () => {
        const { smallCenter, MONDAY } = require('kvell-test/testCenters');
        const { engines, rules } = watched();
        const sets = Array.from({ length: 6 }, () => smallCenter());
        for (const data of sets) rules.planDay(data, MONDAY);
        expect(engines[0].heldCount()).toBe(4);
        expect(rules.nextOpenDay(sets[0], MONDAY)).toBe('2026-12-08');
        expect(engines[0].heldCount()).toBe(4);
    });

    test('a question the failing rules couldn\'t answer throws; the next is answered by the rules started again', () => {
        const { smallCenter, MONDAY } = require('kvell-test/testCenters');
        const { engines, rules } = watched({ failFirst: true });
        const data = smallCenter();
        expect(() => rules.planDay(data, MONDAY)).toThrow('The rules stopped working');
        expect(engines).toHaveLength(2);
        expect(rules.planDay(data, MONDAY).date).toBe(MONDAY);
        expect(engines[1].heldCount()).toBe(1);
    });

    test('in a browser the rules are fetched and started before they answer; until then a question is refused', async () => {
        const bytes = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'staticresources', 'kvellRules.resource'));
        jest.doMock('@salesforce/resourceUrl/kvellRules', () => ({ default: '/resource/kvellRules' }));
        const asked = [];
        global.fetch = jest.fn(async (url) => {
            asked.push(url);
            return { ok: true, status: 200, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) };
        });
        try {
            const rules = require('c/kvellRules');
            expect(() => rules.planDay({}, '2026-12-07')).toThrow('not ready');
            await rules.rulesReady();
            expect(asked).toEqual(['/resource/kvellRules']);
            expect(rules.isUsableRatio(4)).toBe(true);
        } finally {
            delete global.fetch;
        }
    });

    test('rules that could not be fetched are said to whoever waits, and fetched again when asked again', async () => {
        jest.doMock('@salesforce/resourceUrl/kvellRules', () => ({ default: '/resource/kvellRules' }));
        global.fetch = jest.fn(async () => ({ ok: false, status: 503 }));
        try {
            const rules = require('c/kvellRules');
            await expect(rules.rulesReady()).rejects.toThrow("Kvell's rules could not be loaded (503).");
            await expect(rules.rulesReady()).rejects.toThrow('(503)');
            expect(global.fetch).toHaveBeenCalledTimes(2);
        } finally {
            delete global.fetch;
        }
    });
});
