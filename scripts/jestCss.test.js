/** SHOW-783: Jest reads the screens' styles without their container queries, which jsdom can't parse. */
const fs = require('fs');
const path = require('path');
const transformer = require('./jestCss');

test('SHOW-783 a style file loses its @container blocks and nothing else, in the tests only', () => {
    const css = '.a { gap: 1px; }\n@container (max-width: 8rem) {\n    .b { x: y; }\n    .c { z: w; }\n}\n.d { gap: 2px; }\n@container (max-width: 1rem) { .e { q: r; } }\n';
    const seen = [];
    const fake = { process: (source) => seen.push(source), getCacheKey: () => 'k' };
    const real = require('@lwc/jest-transformer');
    const keep = real.process;
    real.process = fake.process;
    try {
        transformer.process(css, '/x/a.css');
        transformer.process(css, '/x/a.js');
    } finally {
        real.process = keep;
    }
    expect(seen[0]).toBe('.a { gap: 1px; }\n\n.d { gap: 2px; }\n');
    expect(seen[1]).toBe(css);
    expect(transformer.getCacheKey('a', '/x/a.css')).toMatch(/-containers$/);
    // The real style file keeps its container query for the browser.
    expect(fs.readFileSync(path.join(__dirname, '..', 'core/screens/lwc/kvellHome/kvellHome.css'), 'utf8')).toMatch(/@container \(max-width: 8rem\)/);
});
