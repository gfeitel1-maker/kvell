/**
 * One look everywhere (D18, D20, D45-D47): only the shared style file may name colours, and it may
 * only use warm grey, white, blue and greys for text and lines.
 */
const fs = require('fs');
const path = require('path');

const lwc = path.join(__dirname, '..', 'force-app/main/default/lwc');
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
        const hooks = new Set(['scroller', 'body', 'hour', 'column', 'seg', 'line', 'lines', 'head', 'gutter', 'room-head', 'room-name', 'room-needs', 'seg-label', 'nav', 'cover', 'day', 'nav-label', 'print-plan', 'option-text', 'option', 'facts', 'effects']);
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
    const { smallCenter, MONDAY } = require('../preview/testCenters');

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
            root.innerHTML = '<style>' + ${JSON.stringify(css)} + '</style>' + ${JSON.stringify(markup)};
            const panel = root.querySelector('.kv-panel');
            const edge = panel.getBoundingClientRect().right + 0.5;
            const out = [...panel.querySelectorAll('*')].filter((e) => e.getBoundingClientRect().width && e.getBoundingClientRect().right > edge)
                .map((e) => e.tagName.toLowerCase() + '.' + e.className + ' "' + e.textContent.trim().slice(0, 30) + '"');
            if (panel.scrollWidth > panel.clientWidth) out.unshift('panel scrolls sideways: ' + panel.scrollWidth + ' > ' + panel.clientWidth);
            document.title = JSON.stringify({ width: Math.round(panel.getBoundingClientRect().width), out });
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

    test('TEACH-4 at 1440px and in the 1024px drawer, nothing in the teacher panel is wider than its 380px', async () => {
        // Missing evidence is never a pass: with no Chrome to lay it out, this fails and says so.
        expect([chrome ? 'Chrome found' : 'No Chrome: set CHROME_PATH to a Chrome or Chromium']).toEqual(['Chrome found']);
        const markup = await editorMarkup();
        expect(markup).toContain(LONG_NAME);
        expect(markup).toContain('Planning time');
        expect(overflowAt(markup, 1440, 900)).toEqual({ width: 380, out: [] });
        expect(overflowAt(markup, 1024, 768)).toEqual({ width: 380, out: [] });
    }, 90000);
});
