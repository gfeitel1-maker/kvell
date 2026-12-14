/**
 * Recording the rules' cases (scripts/coverCases/record.mjs): run as a Jest setup file, it wraps each of
 * the rules' questions (questions.js), and notes each call a test file makes itself (directly, or
 * through a callback it hands to .map and the like; not the calls a screen or another module makes)
 * with the test's name, what it was asked and what it answered. A call counts as checked when the test
 * hands its answer, or part of it, to expect, or expects a plain value made after the last expect, or it threw; one
 * only used to set up another isn't. At the end of the file it writes them to $KVELL_RECORD_DIR. Only
 * record.mjs uses it.
 */
const fs = require('fs');
const path = require('path');

// JSON can't hold undefined, Infinity or NaN: they are written "$undefined" and { "$number": "Infinity" }.
global.mockJson = (x) => JSON.stringify(x, (k, v) => (v === undefined ? '$undefined' : typeof v === 'number' && !Number.isFinite(v) ? { $number: String(v) } : v));
global.mockRecorded = [];
// What a call threw: its name and kind, and the words a person reads for an Error or a CoverRefused (a
// TypeError's words, from records not shaped as docs/data.md says, are the language's own).
global.mockThrown = (e) => ({ name: e.name, kind: e.kind ?? null, ...(e.name === 'Error' || e.name === 'CoverRefused' ? { message: e.message } : {}) });
global.mockAnswers = new WeakMap(); // every object inside an answer -> the call that answered it

/** The first frame after the wrapper that names a file: the test file, when the test made the call. */
global.mockCalledFromTest = (stack) => {
    const frames = stack.split('\n').slice(2);
    const first = frames.find((f) => /\(?\/[^)]*:\d+:\d+\)?\s*$/.test(f));
    return Boolean(first) && /\/__tests__\/|\/scripts\/[^/]+\.test\.js/.test(first);
};

/** The rules' questions in `real` (a module), each wrapped to note the calls a test makes itself. */
global.mockWrapRules = (real) => {
    const names = require('./questions');
    const remember = (value, call, seen = 0) => {
        if (value === null || typeof value !== 'object' || global.mockAnswers.has(value) || seen > 50000) return seen;
        global.mockAnswers.set(value, call);
        for (const v of Object.values(value)) seen = remember(v, call, seen + 1);
        return seen;
    };
    const wrapped = { ...real };
    for (const name of names) {
        if (typeof real[name] !== 'function') continue;
        wrapped[name] = function recorded(...args) {
            const test = expect.getState().currentTestName;
            const own = test && global.mockCalledFromTest(new Error().stack);
            const asked = own ? global.mockJson(args) : null;
            let answer;
            try {
                answer = real[name].apply(this, args);
            } catch (e) {
                if (own) global.mockRecorded.push({ test, ask: name, with: asked, throws: global.mockThrown(e), checked: true });
                throw e;
            }
            if (own) {
                const call = { test, ask: name, with: asked, answer: global.mockJson(answer), checked: false };
                global.mockRecorded.push(call);
                remember(answer, call);
            }
            return answer;
        };
    }
    return wrapped;
};

// The rules as the tests ask them: through their doorway (c/kvellRules), or through core/preview/testRules,
// which offers the doorway's calls and the smaller questions asked of the rules directly. A call testRules
// passes on to the doorway is noted once, as the test's call to testRules: the doorway's wrapper sees
// testRules's, not the test, as its caller.
jest.mock('kvell-test/testRules', () => global.mockWrapRules(jest.requireActual('kvell-test/testRules')));
jest.mock('c/kvellRules', () => global.mockWrapRules(jest.requireActual('c/kvellRules')));

let sinceExpect = 0; // the first call made after the last expect

/** What a test hands to expect: the calls whose answers it holds, or else the calls made since the last expect. */
function checked(received) {
    const found = new Set();
    const look = (value, depth) => {
        if (value === null || typeof value !== 'object' || depth > 3) return;
        const call = global.mockAnswers.get(value);
        if (call) return void found.add(call);
        for (const v of Object.values(value)) look(v, depth + 1);
    };
    look(received, 0);
    if (!found.size) {
        const test = expect.getState().currentTestName;
        for (const call of global.mockRecorded.slice(sinceExpect)) if (call.test === test) found.add(call);
    }
    for (const call of found) call.checked = true;
    sinceExpect = global.mockRecorded.length;
}

const realExpect = global.expect;
global.expect = new Proxy(realExpect, {
    apply(target, self, args) {
        if (typeof args[0] !== 'function') checked(args[0]);
        return Reflect.apply(target, self, args);
    }
});

afterAll(() => {
    const file = path.relative(path.join(__dirname, '../..'), realExpect.getState().testPath);
    const out = path.join(process.env.KVELL_RECORD_DIR, file.replace(/[/\\]/g, '__') + '.json');
    fs.writeFileSync(out, JSON.stringify({ file, calls: global.mockRecorded }));
});
