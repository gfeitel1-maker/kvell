/**
 * Recording the rules' cases (scripts/coverCases/record.mjs): run as a Jest setup file, it wraps every
 * rule the doorway (c/kvellRules) offers, and notes each call a test file makes itself (not the calls a
 * screen or another module makes) with the test's name, what it was asked and what it answered. At the
 * end of the file it writes them to $KVELL_RECORD_DIR. Only record.mjs uses it.
 */
const fs = require('fs');
const path = require('path');

// JSON has no Infinity or NaN: a number it can't hold is written { "$number": "Infinity" }.
global.mockJson = (x) => JSON.stringify(x, (k, v) => (typeof v === 'number' && !Number.isFinite(v) ? { $number: String(v) } : v));

jest.mock('c/coverageRules', () => {
    const real = jest.requireActual('c/coverageRules');
    const source = require('fs').readFileSync(require('path').join(__dirname, '../../core/screens/lwc/kvellRules/kvellRules.js'), 'utf8');
    const names = /export \{([^}]*)\} from 'c\/coverageRules'/.exec(source)[1].split(',').map((n) => n.trim()).filter(Boolean);
    const wrapped = { ...real };
    for (const name of names) {
        if (typeof real[name] !== 'function') continue;
        wrapped[name] = function recorded(...args) {
            // The caller is the frame after this one: record only a test file's own calls.
            const caller = (new Error().stack.split('\n')[2] ?? '');
            const test = expect.getState().currentTestName;
            const own = /\/__tests__\/|\/scripts\/[^/]+\.test\.js/.test(caller) && test;
            const asked = own ? global.mockJson(args) : null;
            let answer;
            try {
                answer = real[name].apply(this, args);
            } catch (e) {
                if (own) global.mockRecorded.push({ test, ask: name, with: asked, throws: { name: e.name, kind: e.kind ?? null } });
                throw e;
            }
            if (own) global.mockRecorded.push({ test, ask: name, with: asked, answer: answer === undefined ? '$undefined' : global.mockJson(answer) });
            return answer;
        };
    }
    return wrapped;
});

global.mockRecorded = [];

afterAll(() => {
    const file = path.relative(path.join(__dirname, '../..'), expect.getState().testPath);
    const out = path.join(process.env.KVELL_RECORD_DIR, file.replace(/[/\\]/g, '__') + '.json');
    fs.writeFileSync(out, JSON.stringify({ file, calls: global.mockRecorded }));
});
