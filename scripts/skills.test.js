/**
 * Keeps the skills in their sections (skills/README.md, "Adding to it"): every section has its rules,
 * every skill is listed where people look for it, every vendor's shelf answers the same questions,
 * and no path to a skill leads nowhere.
 */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const skills = path.join(root, 'skills');
const read = (...p) => fs.readFileSync(path.join(skills, ...p), 'utf8');
const list = (...p) => fs.readdirSync(path.join(skills, ...p), { withFileTypes: true }).filter((e) => e.name !== '.DS_Store');
const folders = (...p) => list(...p).filter((e) => e.isDirectory()).map((e) => e.name);
const files = (...p) => list(...p).filter((e) => e.isFile()).map((e) => e.name).sort();
const headings = (text) => [...text.matchAll(/^## (.+)$/gm)].map((m) => m[1]);

const NOT_SECTIONS = ['tools'];
const sections = folders().filter((s) => !NOT_SECTIONS.includes(s));
const vendors = folders('vendors');
// Every skill as its path from skills/: "use/operate-kvell", "vendors/salesforce/deploy-to-org".
const all = [
    ...sections.filter((s) => s !== 'vendors').flatMap((s) => folders(s).map((n) => `${s}/${n}`)),
    ...vendors.flatMap((v) => folders('vendors', v).map((n) => `vendors/${v}/${n}`))
];

function walk(dir) {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
        if (['node_modules', '.git', '.claude', '.sf', '.sfdx', 'coverage', 'dist'].includes(e.name)) return [];
        const full = path.join(dir, e.name);
        return e.isDirectory() ? walk(full) : [full];
    });
}

test('there are sections and skills to check', () => {
    expect(sections).toContain('vendors');
    expect(all.length).toBeGreaterThan(5);
});

test('nothing sits loose: only README.md beside the sections and the skills', () => {
    expect(files()).toEqual(['README.md']);
    for (const s of sections) expect([s, files(s)]).toEqual([s, s === 'vendors' ? ['README.md', 'VENDOR-TEMPLATE.md'] : ['README.md']]);
    for (const v of vendors) expect([v, files('vendors', v)]).toEqual([v, ['VENDOR.md']]);
});

test.each(sections)('%s: has its three headings, and a row in the map', (s) => {
    expect(headings(read(s, 'README.md'))).toEqual(['What goes here', 'Rules', 'Skills']);
    expect(read(s, 'README.md')).toContain('](../README.md#rules-for-every-section)');
    expect(read('README.md')).toContain(`| [${s}](${s}/README.md) |`);
});

test.each(all)('%s: opens with its name and when to use it, and is listed twice', (skill) => {
    const [section, ...rest] = skill.split('/');
    const name = rest[rest.length - 1];
    const text = read(skill, 'SKILL.md');
    const front = /^---\nname: (.+)\ndescription: (.+)\n---\n/.exec(text);
    expect(front?.[1]).toBe(name);
    expect(front[2].length).toBeLessThanOrEqual(1024);
    expect(front[2]).toMatch(/\bUse (when|whenever|before|to|on|for)\b/);
    // Whoever opens one skill cold is sent to the rules first.
    const up = '../'.repeat(rest.length);
    expect(text).toContain(`](${up}../README.md#rules-for-every-section) and [this section's](${up}README.md#rules)`);
    expect(text.split('\n').length).toBeLessThan(500);
    expect(read(section, 'README.md')).toContain(`](${rest.join('/')}/SKILL.md)`);
    const row = read('README.md').split('\n').find((l) => l.startsWith(`| [${section}](`));
    expect(row).toContain(`\`${name}\``);
});

test('no two skills share a name, and none is inside another or listed but gone', () => {
    const names = all.map((s) => path.basename(s));
    expect(walk(skills).filter((f) => path.basename(f) === 'SKILL.md').map((f) => path.relative(skills, path.dirname(f))).sort()).toEqual([...all].sort());
    const mapped = read('README.md').split('\n').filter((l) => /^\| \[/.test(l)).flatMap((l) => [...l.matchAll(/`([\w-]+)`/g)].map((m) => m[1]));
    expect(mapped.sort()).toEqual([...names].sort());
    expect([...new Set(names)]).toEqual(names);
});

test.each(vendors)("%s: its shelf says its level and answers the template's questions", (v) => {
    const text = read('vendors', v, 'VENDOR.md');
    const level = /^\*\*Level:\*\* (Full|Part)\.$/m.exec(text)?.[1];
    expect(level).toBeDefined();
    expect(headings(text)).toEqual(headings(read('vendors', 'VENDOR-TEMPLATE.md')));
    const bodies = (t) => t.split(/^## .+$/m).slice(1).map((b) => b.trim());
    const asked = bodies(read('vendors', 'VENDOR-TEMPLATE.md'));
    bodies(text).forEach((body, i) => expect(['', asked[i]]).not.toContain(body));
    expect(read('vendors', 'README.md')).toContain(`| [${v}](${v}/VENDOR.md) | ${level} |`);
});

test('every link inside the skills leads somewhere', () => {
    const lost = [];
    for (const f of walk(skills).filter((x) => x.endsWith('.md') && !x.endsWith('VENDOR-TEMPLATE.md'))) {
        for (const [, to] of fs.readFileSync(f, 'utf8').matchAll(/\]\(([^)#\s]+)(?:#[^)]*)?\)/g)) {
            if (!/^https?:/.test(to) && !fs.existsSync(path.join(path.dirname(f), to))) lost.push(`${path.relative(root, f)}: ${to}`);
        }
    }
    expect(lost).toEqual([]);
});

test('every path to a skill, anywhere in Kvell, leads somewhere', () => {
    const lost = [];
    for (const f of walk(root).filter((x) => /\.(md|js|mjs|cls|apex|html|css|page|xml|json)$/.test(x) && x !== __filename)) {
        for (const [at] of fs.readFileSync(f, 'utf8').matchAll(/(?<![\w./-])(?:kvell\/)?skills\/[\w./-]+/g)) {
            const to = at.replace(/^kvell\//, '').replace(/[./]+$/, '');
            // Anthropic's own skills repository, named as a source in visual-design.
            if (to === 'skills/frontend-design') continue;
            if (!fs.existsSync(path.join(root, to))) lost.push(`${path.relative(root, f)}: ${at}`);
        }
    }
    expect(lost).toEqual([]);
});
