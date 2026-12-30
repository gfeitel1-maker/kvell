/**
 * One look everywhere (D18, D20, D45-D47): only the shared style file may name colours, and it may
 * only use warm grey, white, blue and greys for text and lines.
 */
const fs = require('fs');
const path = require('path');
const { readSource } = require('./lib/sourceFiles');

const lwc = path.join(__dirname, '..', 'core/screens/lwc');
const SHARED = path.join(lwc, 'kvellStyles', 'kvellStyles.css');
const ALLOWED = new Set(['#f6f5f2', '#ffffff', '#2f5d8a', '#2b2a27', '#6b6862', '#dcd9d2', '#ecebe6']);
const ALLOWED_RGBA = [/^rgba\(47, 93, 138, [0-9.]+\)$/, /^rgba\(43, 42, 39, [0-9.]+\)$/];
const COLOUR = /#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|hsla?\([^)]*\)/g;
// CSS colour names a stray rule might use ("transparent" and "currentColor" are allowed).
const NAMED = ['red', 'green', 'orange', 'yellow', 'purple', 'pink', 'black', 'gray', 'grey', 'blue', 'white', 'crimson', 'navy',
    'teal', 'maroon', 'olive', 'lime', 'aqua', 'cyan', 'magenta', 'fuchsia', 'silver', 'gold', 'brown', 'tomato', 'coral',
    'salmon', 'indigo', 'violet', 'beige', 'ivory', 'khaki', 'lavender', 'tan', 'wheat', 'darkblue', 'darkred', 'lightblue',
    'lightgray', 'lightgrey', 'darkgray', 'darkgrey', 'whitesmoke', 'gainsboro', 'steelblue', 'royalblue', 'skyblue', 'slategray'];
// A colour name used as a value: after a colon, before the end of the declaration.
const NAMED_VALUE = new RegExp(`(color|background|fill|stroke|border|outline|shadow)[a-z-]*\\s*:[^;{}"'\`]*(?<![\\w-])(${NAMED.join('|')})(?![\\w-])`, 'i');

// A thick border on one side only (D73): faint 1px lines and transparent borders (a corner triangle) are allowed.
const SIDE_BORDER = /border-(?:left|right|inline-start|inline-end)\s*:\s*(?:[2-9]|\d{2,})px\s+\w+\s+(?!transparent)[^;}]*/g;

/** The sides an inset box-shadow value draws on: a spread draws all four, an offset one side each. */
function insetSides(value) {
    const sides = new Set();
    for (const shadow of value.split(/,(?![^(]*\))/).map((v) => v.trim()).filter((v) => /^inset\b/.test(v))) {
        const [x = 0, y = 0, , spread = 0] = (shadow.match(/-?\d+(?:\.\d+)?(?:px)?(?=\s|$)/g) ?? []).map(parseFloat);
        if (spread > 0) ['left', 'right', 'top', 'bottom'].forEach((side) => sides.add(side));
        if (x > 0) sides.add('left');
        if (x < 0) sides.add('right');
        if (y > 0) sides.add('top');
        if (y < 0) sides.add('bottom');
    }
    return sides;
}

const cssFiles = fs
    .readdirSync(lwc)
    .flatMap((dir) => fs.readdirSync(path.join(lwc, dir)).filter((f) => f.endsWith('.css')).map((f) => path.join(lwc, dir, f)));

describe('SHOW-1 one visual system', () => {
    test('SHOW-133 the side panel, the screens list and every sticky column stay below the header Salesforce keeps over the page', () => {
        const css = fs.readFileSync(SHARED, 'utf8');
        expect(css).toMatch(/\.kv-panel \{[^}]*top: calc\(var\(--kv-host-top, 0px\) \+ var\(--kv-space-4\)\);/);
        expect(css).toMatch(/\.kv-panel\.kv-panel-open \{[^}]*top: var\(--kv-host-top, 0px\);/);
        const host = fs.readFileSync(path.join(lwc, 'kvellSalesforceApp', 'kvellSalesforceApp.css'), 'utf8');
        expect(host).toMatch(/:host \{\s*--kv-host-top: \d+px;/);
        // Every other sticky column keeps clear of it too: nothing sticks at a plain offset from the top.
        for (const file of cssFiles) {
            const css = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
            for (const rule of css.match(/\{[^{}]*position: sticky;[^{}]*\}/g) ?? []) {
                const top = rule.match(/[\s;{]top: ([^;]+);/);
                if (top && !/^0$/.test(top[1]) || top && file.endsWith('kvellApp.css')) expect([path.basename(file), top[1]]).toEqual([path.basename(file), expect.stringContaining('--kv-host-top')]);
            }
        }
    });

    test('SHOW-143 outside Salesforce (Cloudflare, one computer) nothing is kept clear at the top, so the columns line up with the first cards', () => {
        for (const part of ['cloudflare', 'windows']) {
            const file = path.join(__dirname, '..', part, 'app.ts'); // a part's own page code is TypeScript (T27, T28)
            const app = fs.readFileSync(file, 'utf8');
            expect([part, app]).toEqual([part, expect.stringMatching(/frame\.style\.setProperty\('--kv-host-top', '0px'\);/)]);
        }
    });

    test('only the shared style file names colours', () => {
        for (const file of cssFiles.filter((f) => f !== SHARED)) {
            expect([path.basename(file), fs.readFileSync(file, 'utf8').match(COLOUR)]).toEqual([path.basename(file), null]);
        }
    });

    test('the shared style file uses only Kvell\'s grey, white, blue and greys', () => {
        const css = fs.readFileSync(SHARED, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
        for (const colour of css.match(COLOUR)) {
            const ok = ALLOWED.has(colour.toLowerCase()) || ALLOWED_RGBA.some((r) => r.test(colour));
            expect([colour, ok]).toEqual([colour, true]);
        }
    });

    test('no component sets a colour in its code or markup either', () => {
        const files = fs
            .readdirSync(lwc)
            .flatMap((dir) => fs.readdirSync(path.join(lwc, dir)).filter((f) => /\.(js|ts|html)$/.test(f)).map((f) => path.join(lwc, dir, f)));
        const named = NAMED_VALUE;
        for (const file of files) {
            const source = fs.readFileSync(file, 'utf8');
            expect([path.basename(file), source.match(COLOUR), named.test(source)]).toEqual([path.basename(file), null, false]);
        }
    });

    test('component styles never use a named colour', () => {
        const named = NAMED_VALUE;
        for (const file of cssFiles) {
            const css = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
            expect([path.basename(file), named.test(css)]).toEqual([path.basename(file), false]);
        }
    });

    test('the colour-name check catches colours anywhere in a value', () => {
        expect(NAMED_VALUE.test('border: 1px solid red;')).toBe(true);
        expect(NAMED_VALUE.test('box-shadow: 0 0 2px crimson;')).toBe(true);
        expect(NAMED_VALUE.test('outline: 2px solid orange;')).toBe(true);
        expect(NAMED_VALUE.test('background: var(--kv-white);')).toBe(false);
        expect(NAMED_VALUE.test('border: 2px solid transparent;')).toBe(false);
    });

    test('D73 no style marks a chosen item with a single edge: a highlight is a shade and a full outline', () => {
        for (const file of cssFiles) {
            const css = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
            const bars = [...css.matchAll(SIDE_BORDER)].map((m) => m[0]);
            const shadows = [...css.matchAll(/box-shadow\s*:([^;}]*)/g)].map((m) => m[1].trim()).filter((v) => insetSides(v).size === 1);
            expect([path.basename(file), bars, shadows]).toEqual([path.basename(file), [], []]);
        }
    });

    test('the single-edge check catches an edge bar however it is written, and allows outlines and faint lines', () => {
        expect('border-left: 3px solid var(--kv-blue);'.match(SIDE_BORDER)).not.toBeNull();
        expect('border-inline-start:4px solid var(--kv-blue)'.match(SIDE_BORDER)).not.toBeNull();
        expect('border-right: 12px solid var(--kv-blue);'.match(SIDE_BORDER)).not.toBeNull();
        expect('border-left: 1px solid var(--kv-line-faint);'.match(SIDE_BORDER)).toBeNull();
        expect('border-left: 10px solid transparent;'.match(SIDE_BORDER)).toBeNull();
        expect([...insetSides('inset 3px 0 var(--kv-blue)')]).toEqual(['left']);
        expect([...insetSides('inset -2px 0 0 var(--kv-blue)')]).toEqual(['right']);
        expect(insetSides('inset 0 0 0 2px var(--kv-blue)').size).toBe(4);
        expect(insetSides('inset 0 2px var(--kv-blue), inset 0 -2px var(--kv-blue)').size).toBe(2);
        expect(insetSides('0 1px 2px rgba(43, 42, 39, 0.2)').size).toBe(0);
    });

    test('shared rules live only in the shared file, so no screen loses one by missing its copy (D68)', () => {
        const shared = fs.readFileSync(SHARED, 'utf8');
        for (const rule of ['.sr', '.kv-row', '.kv-row-what', '.kv-tag', '.kv-on-mark', '.kv-grid', '.kv-panel', '.kv-tabs', '.kv-tab']) {
            expect([rule, new RegExp(`\\n\\${rule} \\{`).test(shared)]).toEqual([rule, true]);
        }
        const copies = /(^|\n)\s*(\.sr|\.kv-row|\.kv-tag|\.kv-on-mark|\.kv-grid|\.kv-panel|\.kv-tabs?|\.kv-button\[disabled\])[\s,{:]/;
        for (const file of cssFiles.filter((f) => f !== SHARED)) {
            const css = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
            expect([path.basename(file), copies.test(css)]).toEqual([path.basename(file), false]);
        }
    });

    test('every template that hides words for screen readers has the shared rule that hides them', () => {
        for (const dir of fs.readdirSync(lwc)) {
            const html = fs.readdirSync(path.join(lwc, dir)).filter((f) => f.endsWith('.html'));
            for (const file of html) {
                if (!/class="([^"]* )?sr( [^"]*)?"/.test(fs.readFileSync(path.join(lwc, dir, file), 'utf8'))) continue;
                const css = path.join(lwc, dir, file.replace(/\.html$/, '.css'));
                expect([file, fs.existsSync(css) && fs.readFileSync(css, 'utf8').includes("@import 'c/kvellStyles';")]).toEqual([file, true]);
            }
        }
    });

    test('the frame\'s screens use only classes their own styles or the shared file define (or the shared marks)', () => {
        const shared = fs.readFileSync(SHARED, 'utf8');
        // Classes kept only as hooks for tests and code, with nothing to style (the day's board, `view`, since its
        // outer space is the frame's, D239).
        const hooks = new Set(['scroller', 'body', 'hour', 'column', 'seg', 'line', 'lines', 'head', 'gutter', 'room-head', 'room-name', 'seg-label', 'nav', 'day', 'nav-label', 'print-plan', 'view',
            // Words whose look is a shared class and that keep their name only for tests to find (D277, D309).
            'person-sub', 'card-fact', 'card-name']);
        for (const dir of ['kvellApp', 'kvellNav', 'kvellHome', 'kvellCalendar', 'kvellDailyView', 'kvellRoomPopup']) {
            const html = fs.readFileSync(path.join(lwc, dir, `${dir}.html`), 'utf8');
            const own = fs.readFileSync(path.join(lwc, dir, `${dir}.css`), 'utf8');
            const used = [...html.matchAll(/class="([^"{]+)"/g)].flatMap((m) => m[1].trim().split(/\s+/));
            for (const name of new Set(used)) {
                const defined = hooks.has(name) || name.startsWith('kv-mark-') || [own, shared].some((css) => new RegExp(`\\.${name}(?![\\w-])`).test(css));
                expect([dir, name, defined]).toEqual([dir, name, true]);
            }
        }
    });

    test('U4 checkboxes and radios are Kvell\'s blue, set once in the shared file, never the browser\'s own (D15, D20)', () => {
        const shared = fs.readFileSync(SHARED, 'utf8');
        expect(/input\[type='checkbox'\],\s*input\[type='radio'\]\s*\{\s*accent-color: var\(--kv-blue\);/.test(shared)).toBe(true);
        for (const file of cssFiles.filter((f) => f !== SHARED)) {
            expect([path.basename(file), /accent-color/.test(fs.readFileSync(file, 'utf8'))]).toEqual([path.basename(file), false]);
        }
    });

    test('U5 every tab list is the shared segmented control (kv-tabs, kv-tab), never a look of its own', () => {
        for (const dir of fs.readdirSync(lwc)) {
            for (const file of fs.readdirSync(path.join(lwc, dir)).filter((f) => f.endsWith('.html'))) {
                const html = fs.readFileSync(path.join(lwc, dir, file), 'utf8');
                for (const tag of html.match(/<[^>]*role="tablist"[^>]*>/g) ?? []) expect([file, /class="[^"]*\bkv-tabs\b/.test(tag)]).toEqual([file, true]);
            }
        }
    });

    test('U6 U17 icons are drawn, never a text symbol each system draws its own way (the skill\'s anti-patterns)', () => {
        const glyph = /[\u26A0\u2713\u2714\u2716\u2717]|\\26A0|\\2713|\\2714/;
        for (const dir of fs.readdirSync(lwc)) {
            for (const file of fs.readdirSync(path.join(lwc, dir)).filter((f) => /\.(html|css)$/.test(f))) {
                expect([file, glyph.test(fs.readFileSync(path.join(lwc, dir, file), 'utf8'))]).toEqual([file, false]);
            }
        }
        const shared = fs.readFileSync(SHARED, 'utf8');
        expect([/--kv-icon-warning: url\("data:image\/svg\+xml,/.test(shared), /--kv-icon-tick: url\("data:image\/svg\+xml,/.test(shared)]).toEqual([true, true]);
    });

    test('every screen imports the shared style file', () => {
        for (const file of cssFiles.filter((f) => f !== SHARED)) {
            expect([path.basename(file), fs.readFileSync(file, 'utf8').includes("@import 'c/kvellStyles';")]).toEqual([path.basename(file), true]);
        }
    });
});

/*
 * SHOW-80: one pattern for one job (D68, D96). Each check below would have caught a drift found in
 * the styling review: a copied tabs or panel head, a card that lifts though nobody can press it, a
 * token the code never defined, a raw 9px, a stray breakpoint, a class with no rule.
 *
 * PENDING lists files whose drift belongs to another change (the frame, the grid, the home and the
 * calendar are being fixed apart). Take a file off its list when it is fixed; never add a new one.
 */
const PENDING = {
    rawValues: [],
    breakpoints: [],
    listResets: [],
    copies: [],
    bareCards: []
};
const strip = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const htmlFiles = fs
    .readdirSync(lwc)
    .flatMap((dir) => fs.readdirSync(path.join(lwc, dir)).filter((f) => f.endsWith('.html')).map((f) => path.join(lwc, dir, f)));
const sourceFiles = fs
    .readdirSync(lwc)
    .flatMap((dir) => fs.readdirSync(path.join(lwc, dir)).filter((f) => /\.(js|ts|html|css)$/.test(f)).map((f) => path.join(lwc, dir, f)));

describe('SHOW-80 one pattern for one job, from the shared file', () => {
    const shared = fs.readFileSync(SHARED, 'utf8');
    const declared = new Set([...shared.matchAll(/^\s*(--kv-[a-z0-9-]+):/gm)].map((m) => m[1]));

    test('every token used is defined, and every token defined is used', () => {
        const skill = fs.readFileSync(path.join(__dirname, '..', 'skills', 'design', 'styling-conventions', 'SKILL.md'), 'utf8');
        // Set from code for one element (a widened column's width), not a token of the system.
        const setInCode = new Set(sourceFiles.flatMap((f) => [...fs.readFileSync(f, 'utf8').matchAll(/(--kv-[a-z0-9-]+):/g)].map((m) => m[1])).filter((t) => !declared.has(t)));
        const used = (text) => [...text.matchAll(/var\((--kv-[a-z0-9-]+)/g)].map((m) => m[1]);
        for (const file of sourceFiles) {
            const missing = used(fs.readFileSync(file, 'utf8')).filter((t) => !declared.has(t) && !setInCode.has(t));
            expect([path.basename(file), missing]).toEqual([path.basename(file), []]);
        }
        // The catalogue names only tokens that exist (backticked --kv-… outside its "not defined" line).
        const named = [...skill.split('\n').filter((l) => !/not defined/i.test(l)).join('\n').matchAll(/`(--kv-[a-z0-9-]+)`/g)].map((m) => m[1]);
        expect(named.filter((t) => !declared.has(t) && !setInCode.has(t))).toEqual([]);
        const everywhere = [...sourceFiles, path.join(__dirname, '..', 'core/build/page.css')].map((f) => fs.readFileSync(f, 'utf8').replace(/^\s*--kv-[a-z0-9-]+:/gm, '')).join('\n');
        expect([...declared].filter((t) => !everywhere.includes(`var(${t}`))).toEqual([]);
    });

    // D186: one set of sizes. A size is a token (or a sum or multiple of tokens); 0, a 1px line and a 2px ring or
    // gap (and their negatives) are allowed, a pill is --kv-radius-pill (never a raw 999px, D277), 1em follows the words, and shares of the window or
    // the column (%, vh, vw, fr) are not sizes of their own. Paper (the print plan) uses pt. Media queries are the
    // house widths (below). A line height is a token too, or 0 or 1 (a mark with no line of its own).
    const RAW_OK = ['0px', '1px', '2px', '-1px', '-2px', '1em'];
    const noVars = (value) => value.replace(/var\((?:[^()]|\([^()]*\))*\)/g, 'T');
    const rawSizes = (value) => (noVars(value).match(/-?\d*\.?\d+(px|rem|em|ch|pt|ex)\b/g) ?? []).filter((n) => !RAW_OK.includes(n));
    // A line height with its tokens read as T: only T, a calc of T and whole multipliers, 0, 1 or normal.
    const leadingOk = (value) => {
        const v = noVars(value).replace(/(?<![\w.])-?[12]px\b/g, 'T').trim();
        return /^(0|1|normal)$/.test(v) || /^(T|calc\([\sT*+\-/\d()]*\))$/.test(v) && !/\d\.\d/.test(v);
    };
    // Every declaration, a media query's condition left out: [property, value].
    const declarations = (css) => [...strip(css).replace(/@media[^{]*\{/g, '{').matchAll(/(?:^|[;{\s])([a-z-]+)\s*:\s*([^;{}]*)/g)].map((m) => [m[1], m[2].trim()]);
    // Salesforce's own header (--kv-host-top) is the host's height, measured, not one of Kvell's sizes.
    const UNSIZED = /^(--kv-host-top|z-index|order|opacity|font-weight|flex-grow|flex-shrink|grid-(?:column|row|area)(?:-[a-z]+)?|-webkit-line-clamp|line-clamp|animation[a-z-]*|transition[a-z-]*|content|font-family|font-variant[a-z-]*|filter)$/;
    const rawIn = (css) => declarations(css).flatMap(([prop, value]) => {
        if (UNSIZED.test(prop)) return [];
        const bad = rawSizes(value).length > 0 || prop === 'line-height' && !leadingOk(value);
        return bad ? [`${prop}: ${value}`] : [];
    });

    test('SHOW-80 SHOW-187 every size in a screen\'s styles is a token: spacing, corners, type, line heights, widths and heights, offsets', () => {
        for (const file of cssFiles.filter((f) => f !== SHARED && !/kvellPrintPlan/.test(f) && !PENDING.rawValues.includes(path.basename(f)))) {
            expect([path.basename(file), rawIn(fs.readFileSync(file, 'utf8'))]).toEqual([path.basename(file), []]);
        }
        // It catches a raw size wherever it is written, and lets the tokens, their sums and the window's shares through.
        expect(rawIn('a { padding: 9px; }')).toEqual(['padding: 9px']);
        expect(rawIn('a { padding: var(--kv-space-2) 7px; }')).toEqual(['padding: var(--kv-space-2) 7px']);
        expect(rawIn('a { margin: 0 calc(-1 * var(--kv-space-4)); }')).toEqual([]);
        expect(rawIn('a { max-width: 22ch; width: 7.5rem; min-height: 44px; }')).toEqual(['max-width: 22ch', 'width: 7.5rem', 'min-height: 44px']);
        expect(rawIn('a { grid-template-columns: minmax(0, 1fr) 260px; flex: 1 1 16rem; }')).toEqual(['grid-template-columns: minmax(0, 1fr) 260px', 'flex: 1 1 16rem']);
        expect(rawIn('a { border-radius: 3px; line-height: 1.3; left: calc(50% - 5px); }')).toEqual(['border-radius: 3px', 'line-height: 1.3', 'left: calc(50% - 5px)']);
        expect(rawIn('a { line-height: 28px; }')).toEqual(['line-height: 28px']);
        expect(rawIn('a { line-height: var(--kv-leading-tight); max-height: calc(4 * var(--kv-leading) * 1em); }')).toEqual([]);
        expect(rawIn('a { line-height: calc(4 * var(--kv-space-1) - 2px); line-height: 0; }')).toEqual([]);
        expect(rawIn('a { max-height: min(var(--kv-popover-height), 60vh); width: 100%; border: 1px solid var(--kv-line); }')).toEqual([]);
        expect(rawIn('@media (max-width: 599.98px) { a { gap: 2px; } }')).toEqual([]);
        expect(rawIn('a { top: calc(var(--kv-host-top, 0px) + var(--kv-space-4)); }')).toEqual([]);
    });

    test('SHOW-187 motion comes from the motion tokens: no screen and no shared rule writes its own duration', () => {
        // Durations and easings are --kv-motion or --kv-motion-panel (or none at all, for reduced motion).
        const timed = (css) => declarations(css).filter(([prop, value]) => /^(transition|animation)(-duration|-delay)?$/.test(prop) && /(^|[\s,(])\d*\.?\d+m?s\b/.test(noVars(value)));
        for (const file of cssFiles) {
            const css = fs.readFileSync(file, 'utf8');
            expect([path.basename(file), timed(file === SHARED ? css.replace(/:host \{[^}]*\}/, '') : css)]).toEqual([path.basename(file), []]);
        }
        expect(timed('.a { transition: opacity 300ms; }')).toHaveLength(1);
        expect(timed('.a { transition: opacity var(--kv-motion); animation: none; }')).toHaveLength(0);
    });

    test('SHOW-187 the shared file\'s own rules use its tokens too: spacing, corners, type, line heights, widths and heights', () => {
        // Its token list is where the numbers live; a mark's pattern (stripes, dots) and a ring's offset are drawings, not sizes.
        const rules = shared.slice(shared.indexOf('\n}\n', shared.indexOf(':host {')));
        const sized = /^(padding|margin|gap|row-gap|column-gap|border-radius|font-size|line-height|width|height|min-width|max-width|min-height|max-height|top|right|bottom|left|inset|grid-template-columns|flex-basis|transform)(-[a-z]+)?$/;
        expect(rawIn(rules).filter((d) => sized.test(d.split(':')[0]))).toEqual([]);
    });

    const ruleBody = (css, sel) => new RegExp(`\\n${sel.replace(/[.()[\]]/g, '\\$&')} \\{([^}]*)\\}`).exec(css)?.[1] ?? '';

    test('SHOW-187 one chosen shade: blue-50 with a full outline, never the see-through blue-tint, which only the coverage marks use', () => {
        for (const sel of ['.kv-selected', '.kv-row.kv-selected', '.kv-table tbody tr.kv-selected']) {
            expect([sel, ruleBody(shared, sel)]).toEqual([sel, expect.stringContaining('background-color: var(--kv-blue-50);')]);
        }
        for (const file of cssFiles.filter((f) => f !== SHARED)) {
            expect([path.basename(file), /--kv-blue-tint/.test(fs.readFileSync(file, 'utf8'))]).toEqual([path.basename(file), false]);
        }
        // Pointing at something never draws the chosen outline (D73): not the shared target, not a screen's own hover.
        expect(ruleBody(shared, '.kv-target:hover')).not.toMatch(/box-shadow/);
        for (const file of cssFiles) {
            const hovers = [...strip(fs.readFileSync(file, 'utf8')).matchAll(/([^{}]*:hover[^{}]*)\{([^}]*)\}/g)]
                .filter(([, sel, b]) => !/kv-selected|chosen|aria-(checked|pressed|selected)/.test(sel) && /var\(--kv-ring-chosen\)/.test(b));
            expect([path.basename(file), hovers.map((m) => m[1].trim())]).toEqual([path.basename(file), []]);
        }
    });

    test('SHOW-187 "Today" and the time now are tags, never solid blue like a button that can be pressed', () => {
        for (const sel of ['.kv-today', '.kv-grid .now-time']) {
            const b = ruleBody(shared, sel);
            expect([sel, /background: var\(--kv-white\);/.test(b), /border: 1px solid var\(--kv-blue\);/.test(b), /color: var\(--kv-blue\);/.test(b)]).toEqual([sel, true, true, true]);
        }
        // Among a month's numbers today is a bold blue number, the same in the date picker as on the Calendar's year (never underlined).
        // It is the one shared kv-today-number (D277), which the date picker, Coverage's month and the Calendar's year all use.
        const todayNumber = ruleBody(shared, ':is(button, td, div, span).kv-today-number');
        expect([/color: var\(--kv-blue\);/.test(todayNumber), /font-weight: var\(--kv-weight-strong\);/.test(todayNumber), /underline/.test(todayNumber)]).toEqual([true, true, false]);
        // The button's padding is on the spacing scale too (it was 8px by 14px).
        expect(ruleBody(shared, '.kv-button')).toMatch(/padding: var\(--kv-space-2\) var\(--kv-space-3\);/);
    });

    test('SHOW-188 no screen keeps its own copy of the tabs, the panel head, the quiet button, the shared layouts or any shared piece by its bare name', () => {
        // A local rule named for a shared job: the copies that drifted (To send's tabs, Time off's panel head and quiet Remove),
        // and a shared piece's bare name (the screen audit's fix 14): .panel, .lines, .part, .box and the rest were local copies
        // of kv-side-card, kv-lines, kv-part and kv-box. A local variation takes a name of its own.
        const copies = /(^|\n)\s*\.(tabs?|panel|panel-(?:head|title|name|kind|card|foot)|quiet|lines|part|box|ask|actions|pair|fieldset|notice|count|list-head|group-head|popover|split|side-card|side-actions|kv-(?:split|list-head|group-head|count|title-count|actions|pair|box|ask|fieldset|notice|nowrap|popover|lines|part|side-card|form|choices|panel-card|panel-foot))[\s,{:.>[]/;
        for (const file of cssFiles.filter((f) => f !== SHARED && !PENDING.copies.includes(path.basename(f)))) {
            expect([path.basename(file), copies.exec(strip(fs.readFileSync(file, 'utf8')))?.[2] ?? null]).toEqual([path.basename(file), null]);
        }
        // A bare shared name anywhere in a selector is a copy too (".foo .panel", "a, .lines", "div.box").
        const bare = /\.(panel|lines|part|box|ask|actions|pair|fieldset|notice|count|list-head|group-head|popover|split|side-card|side-actions)(?![\w-])/;
        const selectors = (css) => [...strip(css).matchAll(/([^{}]+)\{/g)].map((m) => m[1].trim()).filter((sel) => !sel.startsWith('@'));
        for (const file of cssFiles.filter((f) => f !== SHARED && !PENDING.copies.includes(path.basename(f)))) {
            expect([path.basename(file), selectors(fs.readFileSync(file, 'utf8')).filter((sel) => bare.test(sel))]).toEqual([path.basename(file), []]);
        }
        expect(['.foo .panel', '.a,\n.lines', 'div.box > p', '.panel-actions', '.assign-panel', '.pair_stack'].map((sel) => bare.test(sel))).toEqual([true, true, true, false, false, false]);
        // A grid's column list is reset by the shared kv-grid; a screen's own reset is a copy.
        for (const file of cssFiles.filter((f) => f !== SHARED && !PENDING.listResets.includes(path.basename(f)))) {
            expect([path.basename(file), /(^|\n)\s*\.column\s*\{[^}]*list-style/.test(strip(fs.readFileSync(file, 'utf8')))]).toEqual([path.basename(file), false]);
        }
        expect(copies.test('\n.tabs {')).toBe(true);
        expect(copies.test('\n.panel-head .kv-panel-close {')).toBe(true);
        expect(copies.test('\n.panel {')).toBe(true);
        expect(copies.test('\n.lines li {')).toBe(true);
        expect(copies.test('\n.box > .kv-button_text {')).toBe(true);
        expect(copies.test('\n.panel-card {')).toBe(true);
        expect(copies.test('\n.assign-panel {')).toBe(false);
        expect(copies.test('\n.partner {')).toBe(false);
    });

    test('SHOW-188 the folded copies use the shared pieces: the side panel card and its foot, the special-day editor, Setup\'s columns, the public form', () => {
        const html = (c) => fs.readFileSync(path.join(lwc, c, `${c}.html`), 'utf8');
        // The card a side panel opens: one kv-panel-card, never a local .panel, .editor or .write with its own padding
        // (Teachers' is the teacher's card, kvellTeacherCard, TEACH-662).
        for (const c of ['kvellRooms', 'kvellTeacherCard', 'kvellLeave', 'kvellSchoolYear', 'kvellToSend', 'kvellWriteMessage']) {
            expect([c, html(c).includes('kv-panel-card')]).toEqual([c, true]);
        }
        expect(html('kvellToSend')).toMatch(/class="kv-panel-foot"/);
        // Write a message's foot stays in the card's own flow, its note with no margin of its own.
        expect([html('kvellWriteMessage').includes('kv-panel-foot'), /\n\.write-foot > p \{\s*margin: 0;/.test(fs.readFileSync(path.join(lwc, 'kvellWriteMessage', 'kvellWriteMessage.css'), 'utf8'))]).toEqual([false, true]);
        // The special-day editor and the Calendar's placing box: one form, one row of choices, the shared fieldset.
        for (const c of ['kvellSpecialDayEditor', 'kvellSchoolYear']) {
            expect([c, /kv-box kv-form editor/.test(html(c)), html(c).includes('class="kv-choices'), html(c).includes('class="checks')]).toEqual([c, true, true, false]);
        }
        // Setup is laid out by kv-split, as every screen with a side panel is, while a thing is chosen (D226, SHOW-761).
        expect(readSource(path.join(lwc, 'kvellSetup', 'kvellSetup.ts'))).toMatch(/`setup kv-enter\$\{this\.hasPanel \? ' kv-split' : ''\}`/);
        // The public form's pair, choices and actions are the shared ones.
        expect(html('kvellTimeOffForm')).toMatch(/class="kv-pair pair_stack"[\s\S]*class="kv-actions"/);
        expect(html('kvellTimeOffForm')).toMatch(/<fieldset class="kv-fieldset"[\s\S]*class="kv-choices"/);
        // The room's pop-up's fine is a shared box with a shared action row.
        expect(html('kvellRoomPopup')).not.toMatch(/fine-actions/);
        expect(html('kvellRoomPopup')).toMatch(/class="kv-box" data-fine>[\s\S]*class="kv-actions"/);
    });

    test('SHOW-189 a count beside a title is one look: "Title · N", quiet and regular, by the shared kv-title-count', () => {
        expect(fs.readFileSync(SHARED, 'utf8')).toMatch(/\n\.kv-title-count \{\s*font-weight: var\(--kv-weight-regular\);\s*color: var\(--kv-muted\);/);
        const html = (c) => fs.readFileSync(path.join(lwc, c, `${c}.html`), 'utf8');
        // Today has no titled lists to count (D207): its counts are its tiles' own numbers (SHOW-634).
        expect(html('kvellHome')).not.toContain('kv-title-count');
        expect(html('kvellHistory')).toMatch(/class="kv-title-count"> · \{countLabel\}/);
        expect(html('kvellRooms').match(/<span class="kv-title-count">· \{(group|summary)\.count\}<\/span>/g)).toHaveLength(2);
        // No title in any screen writes its count in the title's own look ("Rooms · 4" all bold).
        for (const dir of fs.readdirSync(lwc).filter((d) => fs.existsSync(path.join(lwc, d, `${d}.html`)))) {
            const plain = [...html(dir).matchAll(/<h[1-6][^>]*class="[^"]*\bkv-title\b[^"]*"[^>]*>([^<]*)</g)].map((m) => m[1]).filter((t) => /· \{/.test(t));
            expect([dir, plain]).toEqual([dir, []]);
        }
        // No screen keeps a count look of its own.
        for (const file of cssFiles.filter((f) => f !== SHARED)) {
            expect([path.basename(file), /(^|\n)\s*\.count\b/.test(strip(fs.readFileSync(file, 'utf8')))]).toEqual([path.basename(file), false]);
        }
    });

    test('SHOW-190 one way to report saving and errors: the status line atop the panel, one error summary under the head, a failure in the warning\'s look', () => {
        const html = (c) => fs.readFileSync(path.join(lwc, c, `${c}.html`), 'utf8');
        // Salesforce's blocking failure box: the warning's look, never the hatch kept for a room under.
        expect(html('kvellSalesforceApp')).toMatch(/<p lwc:if=\{error\} class="error kv-card kv-surface kv-warning" data-surface="PageSurface" role="alert">/);
        expect(html('kvellSalesforceApp')).not.toMatch(/kv-alert/);
        // A day of History that couldn't load says so, never as quiet as an empty day.
        expect(html('kvellHistory')).toMatch(/<p lwc:elseif=\{error\} class="kv-empty kv-warning" role="alert">/);
        expect(fs.readFileSync(SHARED, 'utf8')).toMatch(/\n\.kv-empty\.kv-warning \{\s*color: var\(--kv-blue\);/);
        // One error summary, the shared piece, in every form that saves as the admin works.
        for (const c of ['kvellRooms', 'kvellTeacherCard', 'kvellLeave', 'kvellSetup', 'kvellSchoolYear', 'kvellSpecialDayEditor', 'kvellMessageWording', 'kvellWriteMessage']) {
            expect([c, /class="(kv-error|errors) kv-error-summary/.test(html(c))]).toEqual([c, true]);
        }
        // Time off's panels: the status line first, then the card, its summary right under the head.
        for (const [panel, status] of [['request', 'detail.status'], ['record', 'formView.status']]) {
            expect(html('kvellLeave')).toMatch(new RegExp(`data-panel="${panel}"[^>]*>\\s*(<!--[^>]*-->\\s*)?<p class="kv-label kv-status" data-status="${panel}" role="status">\\{${status.replace('.', '\\.')}\\}</p>\\s*<div class="kv-card kv-surface kv-panel-card leave-card" data-surface="ObjectCard">`));
        }
        // Time off's three panels: the summary is the first thing after the panel's head.
        const afterHead = [...html('kvellLeave').matchAll(/kv-panel-close[^>]*>[^<]*<\/button>\s*<\/div>\s*<(ul|p) lwc:if=\{(\w+)\.(hasErrors|hasError)\} class="([^"]*)"/g)].map((m) => [m[2], m[4]]);
        expect(afterHead).toEqual([['addView', 'kv-error kv-error-summary'], ['detail', 'errors kv-error-summary kv-plain-list'], ['formView', 'errors kv-error-summary kv-plain-list']]);
        // A failure in a status line: the warning's look, by each screen's status class.
        for (const c of ['kvellHome', 'kvellFirstSetup', 'kvellStandIn', 'kvellToSend']) {
            const js = readSource(path.join(lwc, c, `${c}.ts`));
            expect([c, js.includes("'kv-status kv-warning'")]).toEqual([c, true]);
        }
    });

    test('every tab is the shared kv-tab, chosen by aria-selected and never by kv-selected', () => {
        for (const dir of fs.readdirSync(lwc)) {
            const files = fs.readdirSync(path.join(lwc, dir));
            const html = files.filter((f) => f.endsWith('.html')).map((f) => fs.readFileSync(path.join(lwc, dir, f), 'utf8')).join('\n');
            const js = files.filter((f) => /\.[jt]s$/.test(f)).map((f) => fs.readFileSync(path.join(lwc, dir, f), 'utf8')).join('\n');
            for (const tag of html.match(/<[^>]*role="tab"[^>]*>/g) ?? []) {
                const literal = /class="([^"]*)"/.exec(tag)?.[1];
                // A class from code: the tab's className in the same component is kv-tab.
                const ok = literal ? /\bkv-tab\b/.test(literal) : /className: '[^']*\bkv-tab\b/.test(js);
                expect([dir, tag.slice(0, 50), ok]).toEqual([dir, tag.slice(0, 50), true]);
            }
            expect([dir, /className: [`'][^`']*\bkv-tab\b[^`']*kv-selected/.test(js)]).toEqual([dir, false]);
        }
    });

    // SHOW-280 (D189): a card that opens something is itself a button or a link, and never a working surface.
    const opensSomething = (tag) => /^<button[\s>]/.test(tag) || (/^<a\s/.test(tag) && /\shref=/.test(tag)) || /\srole=(["'])(button|link)\1/.test(tag);
    // A tag's opening, read past a > inside a quoted attribute ("Rooms > Pre-K").
    const cardTags = (html) => [...html.matchAll(/<[a-z][\w-]*(?:"[^"]*"|'[^']*'|[^>"'])*>/g)].map((m) => [m[0], /\sclass="([^"]*)"/.exec(m[0])?.[1] ?? '']).filter(([, c]) => /\bkv-card\b/.test(c));
    test('SHOW-280 every card that opens nothing is a working surface (kv-surface); a card that opens something is not, and no card sits inside another', () => {
        for (const file of htmlFiles.filter((f) => !PENDING.bareCards.includes(path.basename(f)))) {
            const html = fs.readFileSync(file, 'utf8');
            const cards = cardTags(html);
            const bare = cards.filter(([tag, c]) => !opensSomething(tag) && !/\bkv-surface\b/.test(c)).map(([, c]) => c);
            expect([path.basename(file), bare]).toEqual([path.basename(file), []]);
            // A card that opens something lifts, so it never carries kv-surface; it takes the keyboard ring.
            const flat = cards.filter(([tag, c]) => opensSomething(tag) && (/\bkv-surface\b/.test(c) || !/\bkv-focus\b/.test(c))).map(([, c]) => c);
            expect([path.basename(file), flat]).toEqual([path.basename(file), []]);
            // Walk the tags: a kv-card opened while another is open is a card in a card.
            const open = [];
            let nested = null;
            for (const m of html.matchAll(/<(\/?)([a-z][\w-]*)([^>]*?)(\/?)>/g)) {
                const [, closing, tag, attrs, selfClosing] = m;
                if (/^(input|br|img|hr|meta|link|template)$/.test(tag) || selfClosing) continue;
                if (closing) {
                    open.pop();
                    continue;
                }
                const card = /class="[^"]*\bkv-card\b/.test(attrs);
                if (card && open.includes(true)) nested ??= attrs.trim().slice(0, 60);
                open.push(card);
            }
            expect([path.basename(file), nested]).toEqual([path.basename(file), null]);
        }
    });

    test('SHOW-280 a card that opens something lifts on hover and keyboard focus; a plain card never does; reduced motion keeps the shadow only (D46, D189)', () => {
        const css = strip(fs.readFileSync(SHARED, 'utf8'));
        const OPENS = ":is(button, a[href], [role='button'], [role='link']).kv-card";
        const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const rule = (selector) => new RegExp(`(^|\\n)${esc(selector)} \\{([^}]*)\\}`).exec(css)?.[2] ?? '';
        // The card moves gently, by the shared motion.
        expect(rule('.kv-card')).toMatch(/transition: transform var\(--kv-motion\), box-shadow var\(--kv-motion\);/);
        // Clickable: pointed at or tabbed to, it rises a pixel onto the shared lifted plane, keeping the keyboard ring.
        // One that can't be used yet never rises (SHOW-280).
        const LIFTS = `${OPENS}:where(:not(:disabled, [aria-disabled='true']))`;
        expect(rule(`${LIFTS}:is(:hover, :focus-visible)`)).toMatch(/^\s*transform: translateY\(-1px\);\s*box-shadow: var\(--kv-shadow-lift\);\s*$/);
        // The exclusion adds no weight: the keyboard ring's rule, as specific and later, still wins over the lift.
        expect(css.indexOf(`${OPENS}:focus-visible {`)).toBeGreaterThan(css.indexOf(`${LIFTS}:is(:hover, :focus-visible) {`));
        expect(LIFTS.replace(/:where\([^]*\)$/, '')).toBe(OPENS);
        // A chosen card keeps its outline as it rises.
        expect(rule(`${OPENS}.kv-selected:where(:not(:disabled, [aria-disabled='true'])):hover`)).toMatch(/box-shadow: var\(--kv-ring-chosen\), var\(--kv-shadow-lift\);/);
        expect(rule(`${OPENS}:focus-visible`)).toMatch(/^\s*box-shadow: var\(--kv-focus-ring\), var\(--kv-shadow-lift\);\s*$/);
        expect(rule(OPENS.replace(':is(', ':where('))).toMatch(/^\s*display: block;[\s\S]*cursor: pointer;/);
        // Plain: no rule lifts a card that is not a button or a link, and a working surface never lifts.
        const lifting = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].filter((m) => /translateY\(|--kv-shadow-lift/.test(m[2])).flatMap((m) => m[1].split(/,(?![^(]*\))/).map((x) => x.trim()));
        expect(lifting.filter((sel) => /\.kv-card\b/.test(sel) && !sel.startsWith(OPENS))).toEqual([]);
        // No screen's own style file lifts or moves a card on hover either.
        for (const file of cssFiles.filter((f) => f !== SHARED)) {
            const own = [...strip(fs.readFileSync(file, 'utf8')).matchAll(/([^{}]+)\{([^}]*)\}/g)].filter((m) => /\.kv-card\b/.test(m[1]) && /transform|box-shadow/.test(m[2])).map((m) => m[1].trim());
            expect([path.basename(file), own]).toEqual([path.basename(file), []]);
        }
        expect(rule('.kv-surface:hover')).toMatch(/transform: none;\s*box-shadow: none;/);
        // Reduced motion: no movement and no transition, the shadow alone shows the lift.
        const reduced = [...css.matchAll(/@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/g)].map((m) => m[1]).join('\n');
        expect(reduced).toMatch(/\.kv-card,\s*\.kv-button,\s*\.kv-target \{\s*transition: none;/);
        // The lift's own selector, so the stay-still rule is as specific and, coming later, wins.
        expect(reduced).toContain(`${LIFTS}:is(:hover, :focus-visible),\n    .kv-button:hover {\n        transform: none;\n    }`);
        expect(reduced).not.toMatch(/\.kv-card[^{]*\{[^}]*box-shadow: none/);
        // The check itself: a button card or a linked card opens something; a section card does not.
        expect(opensSomething('<button class="kv-card kv-focus">')).toBe(true);
        expect(opensSomething('<a href={url} class="kv-card kv-focus">')).toBe(true);
        expect(opensSomething('<section class="kv-card kv-surface">')).toBe(false);
        expect(opensSomething(`<div role='button' class="kv-card kv-focus">`)).toBe(true);
        expect(opensSomething('<div data-href="x" class="kv-card kv-surface">')).toBe(false);
        expect(opensSomething('<button-like class="kv-card kv-surface">')).toBe(false);
        expect(cardTags('<section aria-label="Rooms > Pre-K" class="kv-card">').map(([, c]) => c)).toEqual(['kv-card']);
    });

    test('shadows are the shared lift and overlay, or a ring drawn inside', () => {
        const shadowOk = (value) => value.split(/,(?![^(]*\))/).map((v) => v.trim()).every((v) =>
            v === 'none' || /^var\(--kv-(shadow-lift|shadow-overlay)\)$/.test(v) || v === 'var(--kv-ring-chosen)' || /^inset -?\d+(px)? -?\d+(px)?( 0)?( \d+px)? var\(--kv-(?!blue\))[a-z0-9-]+\)$/.test(v) || /^inset 0 0 0 1px var\(--kv-blue\)$/.test(v) || /^0 0 0 2px var\(--kv-blue\)$/.test(v));
        for (const file of cssFiles.filter((f) => f !== SHARED)) {
            const bad = [...strip(fs.readFileSync(file, 'utf8')).matchAll(/box-shadow\s*:\s*([^;}]*)/g)].map((m) => m[1].trim()).filter((v) => !shadowOk(v));
            expect([path.basename(file), bad]).toEqual([path.basename(file), []]);
        }
        expect(shadowOk('0 2px 8px var(--kv-ink)')).toBe(false);
        expect(shadowOk('var(--kv-ring-chosen), var(--kv-shadow-lift)')).toBe(true);
        // D277: the chosen outline is the one token; a hand-built copy of it is not allowed (it was rebuilt 13 times).
        expect(shadowOk('inset 0 0 0 2px var(--kv-blue), var(--kv-shadow-lift)')).toBe(false);
        expect(shadowOk('inset 0 0 0 2px var(--kv-blue)')).toBe(false);
    });

    // D277: a look that repeats comes from one shared token or piece, and a test stops copies from coming back.
    // Every CSS file a screen or page uses, with the :host block of tokens (where the values live) taken out.
    const pageCss = path.join(__dirname, '..', 'core/build/page.css');
    const withoutTokens = (file) => strip(fs.readFileSync(file, 'utf8')).replace(/:host \{[^}]*\}/, '');
    // [property, value] for every declaration of one name, in every screen's CSS and in the shared rules.
    const valuesOf = (prop, files = [...cssFiles, pageCss]) => files.flatMap((file) =>
        [...withoutTokens(file).matchAll(new RegExp(`(?:^|[;{\\s])${prop}\\s*:\\s*([^;{}]*)`, 'g'))].map((m) => [path.basename(file), m[1].trim()]));

    test('SHOW-781 D277 font weight is a token: strong (600) or regular (400), never a raw number; 700 is paper\'s, and the room pop-up\'s two stay until Greg decides', () => {
        // The pop-up's "gap" labels are 700 on screen (the skill says 600 for every emphasis); changing them would be seen.
        const LEFT = ['kvellRoomPopup.css font-weight: 700', 'kvellPrintPlan.css font-weight: 700', 'kvellPrintPlan.css font-weight: 400'];
        const bad = valuesOf('font-weight').map(([f, v]) => `${f} font-weight: ${v}`)
            .filter((d) => !/font-weight: (var\(--kv-weight-(strong|regular)\)|inherit|normal)$/.test(d) && !LEFT.includes(d));
        expect(bad).toEqual([]);
        expect(valuesOf('font-weight').filter(([f, v]) => f === 'kvellRoomPopup.css' && v === '700')).toHaveLength(2);
        expect(shared).toMatch(/--kv-weight-regular: 400;\s*--kv-weight-strong: 600;/);
    });

    test('SHOW-781 D277 stacking order: a layer above the page\'s own 0 to 7 is a --kv-layer-* token, never a raw number', () => {
        const bad = valuesOf('z-index').filter(([, v]) => !(v === 'auto' || /^-?[0-7]$/.test(v) || /^var\(--kv-layer-[a-z]+\)$/.test(v)));
        expect(bad).toEqual([]);
        // The layers keep their order: a popover under the bar and drawer, the scrim under its dialog, a dragged card over that dialog.
        const layer = (name) => Number(shared.match(new RegExp(`--kv-layer-${name}: (\\d+);`))[1]);
        expect([layer('popover') < layer('bar'), layer('bar') < layer('drawer'), layer('scrim') < layer('dialog'), layer('dialog') < layer('drag'), layer('drag') < layer('calendar')]).toEqual([true, true, true, true, true]);
    });

    test('SHOW-781 D277 opacity is 0, 1 or a token (--kv-faded for what is being dragged); the Usual rooms\' card keeps its own 0.4 until Greg decides', () => {
        const bad = valuesOf('opacity').map(([f, v]) => `${f} opacity: ${v}`)
            .filter((d) => !/opacity: (0|1|var\(--kv-[a-z-]+\))$/.test(d) && d !== 'kvellUsualRooms.css opacity: 0.4');
        expect(bad).toEqual([]);
        // --kv-faded is used once, by the shared kv-dragging (the drag and drop kit, below): no screen writes it again.
        expect(valuesOf('opacity').filter(([, v]) => v === 'var(--kv-faded)').map(([f]) => f).sort()).toEqual(['kvellStyles.css']);
    });

    // ---- Drag and drop kit (D277, A6): one ghost, one faded source, one layer for the copy ----
    test('SHOW-781 D277 drag and drop kit: the copy that follows the pointer, the faded source and the layer are shared (kv-drag-ghost, kv-dragging, kv-drag-layer); no screen builds its own', () => {
        const sharedCss = strip(fs.readFileSync(SHARED, 'utf8'));
        const rule = (name) => [...sharedCss.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => new RegExp(`^\\s*\\.${name}\\s*$`).test(m[1])).map((m) => m[2]).join(' ');
        expect(rule('kv-drag-ghost')).toMatch(/position: fixed;[^}]*z-index: var\(--kv-layer-drag\);[^}]*pointer-events: none;[^}]*box-shadow: var\(--kv-shadow-overlay\) !important;/);
        // The copy keeps the floating shadow whatever the card it was cloned from shows (a found or picked card has its own shadow, loaded later).
        expect(rule('kv-drag-ghost')).toMatch(/cursor: grabbing !important;/);
        expect(rule('kv-dragging')).toMatch(/opacity: var\(--kv-faded\);/);
        expect(rule('kv-drag-layer')).toMatch(/display: contents;/);
        for (const file of cssFiles.filter((f) => f !== SHARED)) {
            const css = strip(fs.readFileSync(file, 'utf8'));
            // A screen draws no floating copy of its own: nothing fixed on the drag layer, and no ghost-named rule.
            expect([path.basename(file), /--kv-layer-drag/.test(css), /\.(card_)?ghost-layer|\.card_ghost/.test(css)]).toEqual([path.basename(file), false, false]);
        }
        // The four screens that drag put the shared classes on what they build.
        for (const [dir, classes] of [['kvellRoomPopup', ['kv-drag-ghost', 'kv-drag-layer']], ['kvellUsualRooms', ['kv-drag-ghost', 'kv-drag-layer']], ['kvellTeacherWeek', ['kv-dragging']], ['kvellTeacherCard', ['kv-dragging']]]) {
            const code = ['ts', 'html'].map((ext) => path.join(lwc, dir, `${dir}.${ext}`)).filter((f) => fs.existsSync(f)).map((f) => readSource(f)).join('\n');
            for (const c of classes) expect([dir, c, code.includes(c)]).toEqual([dir, c, true]);
        }
    });

    test('SHOW-781 D277 a small quiet line is the shared kv-label: no screen rule is only the muted colour at the smallest size', () => {
        const copies = cssFiles.filter((f) => f !== SHARED).flatMap((file) => [...strip(fs.readFileSync(file, 'utf8')).matchAll(/([^{}]+)\{([^{}]*)\}/g)]
            .filter(([, , body]) => body.split(';').map((d) => d.trim()).filter(Boolean).sort().join(';') === 'color: var(--kv-muted);font-size: var(--kv-text-xs)')
            .map(([, sel]) => `${path.basename(file)} ${sel.trim()}`));
        expect(copies).toEqual([]);
    });

    test('SHOW-781 D277 corners: the pill is --kv-radius-pill, written nowhere else as 999px', () => {
        expect(valuesOf('border-radius').filter(([, v]) => /999px/.test(v))).toEqual([]);
        expect(shared).toMatch(/--kv-radius-pill: 999px;/);
    });

    test('SHOW-781 D277 the chosen outline is --kv-ring-chosen, written once; a screen cannot rebuild the shade and ring by hand (it takes kv-selected)', () => {
        const raw = [...cssFiles, pageCss].filter((f) => /inset 0 0 0 2px var\(--kv-blue\)(?![-\w])/.test(withoutTokens(f))).map((f) => path.basename(f));
        expect(raw).toEqual([]);
        expect(shared).toMatch(/--kv-ring-chosen: inset 0 0 0 2px var\(--kv-blue\);/);
        // A rule that fills with the chosen shade AND draws the ring is a copy of kv-selected. These stay, each because it sits on a
        // base rule with its own fill that kv-selected would lose to (so the swap would be seen); no new one may be added.
        const LEFT = ['kvellCalendarFileDrop.css .replace-over', 'kvellCalendarFileDrop.css .drop_over', 'kvellRoomPopup.css .gap_over', 'kvellSchoolYear.css button.day.kv-selected', 'kvellTeacherWeek.css .seg.seg_preview', 'kvellUsualRooms.css .column_over'];
        const copies = cssFiles.filter((f) => f !== SHARED).flatMap((file) => [...strip(fs.readFileSync(file, 'utf8')).matchAll(/([^{}]+)\{([^{}]*)\}/g)]
            .filter(([, , body]) => /background(-color)?: var\(--kv-blue-50\)/.test(body) && /var\(--kv-ring-chosen\)/.test(body))
            .map(([, sel]) => `${path.basename(file)} ${sel.trim()}`));
        expect(copies.filter((c) => !LEFT.includes(c))).toEqual([]);
        expect(LEFT.filter((c) => !copies.includes(c))).toEqual([]);
    });

    test('only the shared frame owns compact phone and desktop layout boundaries (D94)', () => {
        const HOUSE = ['(max-width: 1179.98px)', '(max-width: 900px)', '(max-width: 720px)', '(min-width: 721px)', '(max-width: 599.98px)'];
        for (const file of cssFiles.filter((f) => !PENDING.breakpoints.includes(path.basename(f)))) {
            const widths = [...strip(fs.readFileSync(file, 'utf8')).matchAll(/\((?:max|min)-width:[^)]*\)/g)].map((m) => m[0]).filter((w) => !HOUSE.includes(w));
            if (file === SHARED) {
                expect(widths).toEqual(['(max-width: 359px)', '(max-width: 374px)', '(max-width: 374px)', '(min-width: 901px)']);
            } else expect([path.basename(file), widths]).toEqual([path.basename(file), []]);
        }
    });

    test('every control has the keyboard ring, and every animation stops under reduced motion', () => {
        const RING = /\b(kv-focus|kv-link|kv-tab|kv-chip|kv-button|kv-row)\b/;
        for (const file of htmlFiles) {
            const html = fs.readFileSync(file, 'utf8');
            // A class from code may be built in a module beside the component (kvellLeave's leaveRequests)
            // or in a shared module it imports (kvellGrid, kvellRoundUp).
            const dir = path.dirname(file);
            const own = fs.readdirSync(dir).filter((f) => /\.[jt]s$/.test(f)).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
            const js = [own, ...[...own.matchAll(/from 'c\/(\w+)'/g)].map((m) => path.join(lwc, m[1], `${m[1]}.ts`)).filter((f) => fs.existsSync(f)).map((f) => readSource(f))].join('\n');
            const controls = (html.match(/<(button|a\s[^>]*href|input\s[^>]*type="(?:checkbox|radio)"|[a-z]+\s[^>]*tabindex=)[^>]*>/g) ?? [])
                // Out of the Tab order (tabindex -1, hidden) it never shows the keyboard ring.
                .filter((tag) => !/tabindex="-1"/.test(tag) && !/aria-hidden="true"/.test(tag));
            for (const tag of controls) {
                const literal = /class="([^"]*)"/.exec(tag)?.[1];
                const ok = literal !== undefined ? RING.test(literal) : RING.test(js);
                expect([path.basename(file), tag.slice(0, 70), ok]).toEqual([path.basename(file), tag.slice(0, 70), true]);
            }
        }
        for (const file of cssFiles) {
            const css = strip(fs.readFileSync(file, 'utf8'));
            if (!/animation\s*:\s*(?!none)/.test(css)) continue;
            expect([path.basename(file), /prefers-reduced-motion: reduce[\s\S]*animation: none/.test(css)]).toEqual([path.basename(file), true]);
        }
    });

    test('every class a template uses has a rule, or is a hook its own code or tests (or the tests of a screen holding it) look for', () => {
        const hooks = new Set(['scroller', 'body', 'hour', 'column', 'seg', 'line', 'lines', 'head', 'gutter', 'seg-label', 'nav', 'cover', 'day', 'option', 'option-text', 'facts', 'effects',
            // Time off's two sections, which the frame's tests look for.
            'split']);
        const missing = [];
        const templates = new Map(fs.readdirSync(lwc).map((dir) => [dir,
            fs.readdirSync(path.join(lwc, dir)).filter((f) => f.endsWith('.html')).map((f) => fs.readFileSync(path.join(lwc, dir, f), 'utf8')).join('\n')]));
        const templateOf = (dir) => templates.get(dir) ?? '';
        const testsOf = (dir) => {
            const testsDir = path.join(lwc, dir, '__tests__');
            return fs.existsSync(testsDir) ? fs.readdirSync(testsDir).map((f) => path.join(testsDir, f)) : [];
        };
        for (const dir of fs.readdirSync(lwc)) {
            const files = fs.readdirSync(path.join(lwc, dir));
            const html = templateOf(dir);
            if (!html) continue;
            const own = files.filter((f) => f.endsWith('.css')).map((f) => fs.readFileSync(path.join(lwc, dir, f), 'utf8')).join('\n');
            // A piece a screen holds (the teacher's card in Teachers, TEACH-662) is looked into by that screen's tests
            // too, but only by those that reach into it (withCard): a holder's other tests count for nothing here.
            const tag = `<c-${dir.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;
            const holders = [...templates.keys()].filter((d) => d !== dir && templateOf(d).includes(tag));
            const into = holders.flatMap(testsOf).map((f) => fs.readFileSync(f, 'utf8')).filter((text) => text.includes('withCard('));
            const code = [...[...files.filter((f) => /\.[jt]s$/.test(f)).map((f) => path.join(lwc, dir, f)), ...testsOf(dir)]
                .map((f) => fs.readFileSync(f, 'utf8')), ...into].join('\n');
            const used = [...html.matchAll(/class="([^"{]+)"/g)].flatMap((m) => m[1].trim().split(/\s+/));
            for (const name of new Set(used)) {
                const esc = name.replace(/[-]/g, '\\-');
                const ruled = [own, shared].some((css) => new RegExp(`\\.${esc}(?![\\w-])`).test(css));
                const hook = hooks.has(name) || name.startsWith('kv-mark-') || new RegExp(`\\.${esc}(?![\\w-])|['"\` ]${esc}['"\` ]`).test(code);
                if (!ruled && !hook) missing.push(`${dir}: ${name}`);
            }
        }
        expect(missing).toEqual([]);
    });
});

/*
 * Round 4 of the UI review: keyboard focus has a look of its own (U1), and the narrow-window drawer
 * dims what it covers (U25). Both are in the shared file only, so every screen has them.
 */
describe('SHOW-93 SHOW-94 focus and the drawer, from the shared file', () => {
    const shared = strip(fs.readFileSync(SHARED, 'utf8'));
    const rules = [...shared.matchAll(/([^{}]+)\{([^}]*)\}/g)].map(([, selector, body]) => [selector.trim(), body]);
    const body = (selector) => rules.find(([s]) => s.split(/,\s*/).includes(selector))?.[1] ?? '';
    const shadow = (selector) => /box-shadow:\s*([^;]+);/.exec(body(selector))?.[1] ?? '';

    test('SHOW-93 SHOW-187 U1 keyboard focus never looks like chosen: a deep blue halo with a white gap, off the edge where a chosen outline sits', () => {
        const ring = /--kv-focus-ring:\s*([^;]+);/.exec(shared)[1];
        expect(ring).toBe('0 0 0 2px var(--kv-white), 0 0 0 5px var(--kv-blue-deep)');
        // Every control takes the halo, not a blue line; the outline stays only as a transparent one for high-contrast mode.
        for (const selector of ['.kv-focus:focus-visible', '.kv-button:focus-visible', '.kv-link:focus-visible', '.kv-tab:focus-visible', '.kv-chip:focus-visible']) {
            expect([selector, shadow(selector), /outline: 2px solid transparent;/.test(body(selector))]).toEqual([selector, 'var(--kv-focus-ring)', true]);
        }
        expect(shadow('.kv-row:focus-visible')).toBe('var(--kv-focus-ring-inside)');
        // SHOW-187: a text box being typed in takes the same halo, never a blue line on its edge.
        for (const selector of ['.kv-input:focus', '.kv-input:focus-within', '.kv-select:focus', '.kv-textarea:focus']) {
            expect([selector, shadow(selector), /outline: 2px solid transparent;/.test(body(selector))]).toEqual([selector, 'var(--kv-focus-ring)', true]);
        }
        // Chosen is the blue tint and a blue line inset on the edge; focus is never that, and chosen keeps it when focused.
        expect([shadow('.kv-selected'), shadow('.kv-focus:focus-visible') === shadow('.kv-selected')]).toEqual(['var(--kv-ring-chosen)', false]);
        expect(shadow('.kv-selected:focus-visible')).toBe('var(--kv-ring-chosen), var(--kv-focus-ring)');
        expect(shadow('.kv-row.kv-selected:focus-visible')).toBe('var(--kv-ring-chosen), inset 0 0 0 4px var(--kv-white), inset 0 0 0 7px var(--kv-blue-deep)');
        // No screen draws a focus look of its own.
        for (const file of cssFiles.filter((f) => f !== SHARED)) {
            expect([path.basename(file), /:focus-visible[^{]*\{[^}]*(outline|box-shadow)\s*:/.test(strip(fs.readFileSync(file, 'utf8')))]).toEqual([path.basename(file), false]);
        }
    });

    test('SHOW-94 U25 below 1180px the open drawer dims what it covers, on the overlay plane', () => {
        const narrow = shared.slice(shared.indexOf('@media (max-width: 1179.98px)'));
        const open = /\.kv-panel\.kv-panel-open \{([^}]*)\}/.exec(narrow)[1];
        expect(/box-shadow: var\(--kv-shadow-overlay\), 0 0 0 100vmax var\(--kv-scrim\);/.test(open)).toBe(true);
        expect(/--kv-scrim: rgba\(43, 42, 39, 0\.32\);/.test(shared)).toBe(true);
    });
});

describe('SHOW-1 Salesforce\'s own page styles never reach Kvell', () => {
    // Salesforce's page styles reach Kvell's elements by class name (its components share the page's
    // styles): ".forceAccess .footer" made To send's "Don't send this message?" white on grey, and
    // ".forceStyle .viewport .center" moves and clears anything named "center" (found 2026-12-09).
    const TAKEN = ['footer', 'center'];
    test('no component uses a class name Salesforce styles on the Kvell page', () => {
        const htmlFiles = fs
            .readdirSync(lwc)
            .flatMap((dir) => fs.readdirSync(path.join(lwc, dir)).filter((f) => f.endsWith('.html')).map((f) => path.join(lwc, dir, f)));
        const used = [];
        for (const file of [...htmlFiles, ...cssFiles]) {
            const text = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->/g, '');
            for (const name of TAKEN) {
                const inClass = new RegExp(`class="[^"]*(?<![\\w-])${name}(?![\\w-])`).test(text);
                const inRule = file.endsWith('.css') && new RegExp(`\\.${name}(?![\\w-])`).test(text);
                if (inClass || inRule) used.push(`${path.basename(file)}: ${name}`);
            }
        }
        expect(used).toEqual([]);
    });
});

// SHOW-600: with the nav beside the screen (721px and wider), the first line in each column sits on one line. A browser measured it
// (the rail's top row, the middle's first title or tab and the heading card's title at 1024 and 1440);
// this holds the sums that put them there: each first line's words start as far under its card's top
// edge as the nav's first item's do.
describe('SHOW-600 the rail\'s top row level with Today\'s heading card', () => {
    const read = (c) => fs.readFileSync(path.join(lwc, c, `${c}.css`), 'utf8');
    const shared = read('kvellStyles');
    const space = (n) => Number(shared.match(new RegExp(`--kv-space-${n}: (\\d+)px;`))[1]);
    const px = (v) => v.trim().replace(/var\(--kv-space-(\d)\)/g, (m, n) => space(n)).replace(/^calc\((.*)\)$/, '$1').replace(/px/g, '');
    const value = (css, selector, prop, from = 0) => {
        const at = css.indexOf(`${selector} {`, from);
        expect(at).toBeGreaterThanOrEqual(0);
        const body = css.slice(at, css.indexOf('}', at));
        const m = body.match(new RegExp(`(?:^|\\s)${prop}: ([^;]+);`));
        return m[1];
    };
    // "a b c d" padding: the top is the first part.
    const top = (padding) => px(padding.split(/ (?![^(]*\))/)[0]).split(' - ').map(Number).reduce((a, b) => a - b);
    const wide = shared.indexOf('@media (min-width: 721px) {', shared.indexOf("the first lines' line"));

    test('SHOW-600 the rail\'s top row is centred on the heading card\'s title line; a list card title and a row of tabs start their words at the same depth', () => {
        const nav = read('kvellNav');
        const heading = read('kvellHeading');
        const headingTop = top(value(heading, '.heading', 'padding-top', heading.indexOf('@media (min-width: 721px) {', heading.indexOf("the first lines' line"))));
        // The rail starts at the top of Kvell's area (D206), the cards 32px under it (the frame's padding and the screen's);
        // its top row (the logo and the fold button, a control high) is centred where the heading card's 24px title line is.
        const sum = (v) => px(v).split(' + ').map(Number).reduce((a, b) => a + b);
        const railRow = top(value(nav, '.nav', 'padding')) + sum(value(nav, '.top', 'margin-top'));
        const control = Number(shared.match(/--kv-control: (\d+)px;/)[1]);
        expect(Math.abs(railRow + control / 2 - (2 * space(4) + headingTop + 24 / 2))).toBeLessThanOrEqual(1);
        const titleDepth = top(value(shared, '.kv-list-head', 'padding-top', wide));
        const tabsDepth = top(value(shared, '.kv-card:has(> .kv-tabs:first-child)', 'padding', wide)) + top(value(shared, '.kv-tabs', 'padding')) + top(value(shared, '.kv-tab', 'padding'));
        expect([titleDepth, tabsDepth]).toEqual([16, 16]);
        // The tab bar's card is 4px all round, so the bar sits evenly in it.
        expect(value(shared, '.kv-card:has(> .kv-tabs:first-child)', 'padding', wide)).toBe('var(--kv-space-1)');
    });

    test('SHOW-630 the heading card\'s larger title is centred on that line', () => {
        const heading = read('kvellHeading');
        const at = heading.indexOf('@media (min-width: 721px) {', heading.indexOf("the first lines' line"));
        const headingTop = top(value(heading, '.heading', 'padding-top', at));
        // The nav's 16px words on a normal line (about 18px) are centred 16 + 9 under the edge; the
        // title's 24px line (kv-leading-tight at 1.2rem) is centred half its line under its padding.
        expect(shared).toMatch(/--kv-leading-tight: 1\.25;/);
        expect(Math.abs(headingTop + 24 / 2 - (16 + 9))).toBeLessThanOrEqual(1);
    });
});

// SHOW-167: the column under the heading card stays pinned right under it, never taller than the window
// leaves below it, and longer it scrolls on its own, so what is open there stays in view while the middle
// scrolls and nothing slides under the card. A browser measured it at 1440x900, 1280x720 and under a 138px
// header (the screen check, skills/test/screen-check); here the rules that make it so are held.
describe('SHOW-167 the column under the heading card scrolls on its own', () => {
    const read = (c) => fs.readFileSync(path.join(lwc, c, `${c}.css`), 'utf8');
    const rule = (css, sel) => {
        const at = css.indexOf(`${sel} {`);
        return at < 0 ? '' : css.slice(at, css.indexOf('}', at) + 1);
    };
    // D218: no heading card over the column; the top bar scrolls away with the page, the column pins under the host's header.
    const UNDER_MAX = 'max-height: calc(100vh - var(--kv-host-top, 0px) - 3 * var(--kv-space-4) - 2 * var(--kv-space-1));';
    const UNDER_TOP = 'top: calc(var(--kv-host-top, 0px) + var(--kv-space-4) - var(--kv-space-1));';

    test.each([
        ['kvellStyles', '.kv-side']
    ])('SHOW-167 %s: %s is capped to the window under the host\'s header and scrolls on its own', (file, sel) => {
        const own = rule(read(file), sel);
        expect([own.includes(UNDER_TOP), own.includes(UNDER_MAX)]).toEqual([true, true]);
    });

    test('SHOW-167 the column that scrolls keeps its scrollbar\'s room, a few px inside its edges, and shows a shadow at an edge where more is', () => {
        const shared = read('kvellStyles');
        const scrolling = rule(shared, '.kv-side,\n.kv-scrolls');
        for (const part of ['overflow-y: auto;', 'scrollbar-gutter: stable;', 'padding: var(--kv-space-1);', 'margin: calc(-1 * var(--kv-space-1));']) {
            expect([part, scrolling.includes(part)]).toEqual([part, true]);
        }
        // The shadows follow the column's own scroll, only where the browser can (elsewhere none at all): below
        // while more is below, above while it is scrolled down, both between; the column's own, so no card covers it.
        const supports = shared.slice(shared.indexOf('@supports (animation-timeline: scroll()) {'));
        expect(supports.slice(0, supports.indexOf('\n}\n'))).toMatch(/\.kv-side,\s*\.kv-scrolls \{\s*animation: kv-more auto linear both;\s*animation-timeline: scroll\(self\);\s*animation-range: 0 calc\(100% \+ 0\.5px\);/);
        // Its range ends past the last scroll position, so a column scrolled to the very bottom is not "finished": a finished
        // animation keeps its last frame (the top's shadow) when the column's content then shrinks and it stops scrolling.
        // How far past is rounded differently by each Chrome (0.05px worked in 156, in 159 it was rounded away and the shadow
        // stayed: T25's fix failed), so the margin is well clear of rounding (T29) and the keyframes do not need the bottom to
        // land on 100%: "above only" holds from 97% to 100%, the lower shadow only below it, both between.
        const extra = /animation-range: 0 calc\(100% \+ (\d*\.?\d+)px\);/.exec(supports);
        expect(extra && Number(extra[1]) >= 0.5).toBe(true);
        const frames = shared.slice(shared.indexOf('@keyframes kv-more {'));
        expect(frames.slice(0, frames.indexOf('\n}\n'))).toMatch(/0% \{\s*box-shadow: var\(--kv-shadow-more-above-none\), var\(--kv-shadow-more-below\);\s*\}\s*1%,\s*95% \{\s*box-shadow: var\(--kv-shadow-more-above\), var\(--kv-shadow-more-below\);\s*\}\s*97%,\s*100% \{\s*box-shadow: var\(--kv-shadow-more-above\), var\(--kv-shadow-more-below-none\);\s*\}/);
        expect(shared).toMatch(/--kv-shadow-more-above-none: 0 -10px 10px -10px rgba\(43, 42, 39, 0\);/);
        expect(shared).toMatch(/--kv-shadow-more-below-none: 0 10px 10px -10px rgba\(43, 42, 39, 0\);/);
        // The text above can't see a browser. The screen check measures the shadows at the top, middle and bottom of a scrolling
        // side column and after its content shrinks (skills/test/screen-check/screens.mjs, sideShadows), in its own Chrome.
        expect(fs.readFileSync(path.join(__dirname, '..', 'skills', 'test', 'screen-check', 'screens.mjs'), 'utf8')).toMatch(/after its content shrank and it stopped scrolling/);
        expect(shared).toMatch(/--kv-shadow-more-below: 0 10px 10px -10px rgba\(43, 42, 39, 0\.45\);/);
        expect(shared).toMatch(/--kv-shadow-more-above: 0 -10px 10px -10px rgba\(43, 42, 39, 0\.45\);/);
        // Today has no column under its heading card (D207, SHOW-630): the page itself scrolls.
        expect(fs.readFileSync(path.join(lwc, 'kvellHome', 'kvellHome.html'), 'utf8')).not.toMatch(/<aside|rightClass|kv-scrolls/);
    });

    test('SHOW-167 nothing unpins the column or the heading card: not something open, not a tall column', () => {
        for (const file of ['kvellStyles', 'kvellHome', 'kvellSetup']) {
            const css = read(file);
            expect([file, /:has\(\.kv-panel-open\)[^{]*\{\s*position: static;/.test(css), css.includes('data-side')]).toEqual([file, false, false]);
        }
    });

    test('SHOW-167 below 1180px the pinned column holding an open drawer is on the overlay plane with it', () => {
        const shared = read('kvellStyles');
        const narrow = shared.slice(shared.indexOf('@media (max-width: 1179.98px) {'));
        const block = narrow.slice(0, narrow.indexOf('\n}\n'));
        const drawer = block.match(/\.kv-panel\.kv-panel-open \{[^}]*z-index: ([^;]+);/)[1];
        expect(drawer).toBe('var(--kv-layer-drawer)');
        expect(block.match(/\.kv-side:has\(\.kv-panel-open\) \{\s*z-index: ([^;]+);/)[1]).toBe(drawer);
    });

    test('SHOW-167 SHOW-743 every screen with a side panel lays it out with the shared kv-split', () => {
        const pinned = fs.readdirSync(lwc).filter((c) => {
            const file = path.join(lwc, c, `${c}.html`);
            if (!fs.existsSync(file)) return false;
            const html = fs.readFileSync(file, 'utf8');
            return /class="kv-side"|class={rightClass}/.test(html);
        });
        expect(pinned.sort()).toEqual(['kvellLeave', 'kvellMessageWording', 'kvellRoomWeek', 'kvellRooms', 'kvellSchoolYear', 'kvellSetup', 'kvellTeacherWeek', 'kvellTeachers', 'kvellToSend']);
        // In its template, or (Setup's Messages, split only while a wording is open) in the class its code gives.
        const split = (c) => /class="[^"]*\bkv-split\b/.test(fs.readFileSync(path.join(lwc, c, `${c}.html`), 'utf8')) || /'[^']*\bkv-split\b/.test(readSource(path.join(lwc, c, `${c}.ts`)));
        for (const c of pinned) {
            expect([c, split(c)]).toEqual([c, true]);
        }
    });
});

// SHOW-172: on a phone a row of tabs fills its card's width on one line, each tab an equal share.
describe('SHOW-172 the tabs on a phone', () => {
    test('SHOW-172 one line, as wide as the card, every tab its words\' width and an equal share of the rest, its words centred on one line', () => {
        const shared = fs.readFileSync(SHARED, 'utf8');
        const phone = shared.slice(shared.indexOf('SHOW-172'));
        const block = phone.slice(0, phone.indexOf('\n}\n'));
        // 6px inside the row's edges, more than the focus ring's 5px, so the sideways scroll never cuts it.
        expect(block).toMatch(/\.kv-tabs \{\s*display: flex;\s*flex-wrap: nowrap;\s*justify-self: stretch;\s*overflow-x: auto;\s*padding: calc\(1\.5 \* var\(--kv-space-1\)\);/);
        expect(fs.readFileSync(path.join(lwc, 'kvellStyles', 'kvellStyles.css'), 'utf8')).toMatch(/--kv-focus-ring: 0 0 0 2px var\(--kv-white\), 0 0 0 5px /);
        expect(block).toMatch(/\.kv-tab \{\s*flex: 1 0 auto;\s*justify-content: center;\s*padding: var\(--kv-space-2\);\s*white-space: nowrap;\s*\}/);
        // Words a step smaller only in a row that is a card alone (Time off's, To send's); Coverage's view switch, in no card on a phone, keeps full size.
        expect(block).toMatch(/\.kv-card > \.kv-tabs > \.kv-tab \{\s*font-size: var\(--kv-text-sm\);\s*\}/);
        expect(fs.readFileSync(path.join(lwc, 'kvellApp', 'kvellApp.html'), 'utf8')).toContain('<div lwc:if={showToolbar} class="view-bar">');
        for (const c of ['kvellLeave', 'kvellToSend']) {
            expect([c, /<div class="kv-card kv-surface views-card" data-surface="RecordList" data-queue=\{queueTabs\}>\s*(<!--[^]*?-->\s*)*<div class="kv-tabs"/.test(fs.readFileSync(path.join(lwc, c, `${c}.html`), 'utf8'))]).toEqual([c, true]);
        }
        // Inside the phone's own block (below 600px), never wider.
        const before = shared.slice(0, shared.indexOf('SHOW-172'));
        expect(before.lastIndexOf('@media (max-width: 599.98px) {')).toBeGreaterThan(before.lastIndexOf('\n}\n'));
    });
});

describe('ROOMS-740 TEACH-660 the shared fold heading (D224)', () => {
    test('ROOMS-740 TEACH-660 a section title with its own arrow, right while folded and down while open, a thumb\'s size on a phone (SHOW-71)', () => {
        const shared = fs.readFileSync(SHARED, 'utf8');
        // The teacher's card (TEACH-660): every fold heading the shared one, never the blue link; held open, the plain title.
        // Six: Week, Schedule, Contact, Role, "Also works in another department" (SHOW-851) and "Erase this person" (TEACH-668).
        const card = fs.readFileSync(path.join(lwc, 'kvellTeacherCard', 'kvellTeacherCard.html'), 'utf8');
        expect([card.match(/<button class="kv-fold-head kv-focus"/g)?.length, card.includes('kv-link_forward'), card.match(/<h3 lwc:if=\{view\.folds\.\w+\.held\} class="kv-fold-title" data-fold-held=/g)?.length])
            .toEqual([6, false, 3]);
        expect(shared).toMatch(/\.kv-fold-head \{[^}]*color: var\(--kv-ink\);[^}]*\}/);
        expect(shared).toMatch(/\.kv-fold-head::after \{\s*content: '\\203A';\s*content: '\\203A' \/ '';/);
        expect(shared).toMatch(/\.kv-fold-head\[aria-expanded='true'\]::after \{\s*transform: rotate\(90deg\);\s*\}/);
        const phone = shared.slice(shared.indexOf('@media (max-width: 599.98px) {\n    .kv-button,'));
        expect(phone.slice(0, phone.indexOf('min-height: var(--kv-target-touch);'))).toContain('.kv-fold-head,');
    });
});

describe('SHOW-764 SHOW-765 one size for a day mark, one gap between fields side by side, each from one token', () => {
    const shared = fs.readFileSync(SHARED, 'utf8');
    const html = (c) => fs.readFileSync(path.join(lwc, c, `${c}.html`), 'utf8');
    const rule = (sel) => new RegExp(`\\n${sel.replace(/[.]/g, '\\.')} \\{([^}]*)\\}`).exec(shared)?.[1] ?? '';
    test('SHOW-764 every day mark takes its width from --kv-day-mark, with no padding to make it as wide as its words', () => {
        expect(shared).toMatch(/\n {4}--kv-day-mark: [^;]+;/);
        expect(rule('.day-mark')).toMatch(/\bwidth: var\(--kv-day-mark\);/);
        expect(rule('.day-mark')).not.toMatch(/min-width|padding: 0 var/);
        // Only the board's small marks set a width of their own: sharing the card's (kvellUsualRooms).
        const local = sourceFiles.filter((f) => !f.endsWith('kvellStyles.css') && /\.day-mark[\w-]* \{[^}]*\bwidth:/.test(fs.readFileSync(f, 'utf8')));
        expect(local.map((f) => path.basename(f))).toEqual(['kvellUsualRooms.css']);
    });
    test('SHOW-765 the pair and Setup\'s grid of fields put --kv-gap-fields between fields side by side, and Setup\'s times are a pair', () => {
        expect(shared).toMatch(/\n {4}--kv-gap-fields: var\(--kv-space-\d\);/);
        expect(shared).toMatch(/\n {4}--kv-pair-col: [\d.]+rem;/);
        expect(rule('.kv-pair')).toMatch(/--kv-time-box: none;[\s\S]*grid-template-columns: repeat\(2, minmax\(0, var\(--kv-pair-col\)\)\);[\s\S]*justify-content: start;[\s\S]*gap: var\(--kv-gap-fields\);/);
        expect(fs.readFileSync(path.join(lwc, 'kvellTimeField', 'kvellTimeField.css'), 'utf8')).toMatch(/\.time \{[^}]*max-width: var\(--kv-time-box, var\(--kv-field-short\)\);/);
        // The one pair that follows its form's columns instead: a teacher's block's Start and End (subgrid).
        expect(fs.readFileSync(path.join(lwc, 'kvellTeacherCard', 'kvellTeacherCard.css'), 'utf8')).toMatch(/\.block-times \{[^}]*grid-template-columns: subgrid;/);
        expect(fs.readFileSync(path.join(lwc, 'kvellSetup', 'kvellSetup.css'), 'utf8')).toMatch(/\.fields \{[^}]*gap: var\(--kv-space-4\) var\(--kv-gap-fields\);/);
        for (const c of ['kvellSetup', 'kvellFirstSetup']) {
            expect([c, /<div class="kv-pair[^"]*">\s*(<!--[^>]*-->\s*)?<c-kvell-time-field[^>]*data-field="openTime"[^>]*><\/c-kvell-time-field>\s*<c-kvell-time-field[^>]*data-field="closeTime"/.test(html(c))]).toEqual([c, true]);
        }
    });
});

test('Board dates and Setup labels extend their hit areas without resizing the controls or print layout', () => {
    const shared = fs.readFileSync(SHARED, 'utf8');
    expect(shared).toContain('--kv-target: 24px;');
    expect(shared).toContain('--kv-target-touch: 44px;');
    const screen = shared.match(/@media screen \{\s*\.kv-board-date \.date-button,\s*\.setup \.kv-check \{([^}]*)\}\s*\.kv-board-date \.date-button::after,\s*\.setup \.kv-check::after \{([^}]*)\}/);
    expect(screen).not.toBeNull();
    expect(screen[1]).toContain('position: relative;');
    expect(screen[1]).not.toContain('height:');
    expect(screen[2]).toContain("content: '';");
    expect(screen[2]).toContain('position: absolute;');
    expect(screen[2]).toContain('inset-inline: 0;');
    expect(screen[2]).toContain('inset-block: min(0px, calc((100% - var(--kv-target)) / 2));');
    expect(shared).toMatch(/@media screen and \(max-width: 599\.98px\) \{\s*\.kv-board-date \.date-button::after \{\s*inset-block: min\(0px, calc\(\(100% - var\(--kv-target-touch\)\) \/ 2\)\);/);
    expect(shared).not.toMatch(/\n\.(?:date-button|kv-check) \{[^}]*min-height:/);
});

describe('SHOW-71 a day mark is a thumb\'s size on a phone', () => {
    test('SHOW-71 SHOW-762 ROOMS-717 a day mark that is a button is at least 44px tall below 600px, and only there', () => {
        const shared = fs.readFileSync(SHARED, 'utf8');
        // Wider than a phone, the board's and Setup's size: one width from one token (SHOW-764), never as wide as its words.
        expect(shared).toMatch(/\n\.day-mark \{[^}]*width: var\(--kv-day-mark\);[^}]*min-height: var\(--kv-control\);/);
        const phone = /@media \(max-width: 599\.98px\) \{\s*button\.day-mark \{([^}]*)\}\s*\}/.exec(shared);
        expect(phone).not.toBeNull();
        expect(phone[1]).toMatch(/min-height: var\(--kv-target-touch\);/);
        expect(shared).toMatch(/--kv-target-touch: 44px;/);
    });
});

/**
 * D239: one spacing rule. The frame's padding is the one margin of the top bar and of every screen under it; no
 * screen sets an outer padding or margin of its own, so the bar's left edge and the first card's are one place.
 * The screen check measures it in the browser on every screen (skills/test/screen-check, LINE_UP).
 */
describe('SHOW-763 one spacing rule: the frame sets the margin of the top bar and the screen under it', () => {
    const frameCss = fs.readFileSync(path.join(lwc, 'kvellApp', 'kvellApp.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const frameHtml = fs.readFileSync(path.join(lwc, 'kvellApp', 'kvellApp.html'), 'utf8');
    const shared = fs.readFileSync(SHARED, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const dirOf = (tag) => tag.slice(2).replace(/-([a-z])/g, (m, c) => c.toUpperCase());
    // The screens the frame shows under its top bar: each host carries the frame's `page` class.
    const pages = [...frameHtml.matchAll(/<(c-kvell-[a-z-]+)\b[^>]*?\bclass="([^"]*)"/g)].filter((m) => m[2].split(/\s+/).includes('page')).map((m) => dirOf(m[1]));

    /** The declarations of every rule whose selector list holds exactly `.name`, in any media query. */
    const rulesFor = (css, name) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
        .filter((m) => m[1].split(',').map((s) => s.trim()).includes(`.${name}`)).map((m) => m[2]);
    // A padding or margin set to anything but nothing.
    const outer = { test: (rule) => [...rule.matchAll(/(?:^|[;\s])(?:padding|margin)(?:-[a-z]+)?\s*:\s*([^;]+)/g)].some((m) => !/^0(\s+0)*$/.test(m[1].trim())) };

    /** The classes on a template's outermost elements (inside its root, and inside a template at that level). */
    function rootClasses(dir) {
        /* global document */
        const holder = document.createElement('div');
        holder.innerHTML = fs.readFileSync(path.join(lwc, dir, `${dir}.html`), 'utf8');
        const js = readSource(path.join(lwc, dir, `${dir}.ts`));
        const outermost = (parent) => [...parent.children].flatMap((e) => (e.localName === 'template' ? outermost(e.content) : [e]));
        const found = [];
        for (const e of outermost(holder.querySelector('template').content)) {
            const value = e.getAttribute('class') ?? '';
            const bound = /^\{(\w+)\}$/.exec(value);
            if (!bound) found.push(...value.split(/\s+/).filter(Boolean));
            // A class worked out in code (`get screenClass()`): the words its strings start with.
            const getter = bound && new RegExp(`get ${bound[1]}\\(\\)\\s*\\{([\\s\\S]*?)\\n    \\}`).exec(js);
            for (const words of getter ? getter[1].matchAll(/[`'"]([a-z][a-z -]*)/g) : []) found.push(...words[1].trim().split(/\s+/));
        }
        return [...new Set(found)];
    }

    test('SHOW-763 the frame holds the one margin, in tokens: the bar and every screen start one space from the list of screens', () => {
        expect(frameCss).toMatch(/\.app \{[^}]*column-gap: var\(--kv-space-4\);[^}]*padding: var\(--kv-space-4\);/);
        expect(frameCss).toMatch(/\.screen-head \{\s*padding: var\(--kv-space-4\) 0 0;\s*\}/);
        expect(frameCss).toMatch(/\.page \{[^}]*padding: var\(--kv-space-4\) 0;/);
        // On a phone the same one space at each side; only the top bar reaches past it, edge to edge.
        const phone = /@media \(max-width: 599\.98px\) \{([\s\S]*?)\n\}/.exec(frameCss)[1];
        expect(phone).toMatch(/\.app \{\s*padding-top: 0;/);
        expect(phone).toMatch(/\.toolbar \{[^}]*margin: 0 calc\(-1 \* var\(--kv-space-4\)\);\s*padding: var\(--kv-space-2\) var\(--kv-space-4\);/);
        // Nothing narrower changes the frame's side space either (on paper there is none).
        for (const rule of rulesFor(frameCss, 'app')) {
            for (const m of rule.matchAll(/padding(?:-left|-right|-inline)?\s*:\s*([^;]+);/g)) expect(['var(--kv-space-4)', '0']).toContain(m[1].trim());
        }
    });

    test('SHOW-763 every screen under the top bar is one of the frame\'s pages, and the frame\'s own rows keep to its edges', () => {
        expect(pages.sort()).toEqual(['kvellCalendar', 'kvellDailyView', 'kvellHome', 'kvellLeave', 'kvellMove', 'kvellOverview', 'kvellPeople', 'kvellRoomWeek', 'kvellRooms',
            'kvellSchoolYear', 'kvellSetup', 'kvellTeacherWeek', 'kvellTeachers', 'kvellToSend']);
        // Between the bar and the screen: the title row, the row under it, the offers after a cover and the way on from
        // This week, none with a side space of its own; and the saved line's notice and the loading notice, cards whose
        // padding is inside them, with no side margin.
        // The phone's top bar reaches past the frame's space to the window's edges, its words back inside it (above).
        const base = frameCss.replace(/@media \(max-width: 599\.98px\) \{[\s\S]*?\n\}/, '');
        for (const [name, card] of [['toolbar', false], ['view-bar', false], ['day-status-row', false], ['home-ways', false], ['leave-status', true], ['loading', true]]) {
            expect([name, rulesFor(base, name).length > 0]).toEqual([name, true]);
            for (const rule of rulesFor(base, name)) {
                const padding = !card && /(?:^|[;\s])padding:\s*([^;]+);/.exec(rule);
                const margin = /(?:^|[;\s])margin:\s*([^;]+);/.exec(rule);
                for (const box of [padding, margin].filter(Boolean)) {
                    const parts = box[1].trim().split(/\s+(?![^(]*\))/);
                    const left = parts[[0, 1, 1, 3][parts.length - 1]];
                    expect([name, box[0].trim(), left]).toEqual([name, box[0].trim(), '0']);
                }
                expect([name, rule]).not.toEqual([name, expect.stringMatching(/(?:padding|margin)-(?:left|inline)/)]);
            }
        }
    });

    test('SHOW-763 no screen sets its own outer padding or margin: its outermost elements take the frame\'s column as it is', () => {
        const set = [];
        for (const dir of pages) {
            const own = fs.readFileSync(path.join(lwc, dir, `${dir}.css`), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
            const classes = rootClasses(dir);
            expect([dir, classes.length > 0]).toEqual([dir, true]);
            for (const name of classes) {
                for (const rule of [...rulesFor(own, name), ...rulesFor(shared, name)]) {
                    if (outer.test(rule)) set.push(`${dir}: .${name} { ${rule.trim().replace(/\s+/g, ' ')} }`);
                }
            }
        }
        expect(set).toEqual([]);
    });

    test('SHOW-763 the check finds a screen that pads itself', () => {
        expect(outer.test('display: grid; padding: var(--kv-space-4);')).toBe(true);
        expect(outer.test('gap: var(--kv-space-4); margin-left: var(--kv-space-3);')).toBe(true);
        expect(outer.test('display: grid; gap: var(--kv-space-4);')).toBe(false);
        expect(outer.test('display: block; padding: 0;')).toBe(false);
        expect(rulesFor('.home { padding: 1px; }\n@media (x) { .home, .other { margin: 0; } }', 'home')).toHaveLength(2);
    });
});

describe('SHOW-782 This week\'s polish comes from shared pieces, never a copy in the screen (D277, D285, D290)', () => {
    const read = (...parts) => fs.readFileSync(path.join(lwc, ...parts), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const shared = read('kvellStyles', 'kvellStyles.css');
    const home = read('kvellHome', 'kvellHome.css');
    const homeHtml = fs.readFileSync(path.join(lwc, 'kvellHome', 'kvellHome.html'), 'utf8');

    test('SHOW-782 a count\'s big number, today\'s name, the problem words and a choices\' label are shared classes, defined once in the shared file', () => {
        for (const name of ['kv-figure', 'kv-figure_problem', 'kv-today-name', 'kv-problem-words', 'kv-choice-label']) {
            expect([name, shared.split(new RegExp(`\\.${name} \\{`)).length - 1]).toEqual([name, 1]);
            // No other style file draws it again.
            for (const file of cssFiles.filter((f) => f !== SHARED)) {
                expect([name, path.basename(file), new RegExp(`\\.${name}(?![\\w-])`).test(fs.readFileSync(file, 'utf8'))]).toEqual([name, path.basename(file), false]);
            }
        }
        // The big number's size is a token on the type scale, not a multiple written in a screen.
        expect(shared).toMatch(/--kv-text-display: calc\(1\.5 \* var\(--kv-text-lg\)\);/);
        expect(shared).toMatch(/\.kv-figure \{[^}]*font-size: var\(--kv-text-display\);[^}]*color: var\(--kv-ink\);/);
    });

    test('SHOW-782 Coverage\'s week and This week mark today with the same class, no pill on a week of days', () => {
        const calendar = readSource(path.join(lwc, 'kvellCalendar', 'kvellCalendar.ts'));
        const round = readSource(path.join(lwc, 'kvellRoundUp', 'kvellRoundUp.ts'));
        expect(calendar).toMatch(/kv-today-name/);
        expect(round).toMatch(/kv-today-name/);
        expect(homeHtml).not.toMatch(/kv-today"/);
        expect(home).not.toMatch(/kv-today|today-name|name_today/);
    });

    test('SHOW-782 This week\'s counts, days and plan label take their look from shared pieces only', () => {
        // The counts: no number size, weight or colour of its own, no hover lift of its own.
        expect(home).not.toMatch(/\.num\b|calc\(2 \* var\(--kv-text-lg\)\)|\.tile_count:hover/);
        // A day's "3 under" is the shared problem words, its quiet words the shared muted; Today's plan label is the shared choices' label.
        expect(readSource(path.join(lwc, 'kvellRoundUp', 'kvellRoundUp.ts'))).toMatch(/'kv-problem-words'/);
        expect(homeHtml).toMatch(/class="kv-choice-label"/);
        expect(home).not.toMatch(/\.plan-name|\.room-earlier|\.day-fact[^{]*kv-blue/);
    });

    test('SHOW-782 D357 the day, later openings and weekly counts use shared spacing and flexible rows', () => {
        expect(shared).toMatch(/\.home \{[^}]*gap: var\(--kv-space-5\);/);
        expect(shared).toMatch(/\.home \.week-actions \{[^}]*grid-template-columns: minmax\(0, 2fr\) minmax\(0, 1fr\);[^}]*gap: var\(--kv-space-5\);/);
        expect(shared).toMatch(/\.home \.room, \.home \.tile \{[^}]*column-gap: var\(--kv-space-4\);[^}]*overflow-wrap: anywhere;/);
        expect(shared).toMatch(/\.home \.later \.room \{[^}]*minmax\(0, 1fr\)/);
    });
});

describe('SHOW-784 a day of This week never cuts off its words, at any width (SHOW-641, D277)', () => {
    const strip = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');
    const rulesFor = (css, pattern) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => pattern.test(m[1])).map((m) => m[2]);

    test('SHOW-784 no style of a day, its name or its words clips, hides overflow, ellipsizes or forbids wrapping, in This week\'s days or Coverage\'s', () => {
        for (const file of ['kvellHome', 'kvellCalendar']) {
            const css = strip(fs.readFileSync(path.join(lwc, file, `${file}.css`), 'utf8'));
            const pattern = /(^|[\s,>])\.(day|day-head|day-name|day-fact|day-slot|day-summary|days)\b/;
            const bodies = rulesFor(css, pattern);
            if (file === 'kvellHome') bodies.push(...rulesFor(strip(fs.readFileSync(SHARED, 'utf8')), /\.home\s+\.day(s|\b)/));
            for (const body of bodies) {
                // Coverage's Week lines each fact on a line of its own and names its own rules (calendar); This week's never forbid wrapping.
                expect([file, body, /overflow(-x)?:\s*(hidden|clip)|text-overflow/.test(body) || (file === 'kvellHome' && /white-space:\s*nowrap/.test(body))]).toEqual([file, body, false]);
            }
        }
    });

    test('SHOW-784 D357 days retain a touch target, wrap their words and scroll within the strip', () => {
        const shared = strip(fs.readFileSync(SHARED, 'utf8'));
        expect(shared).toMatch(/\.home \.days \{[^}]*display: flex;[^}]*overflow-x: auto;/);
        expect(shared).toMatch(/\.home \.day-slot \{[^}]*flex: 1 0 var\(--kv-target-touch\);/);
        expect(shared).toMatch(/\.home \.day \{[^}]*overflow-wrap: anywhere;/);
        expect(shared).toMatch(/\.home \.day \{[^}]*min-width: 0;/);
    });
});

// D277, the small shared pieces (token cleanup 2): staffing dots, today among a month's numbers, a popover under its field,
// a message's text, and the guards that stop a screen from building any of them, or the look they replaced, again.
describe('SHOW-781 D277 small shared pieces and the guards that keep screens from copying a look', () => {
    const shared = fs.readFileSync(SHARED, 'utf8');
    const screens = cssFiles.filter((f) => f !== SHARED);
    const screenDirs = fs.readdirSync(lwc).filter((d) => d !== 'kvellStyles');
    // Every rule of a screen's CSS: [file, selector (an @import line taken off), body].
    const rulesOf = (file) => [...strip(fs.readFileSync(file, 'utf8')).matchAll(/([^{}]+)\{([^{}]*)\}/g)]
        .map((m) => [path.basename(file), m[1].replace(/@import[^;]*;/g, '').trim().replace(/\s+/g, ' '), m[2]]);
    const definedOnce = (name) => shared.split(new RegExp(`\\.${name} \\{`)).length - 1;
    const sourcesOf = (dir) => fs.readdirSync(path.join(lwc, dir)).filter((f) => /\.(html|js|ts|css)$/.test(f)).map((f) => [f, fs.readFileSync(path.join(lwc, dir, f), 'utf8')]);

    test('SHOW-781 staffing dots, today among a month\'s numbers, a popover under its field and a message\'s text are each defined once, in the shared file, and no screen draws them again', () => {
        for (const name of ['kv-dots', 'kv-dot', 'kv-dot_there', 'kv-message-text', 'kv-popover_below']) expect([name, definedOnce(name)]).toEqual([name, 1]);
        expect(shared.split(':is(button, td, div, span).kv-today-number {').length - 1).toBe(1);
        // The names screens used before (and the by-hand today class) stay gone: a rule or a class in a screen's own files.
        const OLD = /\.(?:dots?|dot_there|is-today|day_today|preview-text|text-block)(?![\w-])/;
        for (const dir of screenDirs) {
            for (const [file, text] of sourcesOf(dir).filter(([f]) => f.endsWith('.css'))) {
                // Usual rooms and the room pop-up keep `.dots` only to place the shared kv-dots (a margin), never to draw it.
                const bad = rulesOf(path.join(lwc, dir, file)).filter(([, sel, body]) => OLD.test(sel) && !(/^\.dots$/.test(sel) && /^\s*margin-left: var\(--kv-space-2\);\s*$/.test(body))).map(([, sel]) => sel);
                expect([file, bad]).toEqual([file, []]);
                expect(text).not.toMatch(/\.day\.chosen/);
            }
            for (const [file, text] of sourcesOf(dir).filter(([f]) => /\.(html|js|ts)$/.test(f))) {
                expect([file, /class="[^"]*(?<![\w-])dots?(?![\w-])[^"]*"|className[^\n]*['"`]dot['"`]|(?<![\w-])dot_there|\bis-today\b|day_today|preview-text|text-block(?!_short)/.test(text.replace(/kv-dots dots\b/g, 'kv-dots'))]).toEqual([file, false]);
            }
        }
        // The pieces keep their look: a ring of 8px, filled when there; a bold blue number; the body font with its line breaks kept.
        expect(shared).toMatch(/\.kv-dot \{[^}]*width: var\(--kv-space-2\);[^}]*border-radius: 50%;[^}]*box-shadow: inset 0 0 0 2px var\(--kv-blue-deep\);/);
        expect(shared).toMatch(/\.kv-dot_there \{\s*background: var\(--kv-blue-deep\);/);
        expect(shared).toMatch(/\.kv-message-text \{[^}]*font: inherit;[^}]*white-space: pre-wrap;[^}]*overflow-wrap: anywhere;/);
    });

    test('SHOW-781 a popover that opens under its field takes kv-popover_below for its place; a screen never writes position, top and the layer again', () => {
        const below = shared.match(/\.kv-popover_below \{([^}]*)\}/)[1];
        expect([/position: absolute;/, /top: calc\(100% \+ var\(--kv-space-1\)\);/, /left: 0;/, /z-index: var\(--kv-layer-popover\);/].map((r) => r.test(below))).toEqual([true, true, true, true]);
        // A rule with the popover's place written out by hand (absolute, one space below the parent, on the popover layer) is a copy.
        const copies = screens.flatMap((file) => rulesOf(file)
            .filter(([, , body]) => /position: absolute;/.test(body) && /top: calc\(100% \+ var\(--kv-space-1\)\)/.test(body) && /z-index: var\(--kv-layer-popover\)/.test(body))
            .map(([f, sel]) => `${f} ${sel}`));
        expect(copies).toEqual([]);
        // The four that are popovers use it (the screens' templates and what they build).
        for (const [dir, cls] of [['kvellApp', 'kv-location-list'], ['kvellHeading', 'kv-location-list'], ['kvellTeacherPicker', 'options'], ['kvellSearch', 'popup']]) {
            const html = fs.readFileSync(path.join(lwc, dir, `${dir}.html`), 'utf8');
            expect([dir, new RegExp(`class="${cls}[^"]*kv-popover_below`).test(html)]).toEqual([dir, true]);
        }
    });

    test('SHOW-781 the chosen shade (blue-50) is the chosen look: a screen rule that uses it without kv-selected is one of the named leftovers, never a new copy', () => {
        // Each is a mark that is not "chosen" (a nap, a missing row, a pending card, a special day) or a drag's drop target and preview,
        // which the drag kit and the shade review (B1) will name; a new rule using the chosen shade is a decision, so it is added here by hand.
        const LEFT = ['kvellCalendarFileDrop.css .replace-over', 'kvellCalendarFileDrop.css .drop_over', 'kvellDailyView.css .nap', 'kvellFirstSetup.css .pic-door',
            'kvellFirstSetup.css .room-row_missing, .place-row_missing', 'kvellFirstSetup.css .drop_over', 'kvellRoomPopup.css .gap_over', 'kvellRoomPopup.css .nap', 'kvellRoomPopup.css .card_picked',
            'kvellSchoolYear.css .day_rooms, .day_early, .day_late', 'kvellTeacherWeek.css .seg.seg_preview', 'kvellUsualRooms.css .column_over', 'kvellUsualRooms.css .card_pending', 'kvellUsualRooms.css .card_found'];
        const uses = screens.flatMap((file) => rulesOf(file).filter(([, , body]) => /var\(--kv-blue-50\)/.test(body)).map(([f, sel]) => `${f} ${sel}`));
        // A rule on kv-selected itself only changes how the chosen one is placed on its own base; it is the shared look.
        expect(uses.filter((u) => !/\.kv-selected/.test(u) && !LEFT.includes(u))).toEqual([]);
    });

    test('SHOW-781 a size built as a large multiple of one spacing token is a named size, not a hidden one (two others stay until named; the dialog\'s widths are tokens)', () => {
        const LEFT = ['kvellRoomPopup.css .gap min-width', 'kvellRoomPopup.css .people min-height'];
        const big = screens.flatMap((file) => rulesOf(file).flatMap(([f, sel, body]) => [...body.matchAll(/(width|height|min-width|max-width|min-height|max-height|grid-template-columns|grid-template-rows|flex-basis)\s*:\s*([^;]*)/g)]
            // 5 times a spacing token or more (a small step is fine), either way round.
            .filter((m) => /(?<![\w.])(?:[5-9]|\d{2,})(?:\.\d+)? \* var\(--kv-space-\d\)|var\(--kv-space-\d\) \* (?:[5-9]|\d{2,})\b/.test(m[2]))
            .map((m) => `${f} ${sel} ${m[1]}`)));
        expect(big.filter((b) => !LEFT.includes(b))).toEqual([]);
    });

    test('SHOW-781 a new colour is never made with color-mix in a screen: only the shared file mixes them (First setup\'s two stay until named)', () => {
        const LEFT = ['kvellFirstSetup.css .opening-box', 'kvellFirstSetup.css .drop'];
        const mixes = [...screens, path.join(__dirname, '..', 'core/build/page.css')].flatMap((file) => rulesOf(file).filter(([, , body]) => /color-mix\(/.test(body)).map(([f, sel]) => `${f} ${sel}`));
        expect(mixes.filter((m) => !LEFT.includes(m))).toEqual([]);
    });

    test('SHOW-781 no screen lifts a card on hover by its own class, whether the card is built in the template or in code', () => {
        for (const dir of screenDirs) {
            const sources = sourcesOf(dir);
            const own = sources.find(([f]) => f === `${dir}.css`);
            if (!own) continue;
            // Every class on an element that is a kv-card, in a template or a class string in code.
            const cardClasses = new Set(sources.filter(([f]) => !f.endsWith('.css')).flatMap(([, text]) => [...text.matchAll(/["'`]([^"'`{}]*\bkv-card\b[^"'`{}]*)["'`]/g)].flatMap((m) => m[1].split(/\s+/))));
            cardClasses.delete('kv-card');
            const lifts = rulesOf(path.join(lwc, dir, own[0])).filter(([, sel, body]) => /:hover/.test(sel) && /--kv-shadow-lift|translateY/.test(body))
                .filter(([, sel]) => [...sel.matchAll(/\.([\w-]+)/g)].some((m) => cardClasses.has(m[1])));
            expect([dir, lifts.map(([, sel]) => sel)]).toEqual([dir, []]);
        }
    });

    test('SHOW-781 the catalogue names every token the shared file declares, and no screen builds an is-* class', () => {
        const skill = fs.readFileSync(path.join(__dirname, '..', 'skills', 'design', 'styling-conventions', 'SKILL.md'), 'utf8');
        const declared = [...shared.matchAll(/^\s*(--kv-[a-z0-9-]+):/gm)].map((m) => m[1]);
        expect([...new Set(declared)].filter((t) => !skill.includes(`\`${t}\``) && !skill.includes(`\`${t},`) && !new RegExp(`\`[^\`]*${t}[^\`]*\``).test(skill))).toEqual([]);
        // The skill's rule: a state is a separate class or an ARIA state, never an is-* name (a stylesheet selector, a template class, a class built in code).
        const isClasses = screenDirs.flatMap((dir) => sourcesOf(dir).filter(([f]) => !/test/.test(f))
            .filter(([, text]) => /\.is-[a-z]|class="[^"]*\bis-[a-z]|className[^\n]*\bis-[a-z]|['"`] is-[a-z]/.test(text)).map(([f]) => f));
        expect(isClasses).toEqual([]);
    });

    test('SHOW-781 a line icon drawn in CSS has the one stroke --kv-icon-stroke (the two icons that keep 1.7 and 1.9 stay until Greg decides)', () => {
        expect(shared).toMatch(/--kv-icon-stroke: 1\.5;/);
        const own = screens.flatMap((file) => [...strip(fs.readFileSync(file, 'utf8')).matchAll(/stroke-width\s*:\s*([^;}]*)/g)].map((m) => `${path.basename(file)} ${m[1].trim()}`));
        expect(own.filter((o) => o !== 'kvellFirstSetup.css 1.9' && !/ var\(--kv-icon-stroke\)$/.test(o))).toEqual([]);
        // The ones drawn in a template are the menu's and the location mark's 1.7, and no other number.
        const inline = screenDirs.flatMap((dir) => sourcesOf(dir).filter(([f]) => f.endsWith('.html')).flatMap(([f, text]) => [...text.matchAll(/stroke-width="([\d.]+)"/g)].map((m) => `${f} ${m[1]}`)));
        expect([...new Set(inline)].sort()).toEqual(['kvellApp.html 1.7', 'kvellHeading.html 1.7']);
    });

    test('SHOW-781 a rule body of five or more declarations is not copied across three screens\' files: the next copy of a look goes into the shared file', () => {
        // (Smaller repeats, like a flex row or a scrim, are left to review: at four or fewer declarations the same body is often just the same layout.)
        const groups = new Map();
        for (const file of screens) {
            for (const [f, sel, body] of rulesOf(file)) {
                const decls = body.split(';').map((d) => d.trim()).filter(Boolean);
                if (decls.length < 5) continue;
                const key = decls.sort().join(';');
                groups.set(key, [...(groups.get(key) ?? []), [f, sel]]);
            }
        }
        const copied = [...groups.values()].filter((rules) => new Set(rules.map(([f]) => f)).size >= 3)
            .map((rules) => rules.map(([f, sel]) => `${f} ${sel}`));
        expect(copied).toEqual([]);
    });

    // Small shared pieces, second guard pass (D277): the copies the name-based checks above cannot see.
    test('SHOW-781 a screen never rebuilds the message text block or the today number under a new name', () => {
        const found = [];
        // Leave's pasted message scrolls in its own box with the page's line height: a leftover until named (not a new copy).
        const LEFT = new Set(['kvellLeave.css .message']);
        for (const file of screens) {
            for (const [f, sel, body] of rulesOf(file)) {
                if (LEFT.has(`${f} ${sel}`)) continue;
                const decls = body.split(';').map((d) => d.trim().replace(/\s+/g, ' ')).filter(Boolean);
                if (decls.includes('white-space: pre-wrap') && decls.includes('overflow-wrap: anywhere')) found.push(`${f} ${sel} (use kv-message-text)`);
                if (decls.length === 2 && decls.includes('font-weight: var(--kv-weight-strong)') && decls.includes('color: var(--kv-blue)')) found.push(`${f} ${sel} (use kv-today-number)`);
            }
        }
        expect(found).toEqual([]);
    });

    test('SHOW-781 a class that takes kv-selected never sets its own background in its base rule without restoring the chosen fill (a later same-weight rule would hide it)', () => {
        const found = [];
        for (const file of screens) {
            const rules = rulesOf(file);
            const bg = (body) => /(?:^|;)\s*background(?:-color)?\s*:/.test(body);
            for (const [f, sel] of rules) {
                const m = sel.match(/^(\.[\w-]+)\.kv-selected$/);
                if (!m) continue;
                const base = rules.filter(([, s, b]) => s === m[1] && bg(b));
                const restored = rules.some(([, s, b]) => s === sel && bg(b));
                if (base.length && !restored) found.push(`${f} ${sel}`);
            }
        }
        expect(found).toEqual([]);
    });
});

// Piece: the month of days (A5, D277). Added as a block of its own.
describe('SHOW-781 D277 the month of days is one component, kvellMonthDays; no screen builds its own copy', () => {
    const strip = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');
    const ONE = 'kvellMonthDays';
    const others = sourceFiles.filter((f) => !f.includes(`${path.sep}${ONE}${path.sep}`) && !f.includes(`${path.sep}__tests__${path.sep}`));

    test('only kvellMonthDays styles the month head, its arrows, the weekday table and a day of a month picker', () => {
        const own = strip(fs.readFileSync(path.join(lwc, ONE, `${ONE}.css`), 'utf8'));
        for (const sel of ['\\.month-head', '\\.month', '\\.step', '\\.days', '\\.days th', '\\.days td', '\\.day', '\\.day\\.kv-selected']) {
            expect([sel, new RegExp(`(^|[\\s}])${sel}\\s*\\{`).test(own)]).toEqual([sel, true]);
        }
        for (const file of others.filter((f) => f.endsWith('.css') && !f.endsWith('kvellStyles.css'))) {
            const css = strip(fs.readFileSync(file, 'utf8'));
            expect([path.basename(file), /\.month-head\b|\.days\s+t[hd]\b/.test(css)]).toEqual([path.basename(file), false]);
        }
    });

    test('no template or script builds a month of days again: the weekday table, the month arrows, or the chosen-day class string', () => {
        for (const file of others.filter((f) => /\.(html|js|ts)$/.test(f))) {
            const text = fs.readFileSync(file, 'utf8');
            expect([path.basename(file), /<table class="days"|class="month-head"|day kv-focus\$\{chosen/.test(text)]).toEqual([path.basename(file), false]);
        }
    });

    test('Coverage\'s date (kvellMonth) and the date field both hold the one component', () => {
        for (const file of ['kvellMonth', 'kvellDateField']) {
            expect([file, /<c-kvell-month-days\b/.test(fs.readFileSync(path.join(lwc, file, `${file}.html`), 'utf8'))]).toEqual([file, true]);
        }
    });
});

// ---- The location picker (A8, D277): one shared piece, kv-location, for the frame and the top bar ----
describe('A8 the location picker is one shared piece, never a copy in a screen', () => {
    const strip = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');
    const shared = strip(fs.readFileSync(SHARED, 'utf8'));
    const PICKER_CLASS = /\.(?:kv-)?location(?:-(?:button|name|mark|list|choice))?(?![\w-])|\.kv-location_\w+/;
    const templates = ['kvellApp', 'kvellHeading'].map((name) => [name, fs.readFileSync(path.join(lwc, name, `${name}.html`), 'utf8')]);

    test('A8 the shared file draws the picker: the button, its name and chevron, the list on a popover, a choice and the chosen one', () => {
        for (const name of ['kv-location', 'kv-location_toolbar', 'kv-location-button', 'kv-location-name', 'kv-location-mark', 'kv-location-list', 'kv-location-choice']) {
            expect([name, new RegExp(`\\.${name}(?![\\w-])[^{]*\\{`).test(shared)]).toEqual([name, true]);
        }
        expect(shared).toMatch(/\.kv-location-choice\.kv-selected \{[^}]*background-color: var\(--kv-blue-50\);/);
    });

    test('A8 no screen styles the picker: no rule names .location, .location-*, .kv-location or a kv-location variant', () => {
        for (const file of cssFiles.filter((f) => f !== SHARED)) {
            const selectors = [...strip(fs.readFileSync(file, 'utf8')).matchAll(/([^{}]+)\{/g)].map((m) => m[1].trim()).filter((sel) => !sel.startsWith('@'));
            expect([path.basename(file), selectors.filter((sel) => PICKER_CLASS.test(sel))]).toEqual([path.basename(file), []]);
        }
        expect(['.location', '.a .location-list', '.heading_bar .location', '.kv-location-choice:hover', '.kv-location_toolbar .x'].map((sel) => PICKER_CLASS.test(sel))).toEqual([true, true, true, true, true]);
        expect(['.head-location', '.toolbar-location', '.locations', '.location-all'].map((sel) => PICKER_CLASS.test(sel))).toEqual([false, false, false, false]);
    });

    test('A8 the frame and the top bar both build the picker from the shared classes, and no template or script names the old local ones', () => {
        for (const [name, html] of templates) {
            expect([name, /class="kv-location[ "]/.test(html), html.includes('kv-location-button'), html.includes('kv-location-list kv-popover')]).toEqual([name, true, true, true]);
        }
        const all = ['kvellApp', 'kvellHeading'].flatMap((name) => ['html', 'ts'].map((ext) => [`${name}.${ext}`, fs.readFileSync(path.join(lwc, name, `${name}.${ext}`), 'utf8')]));
        for (const [file, text] of all) {
            expect([file, /(?<![\w-])location-(?:button|name|mark|list|choice)(?![\w-])/.test(text)]).toEqual([file, false]);
            expect([file, /class="location["\s]/.test(text)]).toEqual([file, false]);
        }
    });
});

// D284 (dialog piece): the one pop-up.
describe('SHOW-1 D277 D284 the pop-up is one shared dialog: kv-scrim, kv-dialog, its head, sub and body', () => {
    const shared = strip(fs.readFileSync(SHARED, 'utf8'));
    const screens = cssFiles.filter((f) => f !== SHARED);
    const html = (c) => fs.readFileSync(path.join(lwc, c, `${c}.html`), 'utf8');
    const PIECES = ['kvellHome', 'kvellRoomPopup', 'kvellEarlyBreaks', 'kvellShiftSwitch'];

    test('no screen builds its own scrim, dialog, head, title, sub or body, or any rule on the dialog or scrim layer', () => {
        const names = /\.(scrim|popup-head|popup-title|popup-sub|popup-body|popup_sheet|popup_list)(?![\w-])/;
        for (const file of screens) {
            const css = strip(fs.readFileSync(file, 'utf8'));
            const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
            expect([path.basename(file), rules.map((r) => r[1].trim()).filter((sel) => names.test(sel))]).toEqual([path.basename(file), []]);
            // Whatever it is called, a rule on the dialog's or the scrim's layer is a copy (the first setup's veil is its own box, SETUP-170).
            const onLayer = rules.filter((r) => /z-index: var\(--kv-layer-(dialog|scrim)\)/.test(r[2])).map((r) => r[1].trim());
            expect([path.basename(file), onLayer]).toEqual([path.basename(file), path.basename(file) === 'kvellFirstSetup.css' ? ['.veil'] : []]);
        }
    });

    test('the four pop-ups are the shared pieces: scrim, dialog, head, a panel title (600) and body', () => {
        for (const c of PIECES) {
            const h = html(c);
            expect([c, /class="kv-scrim"/.test(h), /kv-card kv-surface[^"]* kv-dialog|kv-dialog[^"]* kv-card|class=\{(dialogClass|sheetClass)\}/.test(h), /class="kv-dialog-head"/.test(h), /<h2 [^>]*class="kv-panel-title/.test(h)]).toEqual([c, true, true, true, true]);
            expect([c, /class="[^"]*(?<![\w-])(?:popup|scrim|popup[-_][a-z]+)(?![\w-])/.test(h)]).toEqual([c, false]);
        }
        expect(html('kvellShiftSwitch') + html('kvellEarlyBreaks')).toMatch(/kv-dialog-body/);
    });

    test('the shared dialog keeps clear of the host header, takes its width from a token, and fills the screen at 900px and narrower', () => {
        expect(shared).toMatch(/\.kv-dialog \{[^}]*position: fixed;\s*inset: var\(--kv-host-top, 0px\) 0 0;[^}]*max-width: var\(--kv-dialog-width\);[^}]*max-height: calc\(100vh - var\(--kv-host-top, 0px\) - 2 \* var\(--kv-space-5\)\);/);
        expect(shared).toMatch(/\.kv-dialog_wide \{\s*max-width: var\(--kv-dialog-wide\);/);
        expect(shared).toMatch(/@media \(max-width: 900px\) \{\s*\.kv-dialog \{\s*width: auto;\s*max-width: none;/);
        expect(shared).toMatch(/--kv-dialog-width: calc\(32 \* var\(--kv-space-5\)\);\s*--kv-dialog-wide: calc\(48 \* var\(--kv-space-5\)\);/);
    });

    test('every dialog is one of the two widths: only the wide one is named by a screen, and none sets its own width', () => {
        for (const file of screens) {
            const css = strip(fs.readFileSync(file, 'utf8'));
            expect([path.basename(file), /\.kv-dialog[\w-]*\s*[,{]/.test(css)]).toEqual([path.basename(file), false]);
        }
        for (const c of ['kvellHome', 'kvellRoomPopup']) expect([c, readSource(path.join(lwc, c, `${c}.ts`)).includes('kv-dialog_wide')]).toEqual([c, true]);
    });

    test('the dialog is in the catalogue', () => {
        const dir = path.join(__dirname, '..', 'skills', 'design', 'styling-conventions');
        const skill = fs.readFileSync(path.join(dir, 'SKILL.md'), 'utf8') + fs.readFileSync(path.join(dir, 'dialog.md'), 'utf8');
        expect(fs.readFileSync(path.join(dir, 'SKILL.md'), 'utf8')).toContain('dialog.md');
        for (const name of ['kv-scrim', 'kv-dialog', 'kv-dialog_wide', 'kv-dialog_sheet', 'kv-dialog-head', 'kv-dialog-sub', 'kv-dialog-body', '--kv-dialog-width', '--kv-dialog-wide']) expect([name, skill.includes(name)]).toEqual([name, true]);
    });
});
