/** Keep both entry points connected to the review process and the tests in the required CI job. */
const { read, handStyling } = require('./look/look');

test('Both editors discover the same engineering requirements', () => {
    expect(read('CLAUDE.md')).toMatch(/^@AGENTS\.md$/m);
    const rules = read('AGENTS.md');
    for (const requirement of ['Noodle', 'project-learning', 'Brainmaxxing', 'improve-codebase-architecture',
        'codebase-design', 'Rust', 'WebAssembly', 'TypeScript', 'Kvell independent review']) {
        expect(rules).toContain(requirement);
    }
});

test('The required CI job runs the type checker and the full suite including the frontend contract', () => {
    const job = read('.github/workflows/ci.yml').split(/^ {2}checks:$/m)[1].split(/^ {2}\w+:/m)[0];
    expect(job).toMatch(/^ {4}name: Lint, tests and build$/m);
    expect(job).toMatch(/^ {6}- run: npm run -s types$/m);
    expect(job).toMatch(/^ {6}- run: npx sfdx-lwc-jest --coverage -- --maxWorkers=2$/m);
    expect(read('jest.config.js')).toContain('<rootDir>/scripts/**/*.test.js');
    for (const suite of ['placementStandard', 'frontendContract', 'lockedLook', 'pageStyles', 'styles', 'typescript', 'types']) {
        expect(read('scripts/' + suite + '.test.js')).toMatch(/\btest\(/);
    }
});

test.each(['padding: 19px', 'gap: 13px', 'font-family: Georgia', 'font-size: 17px',
    'color: #444', 'line-height: 1.77', 'margin: 3px', 'font-weight: 450',
    'padding-inline: var(--kv-space-2)'])('Rejects screen-local styling even on narrow screens: %s', (declaration) => {
    const css = '@media (max-width: 500px) { .row { ' + declaration + ' } }';
    expect(handStyling('screen.css', css)).toHaveLength(1);
});

test('Responsive layout can use the shared styles without redeclaring their look', () => {
    expect(handStyling('screen.css', "@import 'c/kvellStyles'; @media (max-width: 500px) { .row { display: grid } }")).toEqual([]);
});

test('push and hosted verification retain their behavior gates', () => {
    expect(JSON.parse(read('package.json')).scripts.prelint).toContain('node scripts/engineering/department-check.mjs');
    expect(read('scripts/accessDoor.test.js')).toContain("test('ACCESS-57 ACCESS-71 ");
    expect(read('cloudflare/combined/verify.mjs')).toContain('Facilities midnight focus');
    const ci=read('.github/workflows/ci.yml');
    expect(ci.match(/node \.cursor\/skills\/verify-kvell\/drive\.mjs all/g)).toHaveLength(1);
    expect(ci).toMatch(/if: matrix\.part == 1\s+run: node \.cursor\/skills\/verify-kvell\/drive\.mjs all/);
});
