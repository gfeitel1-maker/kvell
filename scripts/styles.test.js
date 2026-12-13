/**
 * One look everywhere (D18, D20, D45-D47): only the shared style file may name colours, and it may
 * only use warm grey, white, blue and greys for text and lines.
 */
const fs = require('fs');
const path = require('path');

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
            const app = fs.readFileSync(path.join(__dirname, '..', part, 'app.js'), 'utf8');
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
            .flatMap((dir) => fs.readdirSync(path.join(lwc, dir)).filter((f) => /\.(js|html)$/.test(f)).map((f) => path.join(lwc, dir, f)));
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
        // Classes kept only as hooks for tests and code, with nothing to style.
        const hooks = new Set(['scroller', 'body', 'hour', 'column', 'seg', 'line', 'lines', 'head', 'gutter', 'room-head', 'room-name', 'seg-label', 'nav', 'cover', 'day', 'nav-label', 'print-plan', 'option-text', 'option', 'facts', 'effects']);
        for (const dir of ['kvellApp', 'kvellNav', 'kvellHome', 'kvellCalendar', 'kvellDailyView', 'kvellCoverPanel']) {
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
    .flatMap((dir) => fs.readdirSync(path.join(lwc, dir)).filter((f) => /\.(js|html|css)$/.test(f)).map((f) => path.join(lwc, dir, f)));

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
        const everywhere = sourceFiles.map((f) => fs.readFileSync(f, 'utf8').replace(/^\s*--kv-[a-z0-9-]+:/gm, '')).join('\n');
        expect([...declared].filter((t) => !everywhere.includes(`var(${t}`))).toEqual([]);
    });

    test('spacing, corners and type sizes in a screen\'s styles are tokens, never a raw number', () => {
        // 0, a 1px line and a 2px ring or gap are allowed; 999px is a pill. Paper (the print plan) uses pt.
        const RAW = /(?:^|[;{\s])(padding|margin|gap|row-gap|column-gap|border-radius|font-size)(?:-[a-z]+)?\s*:([^;}]*)/g;
        const bad = (value) => (value.replace(/var\([^)]*\)/g, '').match(/-?\d*\.?\d+(px|rem|em)\b/g) ?? []).filter((n) => !['0px', '1px', '2px', '999px', '-1px', '-2px'].includes(n));
        for (const file of cssFiles.filter((f) => f !== SHARED && !/kvellPrintPlan/.test(f) && !PENDING.rawValues.includes(path.basename(f)))) {
            const raw = [...strip(fs.readFileSync(file, 'utf8')).matchAll(RAW)].filter((m) => bad(m[2]).length).map((m) => `${m[1]}:${m[2].trim()}`);
            expect([path.basename(file), raw]).toEqual([path.basename(file), []]);
        }
        expect(bad(' 9px')).toEqual(['9px']);
        expect(bad(' var(--kv-space-2) 7px')).toEqual(['7px']);
        expect(bad(' 0 calc(-1 * var(--kv-space-4))')).toEqual([]);
    });

    test('no screen keeps its own copy of the tabs, the panel head, the quiet button or the shared layouts', () => {
        // A local rule named for a shared job: the copies that drifted (To send's tabs, Time off's panel head and quiet Remove).
        const copies = /(^|\n)\s*\.(tabs?|panel-(?:head|title|name|kind)|quiet|kv-(?:split|list-head|group-head|count|actions|pair|box|ask|fieldset|notice|nowrap|popover))[\s,{:.]/;
        for (const file of cssFiles.filter((f) => f !== SHARED && !PENDING.copies.includes(path.basename(f)))) {
            expect([path.basename(file), copies.exec(strip(fs.readFileSync(file, 'utf8')))?.[2] ?? null]).toEqual([path.basename(file), null]);
        }
        // A grid's column list is reset by the shared kv-grid; a screen's own reset is a copy.
        for (const file of cssFiles.filter((f) => f !== SHARED && !PENDING.listResets.includes(path.basename(f)))) {
            expect([path.basename(file), /(^|\n)\s*\.column\s*\{[^}]*list-style/.test(strip(fs.readFileSync(file, 'utf8')))]).toEqual([path.basename(file), false]);
        }
        expect(copies.test('\n.tabs {')).toBe(true);
        expect(copies.test('\n.panel-head .kv-panel-close {')).toBe(true);
        expect(copies.test('\n.panel {')).toBe(false);
    });

    test('every tab is the shared kv-tab, chosen by aria-selected and never by kv-selected', () => {
        for (const dir of fs.readdirSync(lwc)) {
            const files = fs.readdirSync(path.join(lwc, dir));
            const html = files.filter((f) => f.endsWith('.html')).map((f) => fs.readFileSync(path.join(lwc, dir, f), 'utf8')).join('\n');
            const js = files.filter((f) => f.endsWith('.js')).map((f) => fs.readFileSync(path.join(lwc, dir, f), 'utf8')).join('\n');
            for (const tag of html.match(/<[^>]*role="tab"[^>]*>/g) ?? []) {
                const literal = /class="([^"]*)"/.exec(tag)?.[1];
                // A class from code: the tab's className in the same component is kv-tab.
                const ok = literal ? /\bkv-tab\b/.test(literal) : /className: '[^']*\bkv-tab\b/.test(js);
                expect([dir, tag.slice(0, 50), ok]).toEqual([dir, tag.slice(0, 50), true]);
            }
            expect([dir, /className: [`'][^`']*\bkv-tab\b[^`']*kv-selected/.test(js)]).toEqual([dir, false]);
        }
    });

    test('every card is a working surface (kv-surface) and no card sits inside another', () => {
        for (const file of htmlFiles.filter((f) => !PENDING.bareCards.includes(path.basename(f)))) {
            const html = fs.readFileSync(file, 'utf8');
            const bare = [...html.matchAll(/class="([^"]*\bkv-card\b[^"]*)"/g)].map((m) => m[1]).filter((c) => !/\bkv-surface\b/.test(c));
            expect([path.basename(file), bare]).toEqual([path.basename(file), []]);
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

    test('shadows are the shared lift and overlay, or a ring drawn inside', () => {
        const shadowOk = (value) => value.split(/,(?![^(]*\))/).map((v) => v.trim()).every((v) =>
            v === 'none' || /^var\(--kv-(shadow-lift|shadow-overlay)\)$/.test(v) || /^inset -?\d+(px)? -?\d+(px)?( 0)?( \d+px)? var\(--kv-[a-z0-9-]+\)$/.test(v) || /^0 0 0 2px var\(--kv-blue\)$/.test(v));
        for (const file of cssFiles.filter((f) => f !== SHARED)) {
            const bad = [...strip(fs.readFileSync(file, 'utf8')).matchAll(/box-shadow\s*:\s*([^;}]*)/g)].map((m) => m[1].trim()).filter((v) => !shadowOk(v));
            expect([path.basename(file), bad]).toEqual([path.basename(file), []]);
        }
        expect(shadowOk('0 2px 8px var(--kv-ink)')).toBe(false);
        expect(shadowOk('inset 0 0 0 2px var(--kv-blue), var(--kv-shadow-lift)')).toBe(true);
    });

    test('only the house widths break the layout: 1179.98px, 900px, 720px (721px above) and the phone, 599.98px (D94)', () => {
        const HOUSE = ['(max-width: 1179.98px)', '(max-width: 900px)', '(max-width: 720px)', '(min-width: 721px)', '(max-width: 599.98px)'];
        for (const file of cssFiles.filter((f) => !PENDING.breakpoints.includes(path.basename(f)))) {
            const widths = [...strip(fs.readFileSync(file, 'utf8')).matchAll(/\((?:max|min)-width:[^)]*\)/g)].map((m) => m[0]).filter((w) => !HOUSE.includes(w));
            expect([path.basename(file), widths]).toEqual([path.basename(file), []]);
        }
    });

    test('every control has the keyboard ring, and every animation stops under reduced motion', () => {
        const RING = /\b(kv-focus|kv-link|kv-tab|kv-chip|kv-button|kv-row)\b/;
        for (const file of htmlFiles) {
            const html = fs.readFileSync(file, 'utf8');
            // A class from code may be built in a module beside the component (kvellLeave's leaveRequests)
            // or in a shared module it imports (kvellGrid, kvellRoundUp).
            const dir = path.dirname(file);
            const own = fs.readdirSync(dir).filter((f) => f.endsWith('.js')).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
            const js = [own, ...[...own.matchAll(/from 'c\/(\w+)'/g)].map((m) => path.join(lwc, m[1], `${m[1]}.js`)).filter((f) => fs.existsSync(f)).map((f) => fs.readFileSync(f, 'utf8'))].join('\n');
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

    test('every class a template uses has a rule, or is a hook its own code or tests look for', () => {
        const hooks = new Set(['scroller', 'body', 'hour', 'column', 'seg', 'line', 'lines', 'head', 'gutter', 'seg-label', 'nav', 'cover', 'day', 'option', 'option-text', 'facts', 'effects',
            // Time off's two sections, which the frame's tests look for.
            'split']);
        const missing = [];
        for (const dir of fs.readdirSync(lwc)) {
            const files = fs.readdirSync(path.join(lwc, dir));
            const html = files.filter((f) => f.endsWith('.html')).map((f) => fs.readFileSync(path.join(lwc, dir, f), 'utf8')).join('\n');
            if (!html) continue;
            const own = files.filter((f) => f.endsWith('.css')).map((f) => fs.readFileSync(path.join(lwc, dir, f), 'utf8')).join('\n');
            const testsDir = path.join(lwc, dir, '__tests__');
            const code = [...files.filter((f) => f.endsWith('.js')).map((f) => path.join(lwc, dir, f)),
                ...(fs.existsSync(testsDir) ? fs.readdirSync(testsDir).map((f) => path.join(testsDir, f)) : [])].map((f) => fs.readFileSync(f, 'utf8')).join('\n');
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
 * U1: the side panel holds what is in it. jsdom has no layout, so the teacher editor is rendered here
 * (its real markup), then laid out with the real styles in a throwaway headless Chrome at 1440px
 * (the panel beside the list) and 1024px (the drawer). It fails when anything is wider than the
 * 380px panel: a cut-off Close or Remove, half a Role box, a card's missing right border.
 */
/* global document */
describe('the side panel holds its content (U1)', () => {
    const { createElement } = require('lwc');
    const { spawnSync } = require('child_process');
    const os = require('os');
    const KvellTeachers = require('c/kvellTeachers').default;
    const { smallCenter, MONDAY } = require('../core/preview/testCenters');

    const CHROMES = [process.env.CHROME_PATH, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome',
        '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'];
    const chrome = CHROMES.find((p) => p && fs.existsSync(p));
    const LONG_NAME = 'Alexandria Montgomery-Fitzgeraldine Okoro'; // 40 characters and more
    const LONG_ROOM = 'Sunflower Butterfly Garden Toddler Room 2';

    /** The teacher editor's markup, a 40-character name chosen, with a long room, a break and planning time. */
    async function editorMarkup() {
        const data = smallCenter();
        data.rooms = [...data.rooms, { id: 'r-long', name: LONG_ROOM, displayOrder: 3, active: true, childCount: 8, ageGroupIds: ['tod'] }];
        data.teachers = [...data.teachers, { id: 't-long', name: LONG_NAME, role: 'assistant', active: true, email: 'alexandria.montgomery@example.invalid' }];
        data.usualBlocks = [...data.usualBlocks,
            { id: 'l1', teacherId: 't-long', kind: 'room', roomId: 'r-long', weekday: 1, start: '07:30', end: '17:30' },
            { id: 'l2', teacherId: 't-long', kind: 'break', weekday: 1, start: '10:15', end: '10:45' },
            { id: 'l3', teacherId: 't-long', kind: 'planning', weekday: 1, start: '12:00', end: '13:00', note: 'Planning with the lead teacher of the room' }];
        const el = createElement('c-kvell-teachers', { is: KvellTeachers });
        el.data = data;
        el.today = MONDAY;
        document.body.appendChild(el);
        el.shadowRoot.querySelector('.kv-row[data-id="t-long"]').click();
        await Promise.resolve();
        const html = el.shadowRoot.innerHTML;
        document.body.removeChild(el);
        return html;
    }

    /** Lay the markup out in Chrome at one width; what overflows the panel, by tag, class and text. */
    function overflowAt(markup, width, height) {
        const css = [SHARED, path.join(lwc, 'kvellTeachers', 'kvellTeachers.css')]
            .map((f) => fs.readFileSync(f, 'utf8').replace("@import 'c/kvellStyles';", '')).join('\n');
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kvell-panel-'));
        const page = path.join(dir, 'panel.html');
        fs.writeFileSync(page, `<!doctype html><html><head><meta charset="utf-8"><title>-</title></head><body style="margin:0"><div id="host"></div><script>
            const root = document.getElementById('host').attachShadow({ mode: 'open' });
            // A scrollbar that takes room, as on Windows (where centers run Kvell) and Linux CI, and a wide font
            // (Verdana where it exists) standing in for whatever font a center's computers use; a Mac hides both.
            // scrollbar-width: auto lets the 15px scrollbar through where Kvell asks for a thin one (Chrome ignores
            // ::-webkit-scrollbar beside scrollbar-width), so a Mac lays it out as Windows does.
            root.innerHTML = '<style>::-webkit-scrollbar { width: 15px; height: 15px; } :host, * { font-family: Verdana !important; scrollbar-width: auto !important; } ' + ${JSON.stringify(css)} + '</style>' + ${JSON.stringify(markup)};
            const panel = root.querySelector('.kv-panel');
            const edge = panel.getBoundingClientRect().right + 0.5;
            const out = [...panel.querySelectorAll('*')].filter((e) => e.getBoundingClientRect().width && e.getBoundingClientRect().right > edge)
                .map((e) => e.tagName.toLowerCase() + '.' + e.className + ' "' + e.textContent.trim().slice(0, 30) + '"');
            if (panel.scrollWidth > panel.clientWidth) {
                out.unshift('panel scrolls sideways: ' + panel.scrollWidth + ' > ' + panel.clientWidth);
                // Name the widest things inside, so the cause shows in the failure.
                const inner = panel.getBoundingClientRect().left + panel.clientWidth + 0.5;
                for (const e of panel.querySelectorAll('*')) if (e.getBoundingClientRect().right > inner) out.push('wider: ' + e.tagName.toLowerCase() + '.' + e.className + ' ' + Math.round(e.getBoundingClientRect().width));
            }
            // The room the right column keeps for its own scrollbar (SHOW-167), beside the panel: none in the drawer.
            const side = panel.closest('.kv-side');
            const gutter = getComputedStyle(panel).position === 'fixed' ? 0 : side.offsetWidth - side.clientWidth;
            document.title = JSON.stringify({ width: Math.round(panel.getBoundingClientRect().width), gutter, out });
        </script></body></html>`);
        const args = ['--headless=new', '--disable-gpu', '--no-first-run', '--disable-extensions', `--user-data-dir=${path.join(dir, 'profile')}`,
            `--window-size=${width},${height}`, '--virtual-time-budget=2000', '--dump-dom', `file://${page}`];
        if (process.env.CI) args.unshift('--no-sandbox');
        const run = spawnSync(chrome, args, { encoding: 'utf8', timeout: 30000 });
        fs.rmSync(dir, { recursive: true, force: true });
        const title = /<title>([^<]*)<\/title>/.exec(run.stdout ?? '');
        if (!title || title[1] === '-') throw new Error(`Chrome gave no answer: ${run.error?.message ?? run.stderr}`);
        return JSON.parse(title[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>'));
    }

    test('TEACH-4 at 1440px and in the 1024px drawer, nothing in the teacher panel is wider than its 380px (at 1440, less the column\'s scrollbar)', async () => {
        // Missing evidence is never a pass: with no Chrome to lay it out, this fails and says so.
        expect([chrome ? 'Chrome found' : 'No Chrome: set CHROME_PATH to a Chrome or Chromium']).toEqual(['Chrome found']);
        const markup = await editorMarkup();
        expect(markup).toContain(LONG_NAME);
        expect(markup).toContain('Planning time');
        // At 1440 the panel is in the right column, which keeps its 15px scrollbar's room (SHOW-167): the panel is
        // the column's 380px less that, and the heading card above keeps its 380.
        expect(overflowAt(markup, 1440, 900)).toEqual({ width: 365, gutter: 15, out: [] });
        expect(overflowAt(markup, 1024, 768)).toEqual({ width: 380, gutter: 0, out: [] });
    }, 90000);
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

    test('SHOW-93 U1 keyboard focus never looks like chosen: a deep blue halo with a white gap, off the edge where a chosen outline sits', () => {
        const ring = /--kv-focus-ring:\s*([^;]+);/.exec(shared)[1];
        expect(ring).toBe('0 0 0 2px var(--kv-white), 0 0 0 5px var(--kv-blue-deep)');
        // Every control takes the halo, not a blue line; the outline stays only as a transparent one for high-contrast mode.
        for (const selector of ['.kv-focus:focus-visible', '.kv-button:focus-visible', '.kv-link:focus-visible', '.kv-tab:focus-visible', '.kv-chip:focus-visible']) {
            expect([selector, shadow(selector), /outline: 2px solid transparent;/.test(body(selector))]).toEqual([selector, 'var(--kv-focus-ring)', true]);
        }
        expect(shadow('.kv-row:focus-visible')).toBe('var(--kv-focus-ring-inside)');
        // Chosen is the blue tint and a blue line inset on the edge; focus is never that, and chosen keeps it when focused.
        expect([shadow('.kv-selected'), shadow('.kv-focus:focus-visible') === shadow('.kv-selected')]).toEqual(['inset 0 0 0 2px var(--kv-blue)', false]);
        expect(shadow('.kv-selected:focus-visible')).toBe('inset 0 0 0 2px var(--kv-blue), var(--kv-focus-ring)');
        expect(shadow('.kv-row.kv-selected:focus-visible')).toBe('inset 0 0 0 2px var(--kv-blue), inset 0 0 0 4px var(--kv-white), inset 0 0 0 7px var(--kv-blue-deep)');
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

// SHOW-168: with the nav beside the screen (721px and wider), the first line in each column sits on one line. A browser measured it
// (the nav's first item, the middle's first title or tab and the heading card's title at 1280 and 1440);
// this holds the sums that put them there: each first line's words start as far under its card's top
// edge as the nav's first item's do.
describe('SHOW-168 the first line of each column on one line', () => {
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
    const wide = shared.indexOf('@media (min-width: 721px) {', shared.indexOf('SHOW-168'));

    test('SHOW-168 the nav item, a list card title and a row of tabs start their words at the same depth', () => {
        const nav = read('kvellNav');
        const navDepth = top(value(nav, '.nav', 'padding')) + top(value(nav, '.nav-item', 'padding'));
        const titleDepth = top(value(shared, '.kv-list-head', 'padding-top', wide));
        const tabsDepth = top(value(shared, '.kv-card:has(> .kv-tabs:first-child)', 'padding', wide)) + top(value(shared, '.kv-tabs', 'padding')) + top(value(shared, '.kv-tab', 'padding'));
        expect([navDepth, titleDepth, tabsDepth]).toEqual([16, 16, 16]);
        // The tab bar's card is 4px all round, so the bar sits evenly in it.
        expect(value(shared, '.kv-card:has(> .kv-tabs:first-child)', 'padding', wide)).toBe('var(--kv-space-1)');
    });

    test('SHOW-168 the heading card\'s larger title is centred on that line', () => {
        const heading = read('kvellHeading');
        const at = heading.indexOf('@media (min-width: 721px) {', heading.indexOf('SHOW-168'));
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
    const UNDER_MAX = 'max-height: calc(100vh - var(--kv-host-top, 0px) - var(--kv-head-height, 0px) - 4 * var(--kv-space-4) - 2 * var(--kv-space-1));';
    const UNDER_TOP = 'top: calc(var(--kv-host-top, 0px) + var(--kv-head-height, 0px) + 2 * var(--kv-space-4) - var(--kv-space-1));';

    test.each([
        ['kvellStyles', '.kv-split:has(> .kv-head) > .kv-side'],
        ['kvellHome', '.home_framed > .right'],
        ['kvellSetup', '.setup > .kv-side']
    ])('SHOW-167 %s: %s is capped to the window under the card and scrolls on its own', (file, sel) => {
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
        expect(supports.slice(0, supports.indexOf('\n}\n'))).toMatch(/\.kv-side,\s*\.kv-scrolls \{\s*animation: kv-more auto linear both;\s*animation-timeline: scroll\(self\);/);
        expect(shared).toMatch(/@keyframes kv-more \{\s*0% \{\s*box-shadow: var\(--kv-shadow-more-below\);\s*\}\s*1%,\s*99% \{\s*box-shadow: var\(--kv-shadow-more-above\), var\(--kv-shadow-more-below\);\s*\}\s*100% \{\s*box-shadow: var\(--kv-shadow-more-above\);/);
        expect(shared).toMatch(/--kv-shadow-more-below: 0 10px 10px -10px rgba\(43, 42, 39, 0\.45\);/);
        expect(shared).toMatch(/--kv-shadow-more-above: 0 -10px 10px -10px rgba\(43, 42, 39, 0\.45\);/);
        // Today's actions column is one of them only while framed (wider than 900px).
        const home = fs.readFileSync(path.join(lwc, 'kvellHome', 'kvellHome.js'), 'utf8');
        expect(home).toContain("return `right${this.framed ? ' kv-scrolls' : ''}`;");
        expect(fs.readFileSync(path.join(lwc, 'kvellHome', 'kvellHome.html'), 'utf8')).toContain('<aside class={rightClass}');
    });

    test('SHOW-167 nothing unpins the column or the heading card: not something open, not a tall column', () => {
        for (const file of ['kvellStyles', 'kvellHome', 'kvellSetup']) {
            const css = read(file);
            expect([file, /:has\(\.kv-panel-open\)[^{]*\{\s*position: static;/.test(css), css.includes('data-side')]).toEqual([file, false, false]);
        }
    });

    test('SHOW-167 below 1180px the pinned column holding an open drawer is on the overlay plane with it, over the heading card', () => {
        const shared = read('kvellStyles');
        const narrow = shared.slice(shared.indexOf('@media (max-width: 1179.98px) {'));
        const block = narrow.slice(0, narrow.indexOf('\n}\n'));
        const drawer = Number(block.match(/\.kv-panel\.kv-panel-open \{[^}]*z-index: (\d+);/)[1]);
        expect(Number(block.match(/\.kv-side:has\(\.kv-panel-open\) \{\s*z-index: (\d+);/)[1])).toBe(drawer);
        expect(Number(rule(shared, '.kv-split > .kv-head').match(/z-index: (\d+);/)[1])).toBeLessThan(drawer);
    });

    test('SHOW-167 every screen with a column under its heading card is one of those above', () => {
        const pinned = fs.readdirSync(lwc).filter((c) => {
            const file = path.join(lwc, c, `${c}.html`);
            if (!fs.existsSync(file)) return false;
            const html = fs.readFileSync(file, 'utf8');
            return /<slot name="head">/.test(html) && /class="kv-side"|class={rightClass}/.test(html);
        });
        expect(pinned.sort()).toEqual(['kvellHome', 'kvellLeave', 'kvellRooms', 'kvellSchoolYear', 'kvellSetup', 'kvellTeachers']);
        for (const c of pinned.filter((n) => !['kvellHome', 'kvellSetup'].includes(n))) {
            expect([c, /class="[^"]*\bkv-split\b/.test(fs.readFileSync(path.join(lwc, c, `${c}.html`), 'utf8'))]).toEqual([c, true]);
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
        expect(fs.readFileSync(path.join(lwc, 'kvellApp', 'kvellApp.js'), 'utf8')).toContain("return this.wide ? 'view-bar view-card kv-card kv-surface' : 'view-bar';");
        for (const c of ['kvellLeave', 'kvellToSend']) {
            expect([c, /<div class="kv-card kv-surface views-card">\s*(<!--[^]*?-->\s*)*<div class="kv-tabs"/.test(fs.readFileSync(path.join(lwc, c, `${c}.html`), 'utf8'))]).toEqual([c, true]);
        }
        // Inside the phone's own block (below 600px), never wider.
        const before = shared.slice(0, shared.indexOf('SHOW-172'));
        expect(before.lastIndexOf('@media (max-width: 599.98px) {')).toBeGreaterThan(before.lastIndexOf('\n}\n'));
    });
});
