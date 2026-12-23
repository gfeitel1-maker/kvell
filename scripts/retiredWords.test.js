/**
 * D300: Kvell's old word for an access manager is never used again, in any file kept here, its name or the built engine.
 * It is put together from two pieces, so this file doesn't hold it either.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
const RETIRED = ['over', 'see'].join('');
const holds = (text) => text.toLowerCase().includes(RETIRED);

test('no file, nor its name, holds the old word for an access manager (D300)', () => {
    const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
    expect(files.length).toBeGreaterThan(500);
    const found = files.filter((file) => {
        const full = path.join(root, file);
        // A file deleted but not yet committed is still listed; a folder is a link to elsewhere.
        return fs.existsSync(full) && fs.statSync(full).isFile() && (holds(file) || holds(fs.readFileSync(full, 'latin1')));
    });
    expect(found).toEqual([]);
});

test('the check finds it in any case, inside a longer word and in a name', () => {
    for (const text of [`KVELL_${RETIRED.toUpperCase()}RS`, `is${RETIRED[0].toUpperCase()}${RETIRED.slice(1)}r`, `who ${RETIRED}s`]) expect(holds(text)).toBe(true);
    expect(holds('kvellCoverSession, access manager')).toBe(false);
});
