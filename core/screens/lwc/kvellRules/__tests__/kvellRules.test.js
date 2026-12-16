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

    test('R38 R40 a stand-in\'s answer is kept, and its pieces, block ids, options and shifts are worked out only when read', () => {
        const data = away();
        const answer = doorway.standInFor(data, MONDAY, 't-ana');
        expect(doorway.standInFor(data, MONDAY, 't-ana')).toBe(answer);
        for (const later of ['pieces', 'blockIds', 'options', 'shifts', 'byShift']) expect(typeof Object.getOwnPropertyDescriptor(answer, later).get).toBe('function');
        expect(answer.allDay).toBe(true);
        expect(answer.pieces).toEqual([{ roomId: 'r-tod', start: '07:00', end: '18:00' }]);
        expect(answer.pieces).toBe(answer.pieces);
        expect(answer.blockIds).toEqual(['b1']);
        expect(answer.options.map((o) => o.teacherId)).toEqual(['t-ben', 't-cara', 't-dov']);
        expect([answer.shifts, answer.byShift]).toEqual([[], false]);
    });

    test('R14 R11 coverFor answers as coverRefusal and coverOptions, asking one question; kept per data set, date and stretch', () => {
        const { startEngineNow } = require('c/kvellEngine');
        const engine = startEngineNow(require('@salesforce/resourceUrl/kvellRules').default);
        const data = smallCenter();
        const stretches = [['r-tod', '09:00', '10:00'], ['r-pre', '07:00', '18:00'], ['r-gone', '09:00', '10:00'], ['r-tod', '10:00', '09:00'], ['r-tod', '9', '10:00'], ['r-tod', '09:03', '10:00']];
        for (const [place, start, end] of stretches) {
            const refused = engine.ask('coverRefusal', data, MONDAY, place, start, end);
            const answer = doorway.coverFor(data, MONDAY, place, start, end);
            expect([place, start, end, answer]).toEqual([place, start, end, { refused, options: refused ? [] : engine.ask('coverOptions', data, MONDAY, place, start, end) }]);
            expect(doorway.coverFor(data, MONDAY, place, start, end)).toBe(answer);
        }
    });

    test('R14 cover is said, never thrown; a refusal asked of the rules throws their CoverRefused', () => {
        const data = smallCenter();
        expect(doorway.coverFor(data, MONDAY, 'r-gone', '09:00', '10:00')).toEqual({ refused: 'noSuchRoom', options: [] });
        expect(doorway.coverFor(data, MONDAY, 'r-tod', '09:00', '10:00').refused).toBeNull();
        const refused = new (require('c/kvellEngine').CoverRefused)('noSuchRoom');
        expect(refused).toBeInstanceOf(Error);
        expect([refused.name, refused.kind, refused.message]).toEqual(['CoverRefused', 'noSuchRoom', 'Refused: noSuchRoom']);
    });

    test('ACT-15 the answers every screen shares are frozen all through, so no screen can change them for the others', () => {
        const data = smallCenter();
        const frozenThrough = (x) => !x || typeof x !== 'object' || (Object.isFrozen(x) && Object.values(x).every(frozenThrough));
        const absent = data.teachers[0].id;
        data.absences = [...(data.absences ?? []), { id: 'a-shared', teacherId: absent, date: MONDAY, start: null, end: null }];
        const standIn = doorway.standInFor(data, MONDAY, absent);
        // A stand-in's parts are worked out when first read, and frozen then.
        const parts = { pieces: standIn.pieces, blockIds: standIn.blockIds, options: standIn.options };
        const shared = {
            planDay: doorway.planDay(data, MONDAY),
            usualDay: doorway.usualDay(data, MONDAY),
            usualRoomBlocks: doorway.usualRoomBlocks(data, MONDAY),
            coverFor: doorway.coverFor(data, MONDAY, 'r-tod', '09:00', '10:00'),
            coverForRefused: doorway.coverFor(data, MONDAY, 'r-gone', '09:00', '10:00'),
            standInFor: standIn,
            standInPieces: parts.pieces,
            standInBlockIds: parts.blockIds,
            standInOptions: parts.options
        };
        expect(shared.coverFor.options.length).toBeGreaterThan(0);
        expect(shared.usualRoomBlocks.length).toBeGreaterThan(0);
        expect([shared.planDay.rooms.length, parts.pieces.length, parts.options.length]).toEqual([expect.any(Number), expect.any(Number), expect.any(Number)]);
        expect(parts.pieces.length).toBeGreaterThan(0);
        expect(Object.fromEntries(Object.entries(shared).map(([k, v]) => [k, frozenThrough(v)]))).toEqual({
            planDay: true, usualDay: true, usualRoomBlocks: true, coverFor: true, coverForRefused: true,
            standInFor: true, standInPieces: true, standInBlockIds: true, standInOptions: true
        });
        // Shared, so a screen that tries to change one changes nothing for the others.
        expect(() => {
            'use strict';
            shared.planDay.rooms.push({});
        }).toThrow(TypeError);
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
    afterEach(() => {
        jest.dontMock('c/kvellEngine');
        jest.dontMock('@salesforce/resourceUrl/kvellRules');
        jest.resetModules();
    });

    /**
     * The doorway over the real rules, with every engine it starts watched, and every question asked of
     * them (`asks`, [question, ...arguments]). `failFirst` names the call into the rules ('ask', 'hold'
     * or 'release') whose first use fails as a trap does.
     */
    function watched({ failFirst = null } = {}) {
        const engines = [];
        const asks = [];
        let failed = !failFirst;
        const trap = () => {
            failed = true;
            throw Object.assign(new Error('The rules stopped working (unreachable); start them again.'), { stopped: true });
        };
        jest.doMock('c/kvellEngine', () => {
            const real = jest.requireActual('c/kvellEngine');
            return {
                ...real,
                startEngineNow: (module) => {
                    const engine = real.startEngineNow(module);
                    const seen = {
                        ...engine,
                        ask: (...args) => {
                            if (!failed && failFirst === 'ask') trap();
                            asks.push(args);
                            return engine.ask(...args);
                        },
                        hold: (data) => {
                            if (!failed && failFirst === 'hold') trap();
                            return engine.hold(data);
                        },
                        release: (token) => {
                            if (!failed && failFirst === 'release') trap();
                            return engine.release(token);
                        }
                    };
                    engines.push(engine);
                    return seen;
                }
            };
        });
        return { engines, asks, rules: require('c/kvellRules') };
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

    test('ACT-15 the next open day is kept per data set and date: asked of the rules once', () => {
        const { smallCenter, MONDAY, TUESDAY } = require('kvell-test/testCenters');
        const { asks, rules } = watched();
        const data = smallCenter();
        const next = rules.nextOpenDay(data, MONDAY);
        expect(rules.nextOpenDay(data, MONDAY)).toBe(next);
        rules.nextOpenDay(data, TUESDAY);
        expect(asks.filter(([q]) => q === 'nextOpenDay').map(([, , date]) => date)).toEqual([MONDAY, TUESDAY]);
    });

    test.each([
        ['pieces, then options', ['pieces', 'options']],
        ['options, then pieces', ['options', 'pieces']]
    ])('R38 a stand-in\'s pieces and options come from one question, whichever is read first (%s)', (_, order) => {
        const { smallCenter, MONDAY } = require('kvell-test/testCenters');
        const { asks, rules } = watched();
        const data = smallCenter({ absences: [{ id: 'a1', teacherId: 't-ana', date: MONDAY }] });
        const answer = rules.standInFor(data, MONDAY, 't-ana');
        // As Assign cover reads them: const { pieces, options } = standInFor(...).
        for (const key of order) expect(answer[key].length).toBeGreaterThan(0);
        expect(asks.map(([q]) => q).filter((q) => q.startsWith('standIn') && q !== 'standInCovers')).toEqual(['standInOptions']);
    });

    test('a question the failing rules couldn\'t answer throws; the next is answered by the rules started again', () => {
        const { smallCenter, MONDAY } = require('kvell-test/testCenters');
        const { engines, rules } = watched({ failFirst: 'ask' });
        const data = smallCenter();
        expect(() => rules.planDay(data, MONDAY)).toThrow('The rules stopped working');
        expect(engines).toHaveLength(2);
        expect(rules.planDay(data, MONDAY).date).toBe(MONDAY);
        expect(engines[1].heldCount()).toBe(1);
    });

    test.each(['hold', 'release'])('rules failing while records are copied in or let go (%s) start again too, so the next data set is answered', (call) => {
        const { smallCenter, MONDAY } = require('kvell-test/testCenters');
        const { engines, rules } = watched({ failFirst: call });
        const sets = Array.from({ length: 6 }, () => smallCenter());
        // Holding: the first data set fails. Letting go: the fifth, which lets the first go.
        const failsAt = call === 'hold' ? 0 : 4;
        sets.forEach((data, i) => {
            if (i === failsAt) expect(() => rules.planDay(data, MONDAY)).toThrow('The rules stopped working');
            else expect(rules.planDay(data, MONDAY).date).toBe(MONDAY);
        });
        expect(engines).toHaveLength(2);
        expect(rules.planDay(sets[failsAt], MONDAY).date).toBe(MONDAY);
    });

    test('ACT-2 screens are drawn again a moment after the rules started again at once, never in a loop', async () => {
        const { smallCenter, MONDAY } = require('kvell-test/testCenters');
        let traps = 1;
        jest.doMock('c/kvellEngine', () => {
            const real = jest.requireActual('c/kvellEngine');
            return {
                ...real,
                startEngineNow: (module) => {
                    const engine = real.startEngineNow(module);
                    return {
                        ...engine,
                        ask: (...args) => {
                            if (traps > 0) {
                                traps--;
                                throw Object.assign(new Error('The rules stopped working (x).'), { stopped: true });
                            }
                            return engine.ask(...args);
                        }
                    };
                }
            };
        });
        const rules = require('c/kvellRules');
        const data = smallCenter();
        const drawn = [];
        const draw = () => {
            try {
                drawn.push(rules.isUsableRatio(4) ? 'answered' : 'no');
            } catch (e) {
                drawn.push(e.stopped ? 'stopped' : 'not ready');
            }
        };
        rules.onRulesBack(draw);
        // A screen's drawing that meets two failures: told once, a moment later, not during it.
        draw();
        traps = 1;
        expect(() => rules.planDay(data, MONDAY)).toThrow('stopped');
        expect(drawn).toEqual(['stopped']);
        await Promise.resolve();
        expect(drawn).toEqual(['stopped', 'answered']);
        // Records that make the rules fail every time: drawn again once, never in a loop.
        traps = Infinity;
        expect(() => rules.dayStatus(null)).toThrow('stopped');
        for (let i = 0; i < 5; i++) await Promise.resolve();
        expect(drawn).toEqual(['stopped', 'answered', 'stopped']);
    });

    test('ACT-2 a screen whose redraw fails stops no other, and never makes rulesReady() fail', async () => {
        let now = 0;
        let traps = 1;
        jest.doMock('c/kvellEngine', () => {
            const real = jest.requireActual('c/kvellEngine');
            const trapping = (engine) => ({
                ...engine,
                ask: (...args) => {
                    if (traps > 0) {
                        traps--;
                        throw Object.assign(new Error('The rules stopped working (x).'), { stopped: true });
                    }
                    return engine.ask(...args);
                }
            });
            return {
                ...real,
                startEngineNow: (module) => {
                    if (++now > 1) throw new RangeError('too large to start at once');
                    return trapping(real.startEngineNow(module));
                },
                startEngine: async (module) => trapping(real.startEngineNow(module))
            };
        });
        const rules = require('c/kvellRules');
        const drawn = [];
        rules.onRulesBack(() => {
            throw new Error('a screen that fails to draw');
        });
        rules.onRulesBack(() => drawn.push(rules.isUsableRatio(4)));
        expect(() => rules.isUsableRatio(4)).toThrow('stopped');
        await expect(rules.rulesReady()).resolves.toBeUndefined();
        expect(drawn).toEqual([true]);
    });

    test('a page that can\'t start the rules at once starts them the waiting way, once, and says so if that fails', async () => {
        const { smallCenter, MONDAY } = require('kvell-test/testCenters');
        let starts = 0;
        let now = 0;
        let fail = true;
        jest.doMock('c/kvellEngine', () => {
            const real = jest.requireActual('c/kvellEngine');
            return {
                ...real,
                startEngineNow: (module) => {
                    now++;
                    if (now === 1) {
                        const engine = real.startEngineNow(module);
                        return { ...engine, ask: () => { throw Object.assign(new Error('The rules stopped working (x).'), { stopped: true }); } };
                    }
                    throw new RangeError('too large to start at once');
                },
                startEngine: async (module) => {
                    starts++;
                    await Promise.resolve();
                    if (fail) throw new Error('could not start');
                    return real.startEngineNow(module);
                }
            };
        });
        const rules = require('c/kvellRules');
        const data = smallCenter();
        expect(() => rules.planDay(data, MONDAY)).toThrow('stopped');
        // While the waiting start runs, a question is refused as not ready, and starts nothing more.
        expect(() => rules.planDay(data, MONDAY)).toThrow('not ready');
        expect(() => rules.planDay(data, MONDAY)).toThrow('not ready');
        expect(starts).toBe(1);
        await expect(rules.rulesReady()).rejects.toThrow('could not be started again');
        fail = false;
        await expect(rules.rulesReady()).resolves.toBeUndefined();
        expect(rules.planDay(data, MONDAY).date).toBe(MONDAY);
    });

    test('ACT-2 screens are drawn again once a waiting start has the rules back, but never for a start their own drawing needed', async () => {
        let now = 0;
        let traps = 1; // the questions that fail as a trap does, from the start
        jest.doMock('c/kvellEngine', () => {
            const real = jest.requireActual('c/kvellEngine');
            return {
                ...real,
                startEngineNow: (module) => {
                    if (++now > 1) throw new RangeError('too large to start at once');
                    return trapping(real.startEngineNow(module));
                },
                startEngine: async (module) => trapping(real.startEngineNow(module))
            };
            function trapping(engine) {
                return {
                    ...engine,
                    ask: (...args) => {
                        if (traps > 0) {
                            traps--;
                            throw Object.assign(new Error('The rules stopped working (x).'), { stopped: true });
                        }
                        return engine.ask(...args);
                    }
                };
            }
        });
        const rules = require('c/kvellRules');
        const drawn = [];
        // A screen that draws again when told, asking the rules something they keep no answer to.
        const draw = () => {
            try {
                drawn.push(rules.isUsableRatio(4) ? 'answered' : 'no');
            } catch (e) {
                drawn.push(e.stopped ? 'stopped' : 'not ready');
            }
        };
        const stop = rules.onRulesBack(draw);
        draw();
        expect(drawn).toEqual(['stopped']);
        await rules.rulesReady();
        expect(drawn).toEqual(['stopped', 'answered']);
        // Records that make the rules fail every time: drawn again once, never in a loop.
        traps = Infinity;
        expect(() => rules.dayStatus(null)).toThrow('stopped');
        expect(() => rules.dayStatus(null)).toThrow('not ready');
        await rules.rulesReady();
        expect(drawn).toEqual(['stopped', 'answered', 'stopped']);
        for (let i = 0; i < 4; i++) await rules.rulesReady().catch(() => {});
        expect(drawn).toEqual(['stopped', 'answered', 'stopped']);
        // A screen gone is told nothing.
        stop();
        traps = 0;
        await rules.rulesReady();
        expect(drawn).toEqual(['stopped', 'answered', 'stopped']);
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

    const COULD_NOT_LOAD = "Kvell couldn't load its rules. Check the connection and try again.";
    const RESOURCE = path.join(__dirname, '..', '..', '..', 'staticresources', 'kvellRules.resource');
    const fetchedBytes = (bytes) => ({ ok: true, status: 200, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) });

    test.each([
        ['a refused answer (503)', () => async () => ({ ok: false, status: 503 })],
        ['a network failure (Chrome: Failed to fetch)', () => async () => Promise.reject(new TypeError('Failed to fetch'))],
        ['a network failure (Safari: Load failed)', () => async () => Promise.reject(new TypeError('Load failed'))],
        ['WebAssembly refusing to compile', () => async () => fetchedBytes(Buffer.from('not the rules'))]
    ])('ACT-1 rules that could not be loaded, by %s, are said in plain words to whoever waits, and fetched again when asked again', async (_, failing) => {
        jest.doMock('@salesforce/resourceUrl/kvellRules', () => ({ default: '/resource/kvellRules' }));
        global.fetch = jest.fn(failing());
        try {
            const rules = require('c/kvellRules');
            await expect(rules.rulesReady()).rejects.toThrow(COULD_NOT_LOAD);
            await expect(rules.rulesReady()).rejects.toThrow(COULD_NOT_LOAD);
            expect(global.fetch).toHaveBeenCalledTimes(2);
        } finally {
            delete global.fetch;
        }
    });

    test('ACT-1 rules that compiled but could not start are said in plain words', async () => {
        jest.doMock('@salesforce/resourceUrl/kvellRules', () => ({ default: '/resource/kvellRules' }));
        jest.doMock('c/kvellEngine', () => ({ ...jest.requireActual('c/kvellEngine'), startEngine: async () => Promise.reject(new WebAssembly.LinkError('import missing')) }));
        global.fetch = jest.fn(async () => fetchedBytes(fs.readFileSync(RESOURCE)));
        try {
            const rules = require('c/kvellRules');
            await expect(rules.rulesReady()).rejects.toThrow(COULD_NOT_LOAD);
        } finally {
            delete global.fetch;
        }
    });

    test('ACT-1 a download that hangs is given up after 30 seconds, in plain words, and tried again when asked again', async () => {
        jest.useFakeTimers();
        jest.doMock('@salesforce/resourceUrl/kvellRules', () => ({ default: '/resource/kvellRules' }));
        global.fetch = jest.fn(() => new Promise(() => {}));
        try {
            const rules = require('c/kvellRules');
            const waiting = rules.rulesReady();
            let said = null;
            waiting.catch((e) => {
                said = e.message;
            });
            await jest.advanceTimersByTimeAsync(29_000);
            expect(said).toBeNull();
            await jest.advanceTimersByTimeAsync(1_000);
            expect(said).toBe(COULD_NOT_LOAD);
            rules.rulesReady().catch(() => {});
            expect(global.fetch).toHaveBeenCalledTimes(2);
        } finally {
            jest.useRealTimers();
            delete global.fetch;
        }
    });

    test('R5 while the rules start again the waiting way, teachersAsOf answers from what it last said, or the records as held, and never throws', async () => {
        const { smallCenter, MONDAY, TUESDAY } = require('kvell-test/testCenters');
        let now = 0;
        let trap = false;
        let finish;
        jest.doMock('c/kvellEngine', () => {
            const real = jest.requireActual('c/kvellEngine');
            return {
                ...real,
                startEngineNow: (module) => {
                    if (++now > 1) throw new RangeError('too large to start at once');
                    const engine = real.startEngineNow(module);
                    return {
                        ...engine,
                        ask: (...args) => {
                            if (trap) throw Object.assign(new Error('The rules stopped working (x).'), { stopped: true });
                            return engine.ask(...args);
                        }
                    };
                },
                startEngine: (module) =>
                    new Promise((resolve) => {
                        finish = () => resolve(real.startEngineNow(module));
                    })
            };
        });
        const rules = require('c/kvellRules');
        const leaving = smallCenter({ teachers: [...smallCenter().teachers.slice(0, 3), { id: 't-dov', name: 'Dov Test', role: 'lead', active: true, inactiveFrom: TUESDAY }] });
        const other = smallCenter();
        const monday = rules.teachersAsOf(leaving, MONDAY);
        expect(monday).toBe(leaving);
        // The rules fail on the next question (midnight has passed: another today), and start the waiting way.
        trap = true;
        expect(rules.teachersAsOf(leaving, TUESDAY)).toBe(monday);
        trap = false;
        expect(() => rules.planDay(other, MONDAY)).toThrow('not ready');
        expect(rules.teachersAsOf(leaving, TUESDAY)).toBe(monday);
        expect(rules.teachersAsOf(other, TUESDAY)).toBe(other);
        expect(rules.teachersAsOf(null, TUESDAY)).toBeNull();
        finish();
        await rules.rulesReady();
        // Back: the rules' own answer, Dov inactive from Tuesday.
        expect(rules.teachersAsOf(leaving, TUESDAY).teachers[3].active).toBe(false);
    });
});
