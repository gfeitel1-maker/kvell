/**
 * One Node for every check and every recording: the version in .nvmrc. Names are put in order by Node's
 * own language data (ICU), so another Node may order some names otherwise, and a recording made on it
 * would change answers with nothing changed in Kvell.
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const os = require('os');
const { PINNED, PINNED_ICU, recordingRefusal } = require('./pinnedNode');

const root = path.join(__dirname, '..');

describe('one Node, held in .nvmrc', () => {
    test('.nvmrc holds the Node every check runs on', () => {
        expect(fs.readFileSync(path.join(root, '.nvmrc'), 'utf8')).toBe('22.23.5\n');
        expect(PINNED).toBe('v22.23.5');
    });

    test('every job on GitHub takes its Node from .nvmrc, none its own', () => {
        const dir = path.join(root, '.github', 'workflows');
        for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.yml'))) {
            const text = fs.readFileSync(path.join(dir, file), 'utf8');
            const setups = text.split('actions/setup-node@').length - 1;
            expect([file, (text.match(/node-version-file: \.nvmrc/g) ?? []).length]).toEqual([file, setups]);
            expect([file, /node-version:/.test(text)]).toEqual([file, false]);
        }
    });

    test('every `npx -y node@…` in the checks and the skills names the version in .nvmrc', () => {
        const files = ['.mac-checks', 'scripts/pinnedNode.js', 'skills/change/add-protocol-statement/SKILL.md', 'skills/change/update-every-part/SKILL.md'];
        const named = files.flatMap((f) => [...fs.readFileSync(path.join(root, f), 'utf8').matchAll(/npx -y node@([\d.]+)/g)].map((m) => [f, m[1]]));
        expect(named.filter(([f]) => f === '.mac-checks')).toHaveLength(1);
        expect(named.filter(([, v]) => v !== PINNED.slice(1))).toEqual([]);
    });

    test('the pinned ICU is the official build\'s: on the pinned Node, as GitHub installs it, the two agree', () => {
        expect(PINNED_ICU).toMatch(/^\d+\.\d+$/);
        // GitHub's jobs run Node's official build of the version in .nvmrc, so there this holds the pin to it.
        if (process.version === PINNED) expect(process.versions.icu).toBe(PINNED_ICU);
    });

    test('a recording on another Node, or the same Node with other language data, is refused, saying which differs', () => {
        expect(recordingRefusal('v22.23.5', PINNED_ICU)).toBeNull();
        const version = recordingRefusal('v26.11.1', PINNED_ICU);
        expect(version).toContain('Node v26.11.1');
        expect(version).toContain('v22.23.5');
        expect(version).toContain('language data');
        expect(version).toContain('npx -y node@22.23.5');
        const icu = recordingRefusal('v22.23.5', '74.1');
        expect(icu).toContain('ICU 74.1');
        expect(icu).toContain(`ICU ${PINNED_ICU}`);
        expect(icu).not.toContain('this is Node v22.23.5,');
        expect(icu).toContain('npx -y node@22.23.5');
    });

    // Each recorder is run from a copy of what it reads and writes, in a temporary folder, so even a recorder
    // that didn't refuse could change nothing here; it is run as another Node, the version it sees changed
    // before it starts, and everything it could write is compared before and after.
    const COPIED = ['.nvmrc', 'scripts/pinnedNode.js', 'scripts/coverCases', 'core/engine/compare', 'core/engine/rules/cases', 'core/screens/lwc/kvellEngine'];
    const snapshot = (dir) => {
        const out = {};
        const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => {
            const f = path.join(d, e.name);
            if (e.isDirectory()) walk(f);
            else out[path.relative(dir, f)] = fs.readFileSync(f, 'utf8');
        });
        for (const c of ['core/engine/compare', 'core/engine/rules/cases']) walk(path.join(dir, c));
        return out;
    };

    test.each([
        ['core/engine/compare/compare.mjs', ['--record', '--accept-changes', '--seeds', '1', '--centers', '1']],
        ['scripts/coverCases/record.mjs', []]
    ])('%s refuses to record on another Node, before it changes anything', (script, args) => {
        const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'kvell-pinned-'));
        try {
            for (const c of COPIED) fs.cpSync(path.join(root, c), path.join(copy, c), { recursive: true });
            const before = snapshot(copy);
            expect(Object.keys(before)).toEqual(expect.arrayContaining(['core/engine/compare/recorded.json']));
            expect(Object.keys(before).filter((f) => f.startsWith('core/engine/rules/cases/') && f.endsWith('.json')).length).toBeGreaterThan(0);
            const run = spawnSync(process.execPath, ['--no-warnings', '--import', 'data:text/javascript,Object.defineProperty(process,"version",{value:"v20.0.0"})', path.join(copy, script), ...args], {
                cwd: copy,
                encoding: 'utf8',
                timeout: 60000
            });
            expect(run.status).toBe(1);
            expect(run.stdout + run.stderr).toContain('Not recorded: this is Node v20.0.0');
            expect(snapshot(copy)).toEqual(before);
        } finally {
            fs.rmSync(copy, { recursive: true, force: true });
        }
    });
});
