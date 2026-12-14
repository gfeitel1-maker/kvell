/**
 * The screen check's --against folder (skills/test/screen-check, section 1): a builder's before-and-after
 * on one computer. It takes and removes pictures only in a folder of its own, never in one holding
 * pictures it didn't take, and never in a folder named by a mistyped option.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const check = (...args) => spawnSync(process.execPath, ['--no-warnings', path.join(root, 'skills/test/screen-check/check.mjs'), ...args], { cwd: root, encoding: 'utf8', timeout: 30000 });

describe('the screen check takes pictures only into a folder of its own', () => {
    let dir;
    beforeEach(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kvell-against-'));
    });
    afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

    test('a folder holding pictures it didn\'t take is refused, and nothing in it is touched', () => {
        fs.writeFileSync(path.join(dir, 'holiday.png'), 'not a screen');
        for (const args of [['--accept', '--against', dir], ['--against', dir]]) {
            const run = check(...args);
            expect(run.status).toBe(1);
            expect(run.stdout).toContain('holds pictures the screen check didn\'t take');
            expect(run.stdout).toContain('a new, empty folder');
        }
        expect(fs.readdirSync(dir)).toEqual(['holiday.png']);
    });

    test('an option where the folder should be is refused, and no folder named after it is made', () => {
        for (const args of [['--against', '--accept'], ['--against']]) {
            const run = check(...args);
            expect(run.status).toBe(1);
            expect(run.stdout).toContain('--against needs a folder');
        }
        expect(fs.existsSync(path.join(root, '--accept'))).toBe(false);
    });

    test('a new, empty folder, or one it took pictures into, is accepted', () => {
        // It goes on to the next step (here, a preview not built, or Chrome), past the folder's check.
        fs.writeFileSync(path.join(dir, 'chrome-version.txt'), 'Chrome/1.2.3.4\n');
        fs.writeFileSync(path.join(dir, '1440-today-top.png'), 'a screen');
        for (const folder of [dir, path.join(dir, 'new')]) {
            expect(check('--against', folder, '--only', 'nothing-is-named-so').stdout).not.toMatch(/--against needs|didn't take/);
        }
    });
});
