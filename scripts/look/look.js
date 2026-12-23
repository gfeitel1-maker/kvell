/**
 * The locked look (D302, SHOW-785, SHOW-786): what scripts/lockedLook.test.js reads, and the one command that keeps
 * its lists. How to use it: skills/design/styling-conventions, locked-look.md.
 *
 * As they stood when the look was locked, never edited:
 * - approved.json: every token's value and every shared rule in kvellStyles.css.
 * - screens.json: the styling screens, pages and their code did by hand.
 * What happened since, only added to:
 * - changes.json: every change to the shared look, each with the decision that allows it.
 * - gone.json: the hand styling taken out, which can't come back.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..', '..');
const LWC = 'core/screens/lwc';
const SHARED = `${LWC}/kvellStyles/kvellStyles.css`;
// Everywhere a screen or page can be styled. Built copies and the tests' own examples are not Kvell's look.
const PLACES = ['core/screens', 'core/build', 'core/preview', 'cloudflare', 'windows', 'salesforce/force-app'];
const NOT_LOOKED_IN = new Set(['node_modules', 'dist', 'public', 'skills', '__tests__', 'staticresources', '.wrangler']);
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const list = (name) => JSON.parse(fs.readFileSync(path.join(__dirname, name), 'utf8'));

// Where a thing sits and how it behaves, which a screen may choose. Anything else is styling, a property nobody thought of included.
const ARRANGES = new RegExp(`^(${['display', 'position', 'top', 'right', 'bottom', 'left', 'inset(-.+)?', '(min-|max-)?(width|height|inline-size|block-size)', 'box-sizing', 'aspect-ratio',
    'grid(-(template|auto|row|column|area).*)?', 'flex(-.+)?', 'order', 'columns', 'column-(count|width|fill|span)', '(align|justify|place)-(items|content|self)', 'float', 'clear', 'vertical-align', 'text-align', 'overflow(-.+)?', 'z-index', 'isolation',
    'contain', 'container(-.+)?', 'white-space', 'word-break', 'hyphens', 'text-overflow', 'text-wrap', '-webkit-line-clamp', '-webkit-box-orient', 'line-clamp', 'content', 'cursor', 'pointer-events', 'touch-action',
    '(-webkit-)?user-select', 'visibility', 'will-change', 'scroll-(behavior|margin|padding|snap).*', 'overscroll-behavior.*', 'scrollbar-gutter', 'table-layout', 'border-collapse', 'object-(fit|position)',
    'break-.+', 'page(-break-.+)?', 'size', 'orphans', 'widows', 'print-color-adjust', '-webkit-print-color-adjust', 'font-variant-numeric', 'forced-color-adjust', 'transform-origin'].join('|')})$`);
/** Whether a declaration styles. Pushing or centring with margins of auto and 0, and moving (not scaling) a thing, are arranging. */
const styles = (prop, value = '') => !ARRANGES.test(prop)
    && !(/^margin(-.+)?$/.test(prop) && /^(auto|0)( (auto|0))*( ?!important)?$/.test(value))
    && !(prop === 'transform' && /^(none|translate[XY]?\(.*\))$/.test(value) && !/scale|rotate|skew|matrix/.test(value));
// In a script a string with a colon may be words, so there only what plainly styles counts.
const LOOK = /^(-webkit-.+|color|fill|stroke.*|background.*|border.*|outline.*|box-shadow|text-shadow|filter|opacity|mask.*|font.*|line-height|letter-spacing|text-transform|text-decoration.*|padding.*|margin.*|gap|row-gap|column-gap|animation.*|transition.*|zoom)$/;
// Attributes that style, a drawing's and HTML's old ones.
const TYPED = /^(stroke(-.+)?|fill(-.+)?|opacity|color|bgcolor|background|border|align|valign|cellpadding|cellspacing|face|font-(size|family|weight|style))$/;
const DRAWN = new Set(['svg', 'rect', 'circle', 'ellipse', 'line', 'path', 'g', 'polygon', 'polyline', 'image', 'use', 'img']);

/** A style sheet's rules, `[selector, [[property, value], …]]`, the selector led by the @media or other block it is in. */
function rulesOf(css) {
    const rules = [];
    const open = [];
    let text = '';
    const space = (s) => s.replace(/\s+/g, ' ').trim();
    const declare = () => {
        const at = text.indexOf(':');
        if (at > 0 && open.length) open.at(-1).body.push([space(text.slice(0, at)).toLowerCase(), space(text.slice(at + 1))]);
        text = '';
    };
    // A comment, a quoted string or a url(…) is one piece, so a brace or semicolon inside it means nothing.
    for (const [piece] of css.matchAll(/\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|url\([^)"']*\)|[\s\S]/g)) {
        if (piece.startsWith('/*')) continue;
        if (piece === '{') {
            const rule = { selector: [...open.map((o) => o.name), space(text)].join(' { '), name: space(text), body: [] };
            open.push(rule);
            rules.push(rule);
            text = '';
        } else if (piece === ';') {
            // Outside any block: an @import, say, which could bring in anything.
            if (!open.length && text.trim()) rules.push({ selector: space(text), body: [['at', 'statement']] });
            declare();
        }
        else if (piece === '}') {
            if (!open.length) throw new Error('A style sheet closes a rule it never opened.');
            declare();
            open.pop();
        } else text += piece;
    }
    if (open.length || text.trim()) throw new Error(`A style sheet ends in the middle of a rule: ${open.at(-1)?.name ?? space(text)}`);
    return rules.filter((r) => r.body.length).map((r) => [r.selector, r.body]);
}

/** The shared look now: each token's value, each shared rule whole (one written in two places is joined, in order), and the order they come in. */
function sharedLook(css = read(SHARED)) {
    const look = {};
    const rules = rulesOf(css);
    // Which rule comes later decides between two, so their order is part of the look.
    look.order = crypto.createHash('sha256').update(JSON.stringify(rules.map(([selector]) => selector))).digest('hex').slice(0, 16);
    for (const [selector, body] of rules) {
        const rest = [];
        for (const [prop, value] of body) {
            if (selector === ':host' && prop.startsWith('--')) look[`token ${prop}`] = [look[`token ${prop}`], value].filter(Boolean).join('; then ');
            else rest.push(`${prop}: ${value}`);
        }
        if (rest.length) look[`rule ${selector}`] = [look[`rule ${selector}`], ...rest].filter(Boolean).join('; ');
    }
    return look;
}

/** The look Greg approved: the locked one with each recorded change made in turn (`to` null: taken out). */
function approvedLook(approved = list('approved.json'), changes = list('changes.json')) {
    const look = { ...approved };
    for (const { what, to } of changes) {
        if (to === null) delete look[what];
        else look[what] = to;
    }
    return look;
}

/** What differs: `[{ what, to }]`, `to` null for what is gone. */
function differences(was, now) {
    return [...new Set([...Object.keys(was), ...Object.keys(now)])].filter((what) => was[what] !== now[what]).map((what) => ({ what, to: now[what] ?? null }));
}

/** The styling a file does by hand, one line each. A line written twice is listed twice. */
function handStyling(file, text = read(file)) {
    const looks = (body) => body.filter(([prop, value]) => styles(prop, value));
    const say = (where, [prop, value]) => `${where} { ${prop}: ${value} }`;
    if (file.endsWith('.css')) {
        return rulesOf(text).flatMap(([selector, body]) => {
            if (body[0][0] === 'at') return /^@import ['"]c\/kvellStyles['"]$/.test(selector) ? [] : [selector];
            return looks(body).map((d) => say(selector, d));
        });
    }
    return /\.[cm]?[jt]s$/.test(file) ? inCode(text) : inMarkup(text);
}

function inMarkup(text) {
    const found = [];
    const markup = text.replace(/<!--[\s\S]*?-->/g, '').replace(/<style[^>]*>([\s\S]*?)<\/style>/gi, (_, css) => {
        found.push(...handStyling('page.css', css));
        return '';
    }).replace(/<script[^>]*>([\s\S]*?)<\/script>/gi, (_, code) => {
        found.push(...inCode(code));
        return '';
    });
    for (const [tag, name] of markup.matchAll(/<([a-z][\w:-]*)\b(?:"[^"]*"|'[^']*'|[^>"'])*>/gi)) {
        if (/^link$/i.test(name) && /stylesheet/i.test(tag)) found.push(tag.replace(/\s+/g, ' '));
        for (const [, prop, , quoted, bare] of tag.slice(name.length + 1).matchAll(/\s([a-z][\w:-]*)\s*=\s*(?:(["'])([\s\S]*?)\2|(\{[^}]*\}|[^\s>]+))/gi)) {
            const value = quoted ?? bare;
            const at = prop.toLowerCase();
            // style={…} is a place worked out in code, which is read there.
            if (at === 'style' && !/^\{/.test(value)) found.push(...(rulesOf(`x{${value}}`)[0]?.[1] ?? []).filter((d) => styles(...d)).map(([p, v]) => `<${name} style> { ${p}: ${v} }`));
            // A drawing's own look, or HTML's old ones, typed into the markup.
            else if (TYPED.test(at) || DRAWN.has(name) && /^(width|height|r|rx|ry)$/.test(at)) found.push(`<${name}> ${at}="${value}"`);
        }
    }
    return found;
}

function inCode(text) {
    const found = [];
    // Comments go, strings are kept apart, whichever comes first.
    const strings = [];
    const code = text.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`/g, (piece) => {
        if (piece.startsWith('/')) return ' ';
        strings.push(piece.slice(1, -1));
        return `"${strings.length - 1}"`;
    });
    const dashed = (prop) => prop.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
    const told = (n) => strings[Number(n)];
    // An element's style may be used only to place it.
    for (const [whole, prop, call] of code.matchAll(/\.style\b(?:[!?]?\.([a-zA-Z]+)\b(\s*(?:\?\.)?\()?)?/g)) {
        // Reading it back, a set property (below), or a plain object's own `style` text.
        if (call && /^(setProperty|removeProperty|getPropertyValue|slice|includes|match|startsWith)$/.test(prop)) continue;
        if (!prop || styles(dashed(prop), prop === 'transform' ? 'none' : '')) found.push(`code ${whole.trim()}`);
    }
    // --kv-host-top is the height of the header Kvell sits under, told by the page, not a look.
    for (const [, n] of code.matchAll(/\.setProperty(?:\?\.)?\(\s*"(\d+)"/g)) if (styles(told(n)) && told(n) !== '--kv-host-top') found.push(`code setProperty ${told(n)}`);
    for (const [, n] of code.matchAll(/\.setAttribute(?:\?\.)?\(\s*"(\d+)"/g)) if (told(n) === 'style' || TYPED.test(told(n))) found.push(`code setAttribute ${told(n)}`);
    for (const [, call] of code.matchAll(/\.(animate|insertRule|replaceSync|adoptedStyleSheets)\b/g)) found.push(`code .${call}`);
    // A string that is a style and nothing else, whole or its beginning.
    for (const string of strings) {
        if (/<style\b/i.test(string)) found.push('code <style>');
        const parts = string.replace(/\$\{[^}]*\}/g, '${}').split(';').map((part) => part.trim().replace(/^(\$\{\}\s*)+(?=$|[a-z-]+\s*:)/, '')).filter(Boolean);
        const read = parts.map((part) => /^(--[\w-]+|[a-z]+(?:-[a-z]+)*)\s*:\s*(.*)$/s.exec(part));
        if (parts.length && read.every(Boolean)) for (const [, prop, value] of read) if (LOOK.test(prop) && styles(prop, value) && !(prop === 'gap' && !/\d(px|r?em|%)|var\(|\$\{/.test(value)) || prop.startsWith('--')) found.push(`code "${prop}: ${value.replace(/\s+/g, ' ')}"`);
    }
    return found;
}

/** Every file a screen or page can be styled in. A new one is found by itself, and starts with nothing allowed. */
function styledFiles() {
    const inside = (dir) => fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((entry) => {
        if (NOT_LOOKED_IN.has(entry.name)) return [];
        return entry.isDirectory() ? inside(`${dir}/${entry.name}`) : [`${dir}/${entry.name}`];
    });
    return PLACES.flatMap(inside).filter((f) => /\.(css|html|page|component|cmp|app|[cm]?[jt]s)$/.test(f) && !/\.(test|config)\.\w+$|\.d\.ts$/.test(f) && f !== SHARED);
}

/** The hand styling still allowed: what there was when the look was locked, less what has gone since. */
function allowedStyling(screens = list('screens.json'), gone = list('gone.json')) {
    return Object.fromEntries(Object.entries(screens).map(([file, lines]) => [file, beyond(lines, gone[file] ?? [])]));
}

/** What is in `now` and not in `then`, a line listed twice counting twice. */
function beyond(now, then) {
    const left = [...then];
    return now.filter((line) => {
        const at = left.indexOf(line);
        if (at >= 0) left.splice(at, 1);
        return at < 0;
    });
}

const write = (name, value) => fs.writeFileSync(path.join(__dirname, name), `${JSON.stringify(value, null, 4)}\n`);

// node scripts/look/look.js strike            record in gone.json what screens no longer do by hand.
// node scripts/look/look.js approve D302 "…"  record in changes.json every difference in the shared look, under that decision.
if (require.main === module) {
    const [, , job, decision, why] = process.argv;
    if (job === 'strike') {
        const gone = list('gone.json');
        let count = 0;
        for (const [file, lines] of Object.entries(allowedStyling())) {
            const out = beyond(lines, fs.existsSync(path.join(root, file)) ? handStyling(file) : []);
            if (out.length) gone[file] = [...(gone[file] ?? []), ...out];
            count += out.length;
        }
        write('gone.json', gone);
        console.log(`Taken out: ${count}. Still styled by hand: ${Object.values(allowedStyling()).flat().length}.`);
    } else if (job === 'approve' && /^D\d+$/.test(decision ?? '') && /\w+ \w+/.test(why ?? '')) {
        const changed = differences(approvedLook(), sharedLook());
        write('changes.json', [...list('changes.json'), ...changed.map((c) => ({ ...c, decision, why }))]);
        console.log(`Written under ${decision}: ${changed.length}. The review checks that ${decision} is the owner's and says this.`);
    } else {
        console.log('node scripts/look/look.js strike\nnode scripts/look/look.js approve D<number> "<why, in a few words>"');
        process.exitCode = 1;
    }
}

module.exports = { rulesOf, sharedLook, approvedLook, differences, handStyling, styledFiles, allowedStyling, beyond, list, read, SHARED };
