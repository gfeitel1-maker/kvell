/**
 * One Node for every check and every recording: the version in .nvmrc. Names are put in order by Node's
 * own language data (ICU), so another Node may order some names otherwise, and a recording made on it
 * would change answers with nothing changed in Kvell.
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { PINNED, recordingRefusal } = require('./pinnedNode');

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

    test('a recording on another Node is refused, saying why; on the pinned one it is not', () => {
        expect(recordingRefusal('v22.23.5')).toBeNull();
        const said = recordingRefusal('v26.11.1');
        expect(said).toContain('v26.11.1');
        expect(said).toContain('v22.23.5');
        expect(said).toContain('language data');
        expect(said).toContain('.nvmrc');
    });

    // The recorders run as they would on another Node: the version they see is changed before they start.
    const onOtherNode = (script, ...args) =>
        spawnSync(process.execPath, ['--no-warnings', '--import', 'data:text/javascript,Object.defineProperty(process,"version",{value:"v20.0.0"})', path.join(root, script), ...args], {
            cwd: root,
            encoding: 'utf8',
            timeout: 60000
        });

    test.each([
        ['core/engine/compare/compare.mjs', ['--record', '--accept-changes', '--seeds', '1', '--centers', '1']],
        ['scripts/coverCases/record.mjs', []]
    ])('%s refuses to record on another Node, before it changes anything', (script, args) => {
        const recorded = path.join(root, 'core/engine/compare/recorded.json');
        const before = fs.readFileSync(recorded, 'utf8');
        const run = onOtherNode(script, ...args);
        expect(run.status).toBe(1);
        expect(run.stdout + run.stderr).toContain('Not recorded: this is Node v20.0.0');
        expect(fs.readFileSync(recorded, 'utf8')).toBe(before);
    });
});
