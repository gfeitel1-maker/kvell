/**
 * The locked look (D302, SHOW-785, SHOW-786): what scripts/lockedLook.test.js reads, and the one command that keeps
 * its lists. How to use it: skills/design/styling-conventions, "The locked look".
 *
 * - approved.json: every token's value and every shared rule in kvellStyles.css as they stood when the look was locked. Never edited.
 * - changes.json: every change to them since, each with the decision that allows it.
 * - screens.json: the styling screens still do by hand. It only gets shorter.
 */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..', '..');
const LWC = 'core/screens/lwc';
const SHARED = `${LWC}/kvellStyles/kvellStyles.css`;
// The pages around Kvell are held to the same (SHOW-780).
const PAGES = ['core/build/page.css', 'core/build/page.html', 'core/preview/index.html', 'cloudflare/trial/index.html', 'cloudflare/form.html',
    'salesforce/force-app/main/default/pages/KvellTimeOff.page'];
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const list = (name) => JSON.parse(fs.readFileSync(path.join(__dirname, name), 'utf8'));

// What styles a thing, as against where it sits (display, grid, flex, position, width, order), which a screen may choose.
const LOOK = /^(--.+|all|color|fill.*|stroke.*|background.*|border.*|outline.*|box-shadow|text-shadow|filter|backdrop-filter|opacity|mask.*|-webkit-mask.*|accent-color|caret-color|font.*|line-height|letter-spacing|word-spacing|text-transform|text-decoration.*|padding.*|margin.*|gap|row-gap|column-gap|grid-gap|animation.*|transition.*)$/;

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
        } else if (piece === ';') declare();
        else if (piece === '}') {
            declare();
            open.pop();
        } else text += piece;
    }
    return rules.filter((r) => r.body.length).map((r) => [r.selector, r.body]);
}

/** The shared look now: each token's value, and each shared rule whole (one written in two places is joined, in order). */
function sharedLook(css = read(SHARED)) {
    const look = {};
    for (const [selector, body] of rulesOf(css)) {
        const rest = [];
        for (const [prop, value] of body) {
            if (selector === ':host' && prop.startsWith('--')) look[`token ${prop}`] = value;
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
    const looks = (body) => body.filter(([prop]) => LOOK.test(prop));
    const say = (where, [prop, value]) => `${where} { ${prop}: ${value} }`;
    if (file.endsWith('.css')) return rulesOf(text).flatMap(([selector, body]) => looks(body).map((d) => say(selector, d)));
    const found = [];
    if (/\.(html|page)$/.test(file)) {
        const markup = text.replace(/<!--[\s\S]*?-->/g, '');
        for (const [, css] of markup.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)) found.push(...handStyling('page.css', css));
        for (const [tag, name] of markup.matchAll(/<([a-z][\w-]*)\b(?:"[^"]*"|'[^']*'|[^>"'])*>/g)) {
            for (const [, , css] of tag.matchAll(/\sstyle=(["'])([\s\S]*?)\1/g)) found.push(...looks(rulesOf(`x{${css}}`)[0]?.[1] ?? []).map((d) => say(`<${name} style>`, d)));
            // A drawing's own look, or HTML's old ones: a value typed into the markup.
            for (const [, prop, , value, set] of tag.matchAll(/\s(stroke(?:-[a-z]+)?|fill|opacity|color|bgcolor|font-(?:size|family|weight))=(?:(["'])([\s\S]*?)\2|(\{[^}]*\}))/g)) found.push(`<${name}> ${prop}="${value ?? set}"`);
            if (DRAWN.has(name)) for (const [, prop, , value, set] of tag.matchAll(/\s(width|height|r|rx|ry)=(?:(["'])([\s\S]*?)\2|(\{[^}]*\}))/g)) found.push(`<${name}> ${prop}="${value ?? set}"`);
        }
        return found;
    }
    // Code: a look set on an element, or written in a string that becomes a style.
    const code = text.replace(/\/\*[\s\S]*?\*\/|(^|\s)\/\/.*$/gm, '$1');
    for (const [, prop] of code.matchAll(/\.style\.([a-zA-Z]+)\s*=(?!=)/g)) if (LOOK.test(prop.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)) || prop === 'cssText') found.push(`code .style.${prop}`);
    for (const [, prop] of code.matchAll(/\.setProperty\(\s*['"`]([\w-]+)/g)) if (LOOK.test(prop)) found.push(`code setProperty ${prop}`);
    for (const [, prop, value] of code.matchAll(/[`'";]\s*(-{0,2}[a-z]+(?:-[a-z]+)*)\s*:\s*([^;`'"\n]*)/g)) if (LOOK.test(prop) && prop !== 'all' && value.trim() && !/^[,}]/.test(value)) found.push(`code "${prop}: ${value.trim()}"`);
    return found;
}

/** Every file a screen or page can be styled in. A new one is found by itself, and starts with nothing allowed. */
function styledFiles() {
    const screens = fs.readdirSync(path.join(root, LWC)).filter((dir) => fs.statSync(path.join(root, LWC, dir)).isDirectory())
        .flatMap((dir) => fs.readdirSync(path.join(root, LWC, dir)).map((f) => `${LWC}/${dir}/${f}`));
    return [...screens.filter((f) => /\.(css|html|js|ts)$/.test(f) && f !== SHARED), ...PAGES];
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

// node scripts/look/look.js strike            take off screens.json what screens no longer do by hand; it never adds.
// node scripts/look/look.js approve D302 "…"  write every difference in the shared look to changes.json under that decision.
if (require.main === module) {
    const [, , job, decision, why] = process.argv;
    if (job === 'strike') {
        const screens = list('screens.json');
        const kept = {};
        for (const [file, lines] of Object.entries(screens)) {
            const now = fs.existsSync(path.join(root, file)) ? handStyling(file) : [];
            const still = beyond(lines, beyond(lines, now));
            if (still.length) kept[file] = still;
        }
        write('screens.json', kept);
        const count = (all) => Object.values(all).flat().length;
        console.log(`Taken off: ${count(screens) - count(kept)}. Still styled by hand: ${count(kept)}.`);
    } else if (job === 'approve' && /^D\d+$/.test(decision ?? '') && why) {
        const changed = differences(approvedLook(), sharedLook());
        write('changes.json', [...list('changes.json'), ...changed.map((c) => ({ ...c, decision, why }))]);
        console.log(`Written under ${decision}: ${changed.length}. The review checks that ${decision} is the owner's and says this.`);
    } else {
        console.log('node scripts/look/look.js strike\nnode scripts/look/look.js approve D<number> "<why, in a few words>"');
        process.exitCode = 1;
    }
}

module.exports = { rulesOf, sharedLook, approvedLook, differences, handStyling, styledFiles, beyond, list, read, SHARED };
