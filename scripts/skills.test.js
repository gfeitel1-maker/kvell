/**
 * Keeps the skills and the menu in order (skills/README.md, "Adding to it"; MENU.md, "Adding to the
 * menu"): every section has its rules, every part has its sheet, every skill is listed where people look
 * for it, every part is built by build:all, and no path to a skill leads nowhere.
 */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(root, ...p), 'utf8');
const list = (...p) => fs.readdirSync(path.join(root, ...p), { withFileTypes: true }).filter((e) => e.name !== '.DS_Store');
const folders = (...p) => list(...p).filter((e) => e.isDirectory()).map((e) => e.name);
const files = (...p) => list(...p).filter((e) => e.isFile()).map((e) => e.name).sort();
const headings = (text) => [...text.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
const menu = read('MENU.md');

const NOT_SECTIONS = ['tools'];
const sections = folders('skills').filter((s) => !NOT_SECTIONS.includes(s));
// The parts, in MENU.md's own table: "| [salesforce/](salesforce/) | …".
const PARTS = [...menu.split('## The four parts')[1].split('\n## ')[0].matchAll(/^\| \[(\w+)\/\]\(\1\/\) \|/gm)].map((m) => m[1]);
const parts = PARTS.filter((p) => p !== 'core');
// Every skill as its folder from the repository: "skills/use/operate-kvell", "salesforce/skills/deploy-to-org".
const sectionSkills = sections.flatMap((s) => folders('skills', s).map((n) => `skills/${s}/${n}`));
const partSkills = parts.flatMap((p) => folders(p, 'skills').map((n) => `${p}/skills/${n}`));
const all = [...sectionSkills, ...partSkills];

function walk(dir) {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
        if (['node_modules', '.git', '.claude', '.sf', '.sfdx', 'coverage', 'dist', 'public', '.wrangler', 'target'].includes(e.name)) return [];
        const full = path.join(dir, e.name);
        return e.isDirectory() ? walk(full) : [full];
    });
}

test('there are sections, parts and skills to check', () => {
    expect(PARTS).toEqual(['core', 'salesforce', 'windows', 'cloudflare']);
    for (const p of PARTS) expect(fs.existsSync(path.join(root, p))).toBe(true);
    expect(sections).toContain('deliver');
    expect(all.length).toBeGreaterThan(10);
});

test('nothing sits loose: only README.md beside the sections, the skills and each part\'s skills', () => {
    expect(files('skills')).toEqual(['README.md']);
    for (const s of sections) expect([s, files('skills', s)]).toEqual([s, ['README.md']]);
    for (const p of parts) expect([p, files(p, 'skills')]).toEqual([p, ['README.md']]);
});

test.each(sections)('%s: has its three headings, and a row in the map', (s) => {
    expect(headings(read('skills', s, 'README.md'))).toEqual(['What goes here', 'Rules', 'Skills']);
    expect(read('skills', s, 'README.md')).toContain('](../README.md#rules-for-every-section)');
    expect(read('skills', 'README.md')).toContain(`| [${s}](${s}/README.md) |`);
});

test.each(all)('%s: opens with its name and when to use it, and is listed twice', (skill) => {
    const name = path.basename(skill);
    const text = read(skill, 'SKILL.md');
    const front = /^---\nname: (.+)\ndescription: (.+)\n---\n/.exec(text);
    expect(front?.[1]).toBe(name);
    expect(front[2].length).toBeLessThanOrEqual(1024);
    expect(front[2]).toMatch(/\bUse (when|whenever|before|after|to|on|for)\b/);
    expect(text.split('\n').length).toBeLessThan(500);
    // Whoever opens one skill cold is sent to the rules first, and finds it where people look.
    if (skill.startsWith('skills/')) {
        const section = skill.split('/')[1];
        expect(text).toContain("](../../README.md#rules-for-every-section) and [this section's](../README.md#rules)");
        expect(read('skills', section, 'README.md')).toContain(`](${name}/SKILL.md)`);
        const row = read('skills', 'README.md').split('\n').find((l) => l.startsWith(`| [${section}](`));
        expect(row).toContain(`\`${name}\``);
    } else {
        const part = skill.split('/')[0];
        expect(text).toContain("](../../../skills/README.md#rules-for-every-section), [every part's](../../../MENU.md#rules-for-every-part) and [this part's sheet](../README.md)");
        expect(read(part, 'skills', 'README.md')).toContain(`| [${name}](${name}/SKILL.md) |`);
        const row = menu.split('\n').find((l) => l.startsWith(`| [${part}/](`));
        expect(row).toContain(`\`${name}\``);
    }
});

test('no two skills share a name, and none is inside another or listed but gone', () => {
    const names = all.map((s) => path.basename(s));
    const found = [...walk(path.join(root, 'skills')), ...parts.flatMap((p) => walk(path.join(root, p, 'skills')))]
        .filter((f) => path.basename(f) === 'SKILL.md').map((f) => path.relative(root, path.dirname(f)));
    expect(found.sort()).toEqual([...all].sort());
    const mapped = read('skills', 'README.md').split('\n').filter((l) => /^\| \[/.test(l)).flatMap((l) => [...l.matchAll(/`([\w-]+)`/g)].map((m) => m[1]));
    expect(mapped.sort()).toEqual(sectionSkills.map((s) => path.basename(s)).sort());
    const inMenu = menu.split('## The four parts')[1].split('\n## ')[0].split('\n').filter((l) => /^\| \[/.test(l))
        .flatMap((l) => [...l.matchAll(/`([\w-]+)`/g)].map((m) => m[1]));
    expect(inMenu.sort()).toEqual([...names].sort());
    expect([...new Set(names)]).toEqual(names);
});

test.each(parts)("%s: its sheet says its level and answers the template's questions", (p) => {
    const text = read(p, 'skills', 'README.md');
    const level = /^\*\*Level:\*\* (Full|Part)\.$/m.exec(text)?.[1];
    expect(level).toBeDefined();
    const template = read('docs', 'part-template.md');
    expect(headings(text)).toEqual(headings(template));
    const bodies = (t) => t.split(/^## .+$/m).slice(1).map((b) => b.trim());
    const asked = bodies(template);
    bodies(text).forEach((body, i) => expect(['', asked[i]]).not.toContain(body));
    expect(text).toContain('](../../MENU.md#rules-for-every-part)');
    const row = menu.split('\n').find((l) => l.startsWith('| ') && l.includes(`| ${p} | ${level} |`));
    expect(row).toBeDefined();
});

test('every part but Salesforce is built by build:all, and the checks run it', () => {
    const scripts = JSON.parse(read('package.json')).scripts;
    const built = scripts['build:all'].split('&&').map((c) => c.trim().replace(/^npm run (-s )?/, ''));
    expect(built).toEqual(['preview:build', ...parts.filter((p) => p !== 'salesforce').map((p) => `${p}:build`)]);
    for (const b of built) expect(scripts[b]).toBeDefined();
    expect(read('.github', 'workflows', 'ci.yml')).toMatch(/^\s*- run: npm run -s build:all$/m);
    // Salesforce is checked by its files' tests here, and in its org by deploy-to-org's dry run.
    expect(JSON.parse(read('sfdx-project.json')).packageDirectories.map((d) => d.path)).toEqual(['salesforce/force-app', 'core/screens', 'core/door/cases', 'run-salesforce-deploys-through-salesforce-skills-deploy-to-org-deploy-copy-mjs']);
});

// The checks that decide a merge run on GitHub (D168). This reads the pull request's own copy of the
// workflow, so it catches a line dropped by accident, not one taken out on purpose.
test('the checks on GitHub run lint, the full Jest suite and the screen check', () => {
    const ci = read('.github', 'workflows', 'ci.yml');
    expect(ci).toMatch(/^\s*- run: npm run lint$/m);
    expect(ci).toMatch(/^\s*- run: npx sfdx-lwc-jest --coverage -- --maxWorkers=2$/m);
    expect(ci).toMatch(/^\s*run: npm run -s screens -- --part \$\{\{ matrix\.part \}\}\/2$/m);
});

// The screen check runs on GitHub's Linux machine, which is always given (its Mac often wasn't), with
// Chrome held at the approved pictures' version. Branch protection requires it by its name.
test('the screen check runs on GitHub\'s Linux machine, with the pinned Chrome, under its required name', () => {
    const ci = read('.github', 'workflows', 'ci.yml');
    const job = ci.slice(ci.indexOf('\n  screens:\n'));
    // The halves run side by side; the job of the required name passes only when both did, and is never skipped.
    const [halves, whole] = job.split('\n  screen-check:\n');
    expect(halves).not.toMatch(/^ {4}name: Screen check$/m);
    expect(whole).toMatch(/^ {4}name: Screen check$/m);
    expect(whole).toMatch(/^ {4}needs: \[screens, words, proof\]$/m);
    expect(whole).toMatch(/^ {4}if: always\(\)$/m);
    expect(whole).toContain('HALVES: ${{ needs.screens.result }}');
    expect(whole).toMatch(/^ {10}test "\$HALVES" = success$/m);
    // The words check on a strange sheet (KIND-15) is merged behind the same name.
    expect(ci).toMatch(/^ {6}- run: npm run -s words$/m);
    expect(whole).toContain('WORDS: ${{ needs.words.result }}');
    expect(whole).toMatch(/^ {10}test "\$WORDS" = success$/m);
    // Pinned, not ubuntu-latest: when GitHub moves "latest", every open pull request's required check would fail at once.
    expect(job).toMatch(/^ {4}runs-on: ubuntu-26\.04$/m);
    expect(job).toContain('run: bash scripts/ci-chrome.sh');
    const chrome = read('scripts', 'ci-chrome.sh');
    expect(chrome).toContain('approved/chrome-version.txt');
    expect(chrome).toMatch(/browsers install "chrome@\$version"/);
    expect(chrome).toContain('KVELL_CHROME=');
    // The layout tests that lay screens out in Chrome run here, with that Chrome (SHOW-174, SHOW-175, TEACH-4);
    // the other jobs leave them to it (jest.config.js), and none starts Chrome without its sandbox.
    expect(job).toMatch(/^\s*run: npx sfdx-lwc-jest -- --maxWorkers=2 scripts\/wordsFit\.test\.js scripts\/panelFit\.test\.js$/m);
    // Every script under scripts/ and skills/ (subfolders too) and ci.yml; this file only names the flag.
    const unsandboxed = ['scripts', 'skills']
        .flatMap((dir) => fs.readdirSync(path.join(root, dir), { recursive: true }).map((f) => path.join(dir, f)))
        .filter((f) => /\.(m?js|ts)$/.test(f) && f !== path.join('scripts', 'skills.test.js'))
        .concat(path.join('.github', 'workflows', 'ci.yml'))
        .filter((f) => read(f).includes('--no-sandbox'));
    expect(unsandboxed).toEqual([]);
    expect(ci).not.toMatch(/macos|defaults write/);
});

test('every link inside the skills, the sheets and the menu leads somewhere', () => {
    const lost = [];
    const docs = [...walk(path.join(root, 'skills')), ...parts.flatMap((p) => walk(path.join(root, p, 'skills'))), path.join(root, 'MENU.md')];
    for (const f of docs.filter((x) => x.endsWith('.md'))) {
        for (const [, to] of fs.readFileSync(f, 'utf8').matchAll(/\]\(([^)#\s]+)(?:#[^)]*)?\)/g)) {
            if (!/^https?:/.test(to) && !fs.existsSync(path.join(path.dirname(f), to))) lost.push(`${path.relative(root, f)}: ${to}`);
        }
    }
    expect(lost).toEqual([]);
});

const REMOVED_IN_T32 = ['jsdoc-to-ts.mjs', 'prove-conversion.mjs', 'prove-conversion.test.mjs'].map((n) => `skills/change/write-a-screen-in-typescript/${n}`);

test('every path to a skill, anywhere in Kvell, leads somewhere', () => {
    const lost = [];
    const PATH = /(?<![\w./-])(?:kvell\/)?(?:(?:salesforce|windows|cloudflare)\/)?skills\/[\w./-]+/g;
    for (const f of walk(root).filter((x) => /\.(md|js|mjs|ts|cls|apex|html|css|page|xml|json|sh)$/.test(x) && x !== __filename)) {
        for (const [at] of fs.readFileSync(f, 'utf8').matchAll(PATH)) {
            const to = at.replace(/^kvell\//, '').replace(/[./]+$/, '');
            // Anthropic's own skills repository, named as a source in visual-design.
            if (to === 'skills/frontend-design') continue;
            // The tool that converted the screens and its proof, taken away in T32 (D294): the history in tickets.md still names them.
            if (f.endsWith(path.join('docs', 'engineering', 'tickets.md')) && REMOVED_IN_T32.includes(to)) continue;
            if (!fs.existsSync(path.join(root, to))) lost.push(`${path.relative(root, f)}: ${at}`);
        }
    }
    expect(lost).toEqual([]);
});

test.each([...all, '.cursor/skills/verify-kvell'])('%s gives an assistant a complete task from trigger through handoff', (skill) => {
    const text = read(skill, 'SKILL.md');
    const sections = ['When to use', 'Inputs', 'Allowed changes', 'Execute', 'Verify', 'Recover', 'Hand back'];
    const body = text.replace(/^```[^\n]*\n[\s\S]*?^```\s*$/gm, '');
    expect(headings(body)).toEqual(sections);
    const steps = body.split(/^## .+$/m).slice(1).map((part) => part.trim());
    for (const step of steps) {
        expect(step).toMatch(/[a-z]{3}/i);
        expect(step).not.toMatch(/^(?:todo|tbd|n\/a)\b/i);
    }
    expect(new Set(steps).size).toBe(sections.length);
});

test('the owner task map routes each job to the correct procedure and existing heading', () => {
    const routes = [
        ['Set up a new installation', '../OWNER.md#set-up'],
        ['Pick departments or connect storage', '../OWNER.md#choose-independent-departments'],
        ['Change who can see or assign', '../OWNER.md#organization-and-permissions', 'deliver/set-up-security/SKILL.md'],
        ['Run today’s schedule', 'use/README.md'],
        ['Customize, upgrade or maintain', '../OWNER.md#maintain'],
        ['Restore, move or reopen', '../OWNER.md#recover']
    ];
    const map = read('skills', 'README.md').split('\n');
    for (const [task, ...links] of routes) {
        const rows = map.filter(line => line.startsWith('| ' + task + ' |'));
        expect(rows).toHaveLength(1);
        expect(Array.from(rows[0].matchAll(/\]\(([^)]+)\)/g), match => match[1])).toEqual(links);
        for (const link of links) {
            const [file, anchor] = link.split('#');
            const procedure = read('skills', file);
            if (anchor) expect(headings(procedure).map(h => h.toLowerCase().replaceAll(' ', '-'))).toContain(anchor);
        }
    }
});
