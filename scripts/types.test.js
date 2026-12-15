/**
 * The screens in TypeScript (the Rust plan's step 3, D172): types written as comments the TypeScript
 * checker reads, so the screens stay JavaScript and nothing new is built or deployed
 * (skills/change/type-a-screen). These hold the checker to the screens: every screen file it can be
 * asked about, every file marked typed is checked, and a type error fails a pull request.
 */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(root, ...p), 'utf8');
const lwc = path.join('core', 'screens', 'lwc');
const config = JSON.parse(read('tsconfig.json'));

test('the checker finds every screen module by the name the screens import it by (c/…)', () => {
    const modules = fs
        .readdirSync(path.join(root, lwc))
        .filter((n) => fs.existsSync(path.join(root, lwc, n, `${n}.js`)))
        .sort();
    const paths = config.compilerOptions.paths;
    const named = Object.keys(paths).filter((k) => k.startsWith('c/'));
    expect(named.sort()).toEqual(modules.map((n) => `c/${n}`));
    for (const n of modules) expect([n, paths[`c/${n}`]]).toEqual([n, [`./${lwc}/${n}/${n}.js`]]);
    expect(paths['kvell/types']).toEqual(['./core/types/kvell.d.ts']);
});

test('every file marked typed is checked, strictly, and only those', () => {
    const marked = [];
    const walk = (dir) => {
        for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
            const p = path.join(dir, e.name);
            if (e.isDirectory()) {
                if (e.name !== '__tests__') walk(p);
            } else if (e.name.endsWith('.js') && /^\/\/ @ts-check$/m.test(read(p))) marked.push(p);
        }
    };
    walk(path.join('core', 'screens'));
    const checked = config.include.filter((f) => f.endsWith('.js'));
    expect(marked.length).toBeGreaterThan(0);
    expect(checked.sort()).toEqual(marked.sort());
    expect(config.include).toContain('core/types/*.d.ts');
    expect(config.compilerOptions).toMatchObject({ strict: true, noEmit: true, allowJs: true, checkJs: false });
    // The checker is never told to look away.
    const silenced = marked.filter((f) => /@ts-(ignore|expect-error|nocheck)/.test(read(f)));
    expect(silenced).toEqual([]);
});

test('a type error fails a pull request, and the Mac tries the same check', () => {
    expect(JSON.parse(read('package.json')).scripts.types).toBe('tsc -p tsconfig.json');
    const ci = read('.github', 'workflows', 'ci.yml');
    const job = ci.slice(ci.indexOf('\n  checks:\n'), ci.indexOf('\n  rust:\n'));
    expect(job).toMatch(/^ {4}name: Lint, tests and build$/m);
    expect(job).toMatch(/^ {6}- run: npm run -s types$/m);
    expect(read('.mac-checks')).toMatch(/^npm run -s types$/m);
});
