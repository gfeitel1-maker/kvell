/**
 * SHOW-780 (D254): every page that holds Kvell takes its look from the house tokens alone. The pages, their style
 * sheet (core/build/page.css) and the code that builds them name no colour, font, type size or space of their own:
 * each is a --kv-* token, loaded into the page from the screens' own file (kvellStyles.css) by core/build/page.mjs.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

// Every page that holds Kvell, and what styles it.
const PAGES = ['core/preview/index.html', 'cloudflare/trial/index.html', 'core/build/page.html', 'cloudflare/form.html'];
const SALESFORCE_PAGE = 'salesforce/force-app/main/default/pages/KvellTimeOff.page';
const SHEETS = ['core/build/page.css', 'core/screens/lwc/kvellSalesforceApp/kvellSalesforceApp.css'];
const CODE = ['core/preview/app.js', 'windows/app.js', 'cloudflare/app.ts', 'cloudflare/form.ts'];

/*
 * What may be written as it is, because it can't be a token. Anything else must be a var(--kv-…).
 * - 0 and 100%: nothing, and all of something.
 * - 1px in a border: the house's hairline, as every card's border is written in kvellStyles.css.
 * - Keywords, which name no colour, size or space (auto, none, solid, transparent, inherit, sticky, …).
 * - Properties that hold no colour, type or space: z-index, font-weight, flex (its grow, shrink and basis 0).
 * - Salesforce's own header, 138px, which Kvell keeps clear of there (SHOW-133): Salesforce's height, not Kvell's.
 * - The paper's half-inch margins (@page, D248, PRINT-6): a printed page's edge, not a screen's space.
 * - The pages' Content-Security-Policy meta, which isn't a style at all (it is never read as one here).
 */
const ALLOWED_PROPS = new Set(['z-index', 'font-weight', 'flex', 'flex-grow', 'flex-shrink', 'order']);
const ALLOWED_DECLARATIONS = new Set(['core/screens/lwc/kvellSalesforceApp/kvellSalesforceApp.css --kv-host-top: 138px', 'core/build/page.css margin: 0.5in']);
const TOKEN = /var\(--kv-[a-z0-9-]+\)/g;
const KEYWORDS = /\b(?:calc|auto|none|solid|transparent|currentColor|inherit|initial|unset|sticky|fixed|absolute|relative|static|flex|grid|block|inline|inline-flex|center|start|end|baseline|stretch|hidden|ellipsis|nowrap|normal|wrap|visible|pointer|default|space-between)\b/g;
// A raw value: a number with or without a unit, a colour written any way, a quoted font, or a colour's name.
const NAMED = ['red', 'green', 'orange', 'yellow', 'purple', 'pink', 'black', 'gray', 'grey', 'blue', 'white', 'navy', 'teal', 'silver', 'gold', 'brown', 'tomato', 'coral', 'indigo', 'violet', 'beige', 'ivory', 'tan', 'wheat', 'whitesmoke', 'gainsboro'];
const RAW = new RegExp(`\\d|#[0-9a-f]{3,8}\\b|rgba?\\(|hsla?\\(|['"]|\\b(?:${NAMED.join('|')}|serif|sans-serif|monospace|system-ui|-apple-system)\\b`, 'i');

/** What is raw in one declaration, or null when it is all tokens and allowed values. */
function rawIn(where, prop, value) {
    prop = prop.trim().toLowerCase();
    value = value.trim();
    if (ALLOWED_PROPS.has(prop) || ALLOWED_DECLARATIONS.has(`${where} ${prop}: ${value}`)) return null;
    // A plain number multiplying or dividing in a calc() (2 * a token) is no size of its own.
    let rest = ` ${value.replace(TOKEN, ' ').replace(/[*/]\s*\d+(?:\.\d+)?(?![\w%.])|(?<![\w.])\d+(?:\.\d+)?\s*[*/]/g, ' ').replace(KEYWORDS, ' ')} `;
    rest = rest.replace(/(?<=[\s(,])(?:0|100%)(?=[\s),])/g, ' ');
    if (/^border/.test(prop)) rest = rest.replace(/(?<=\s)1px(?=\s)/g, ' ');
    if (/^--kv-/.test(prop) && where !== 'core/build/page.css') return `${prop}: ${value}`; // only the shared file defines tokens
    rest = rest.replace(/[\s*+/(),-]/g, ' ');
    return RAW.test(rest) ? `${prop}: ${value}` : null;
}

/** Every declaration in a block of CSS (comments left out, the @media line's own width allowed). */
function declarations(css) {
    const body = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@media[^{]*\{/g, '{').replace(/@import[^;]*;/g, '');
    return [...body.matchAll(/([a-z-]+)\s*:\s*([^;{}]+)(?=;|\})/gi)].map((m) => [m[1], m[2]]);
}

const rawInCss = (where, css) => declarations(css).map(([p, v]) => rawIn(where, p, v)).filter(Boolean);
const styleAttributes = (html) => [...html.matchAll(/\sstyle="([^"]*)"/g)].map((m) => m[1]);

describe('SHOW-780 every page that holds Kvell uses the house tokens only (D254)', () => {
    test('the check catches a raw colour, font, size or space however it is written, and allows only what is listed', () => {
        for (const bad of ['color: #2b2a27', 'background: rgb(1, 2, 3)', 'color: red', 'font-family: system-ui, sans-serif', "font-family: 'Segoe UI'",
            'font-size: 14px', 'font-size: 1rem', 'padding: 16px 16px 0', 'margin: 4px 0 0', 'gap: 8px', 'min-height: 20px', 'line-height: 1.5',
            'border: 2px solid var(--kv-line)', 'padding: calc(var(--kv-space-4) + 2px)', 'width: calc(2 * 10px)', 'outline: 2px solid var(--kv-blue)', 'max-width: 40rem']) {
            const [p, v] = bad.split(/:(.*)/s);
            expect([bad, rawIn('core/build/page.css', p, v)]).toEqual([bad, expect.any(String)]);
        }
        for (const good of ['margin: 0', 'padding: 0 var(--kv-space-4)', 'width: 100%', 'border-bottom: 1px solid var(--kv-line)', 'z-index: 50',
            'font-weight: 600', 'flex: 1 1 0', 'height: calc(var(--kv-control) + 2 * var(--kv-space-2))', 'font: inherit', 'top: 0', 'white-space: nowrap',
            'box-shadow: var(--kv-focus-ring)', 'font-family: var(--kv-font)']) {
            const [p, v] = good.split(/:(.*)/s);
            expect([good, rawIn('core/build/page.css', p, v)]).toEqual([good, null]);
        }
        expect(rawIn('core/screens/lwc/kvellSalesforceApp/kvellSalesforceApp.css', '--kv-host-top', ' 138px')).toBeNull();
        expect(rawIn('core/build/page.css', '--kv-host-top', ' 138px')).not.toBeNull();
    });

    test.each(PAGES)('%s has no style of its own: it links the page\'s one style sheet', (file) => {
        const html = read(file);
        expect(html).not.toMatch(/<style\b/i);
        expect(styleAttributes(html)).toEqual([]);
        expect(html.match(/<link rel="stylesheet" href="[^"]*kvell-page\.css">/g)).toHaveLength(1);
    });

    test('the teacher\'s time-off page in Salesforce sets nothing but the page\'s edge (0)', () => {
        const page = read(SALESFORCE_PAGE);
        expect(page).not.toMatch(/<style\b/i);
        for (const style of styleAttributes(page)) expect(rawInCss(SALESFORCE_PAGE, `{${style}}`)).toEqual([]);
    });

    test.each(SHEETS)('%s uses only tokens', (file) => {
        expect(rawInCss(file, read(file))).toEqual([]);
    });

    test.each(CODE)('%s writes no style into the page', (file) => {
        const code = read(file).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
        expect(code).not.toMatch(/createElement\(\s*['"]style['"]|cssText|<style|insertRule|adoptedStyleSheets/);
        expect(code).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
        // Only Kvell's own property, telling the frame there is no header over it here (SHOW-143).
        expect([...code.matchAll(/\.style\b[^;\n]*/g)].map((m) => m[0])).toEqual(/\/app\.[jt]s$/.test(file) && !file.startsWith('core/') ? [".style.setProperty('--kv-host-top', '0px')"] : []);
    });

    test('the built style sheet is the screens\' own tokens, then the page\'s rules, and has every token they use', () => {
        const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'kvell-page-')), 'kvell-page.css');
        execFileSync(process.execPath, [path.join(root, 'core/build/page.mjs'), '--css', out]);
        const built = fs.readFileSync(out, 'utf8');
        const shared = read('core/screens/lwc/kvellStyles/kvellStyles.css');
        const tokens = built.slice(0, built.length - read('core/build/page.css').length);
        const defined = new Set([...tokens.matchAll(/(--kv-[a-z0-9-]+):/g)].map((m) => m[1]));
        // Each defined exactly as the screens define it.
        for (const name of defined) {
            const value = (css) => new RegExp(`${name}:\\s*([^;]+);`).exec(css)[1];
            expect([name, value(tokens)]).toEqual([name, value(shared)]);
        }
        expect(built).toMatch(/:root \{/);
        for (const file of [...SHEETS.slice(0, 1)]) {
            for (const [, name] of read(file).matchAll(/var\((--kv-[a-z0-9-]+)\)/g)) expect([name, defined.has(name)]).toEqual([name, true]);
        }
        expect(built.endsWith(read('core/build/page.css'))).toBe(true);
    });

    test('a page Windows or Cloudflare serves gets the style sheet written in, and each page\'s policy lets it through (CLOUD-580, CLOUD-550)', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kvell-page-'));
        for (const page of ['core/build/page.html', 'cloudflare/form.html']) {
            const out = path.join(dir, path.basename(page));
            execFileSync(process.execPath, [path.join(root, 'core/build/page.mjs'), path.join(root, page), out]);
            const html = fs.readFileSync(out, 'utf8');
            expect(html).not.toMatch(/kvell-page\.css"/);
            expect(html).toMatch(/<style>\n\/\* Built by core\/build\/page\.mjs[\s\S]*:root \{[\s\S]*--kv-grey:[\s\S]*<\/style>/);
        }
        // Written in: Kvell's page allows inline style, and the form's policy (cloudflare/front.ts) does too.
        expect(read('core/build/page.html')).toMatch(/style-src 'self' 'unsafe-inline'/);
        expect(read('cloudflare/front.ts')).toMatch(/style-src 'unsafe-inline';/);
        // Linked: the trial site's page and its headers both allow its own files.
        expect(read('cloudflare/trial/index.html')).toMatch(/style-src 'self'/);
        expect(read('cloudflare/trial/_headers')).toMatch(/style-src 'self'/);
        // ...and each build writes the sheet where its page looks for it.
        const scripts = JSON.parse(read('package.json')).scripts;
        expect(scripts['preview:build']).toContain('node core/build/page.mjs --css core/preview/dist/kvell-page.css');
        expect(scripts['trial:build']).toContain('node core/build/page.mjs --css cloudflare/trial/public/kvell-page.css');
        expect(scripts['windows:build']).toContain('node core/build/page.mjs core/build/page.html windows/dist/index.html');
        expect(scripts['cloudflare:build']).toContain('node core/build/page.mjs core/build/page.html cloudflare/public/index.html');
        expect(scripts['cloudflare:build']).toContain('node core/build/page.mjs cloudflare/form.html cloudflare/public/form.html');
    });

    test('the preview\'s bar is one slim line across the top, one space in, and Kvell is told its height (SHOW-133)', () => {
        const css = read('core/build/page.css');
        const rule = (selector) => new RegExp(`(^|\\n)${selector.replace(/[.~#]/g, '\\$&')} \\{([^}]*)\\}`).exec(css)[2];
        const bar = rule('.bar');
        expect(bar).toMatch(/position: sticky;/);
        expect(bar).toMatch(/top: 0;/);
        expect(bar).toMatch(/height: var\(--kv-target-touch\);/);
        expect(bar).toMatch(/padding: 0 var\(--kv-space-4\);/);
        expect(bar).toMatch(/white-space: nowrap;/);
        expect(rule('.bar ~ #app')).toMatch(/--kv-host-top: var\(--kv-target-touch\);/);
        for (const page of ['core/preview/index.html', 'cloudflare/trial/index.html']) {
            expect(read(page)).toMatch(/<div class="bar">\s*<header>\s*<h1>Kvell \(preview\)<\/h1>\s*<\/header>\s*<p id="status" role="status"><\/p>\s*<\/div>\s*<div id="app"><\/div>/);
        }
    });
});
