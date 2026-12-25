/**
 * The text a screen's files hold, for the tests that read what screens may say (scripts/partWords.test.js,
 * scripts/kinds.test.js): the screens' files, and the strings and template text in a script.
 */
const fs = require('fs');
const path = require('path');

const { readSource } = require('./sourceFiles');
const root = path.join(__dirname, '..', '..');
const LWC = path.join('core', 'screens', 'lwc');

/** Every screen file (not its tests), by its path from the repository. */
function screenFiles(dir = LWC) {
    return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) => {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) return e.name === '__tests__' ? [] : screenFiles(p);
        return /\.(js|ts|html)$/.test(e.name) ? [p.split(path.sep).join('/')] : [];
    });
}

/**
 * The strings and template text a script holds, with their lines, leaving out comments and import paths.
 * A small reader of JavaScript's own marks: quotes, template text (with `${}` inside), comments and
 * regular expressions (a `/` where a value can't end starts one).
 */
function textsOf(source) {
    const found = [];
    let i = 0;
    let line = 1;
    let last = ''; // the last word or mark read, to tell a regular expression from a division
    const lineAt = (from, to) => (line += (source.slice(from, to).match(/\n/g) ?? []).length);
    const skipQuoted = (end) => {
        let text = '';
        while (i < source.length && source[i] !== end) {
            if (source[i] === '\\') {
                text += source[i + 1] === 'n' ? '\n' : source[i + 1];
                i += 2;
            } else text += source[i++];
        }
        i++;
        return text;
    };
    // A template from its open quote: its text pieces, and every `${}` read as code.
    const template = () => {
        let text = '';
        let at = line;
        while (i < source.length && source[i] !== '`') {
            if (source[i] === '\\') {
                text += source[i + 1];
                i += 2;
            } else if (source[i] === '$' && source[i + 1] === '{') {
                found.push({ line: at, text });
                text = '';
                i += 2;
                code('}');
                at = line;
            } else {
                if (source[i] === '\n') line++;
                text += source[i++];
            }
        }
        i++;
        found.push({ line: at, text });
    };
    const code = (close) => {
        let depth = 0;
        while (i < source.length) {
            const c = source[i];
            if (c === '/' && source[i + 1] === '/') {
                while (i < source.length && source[i] !== '\n') i++;
            } else if (c === '/' && source[i + 1] === '*') {
                const end = source.indexOf('*/', i + 2);
                lineAt(i, end);
                i = end + 2;
            } else if (c === "'" || c === '"') {
                const at = line;
                i++;
                const text = skipQuoted(c);
                if (last !== 'from' && last !== 'import') found.push({ line: at, text });
                last = 'string';
            } else if (c === '`') {
                i++;
                template();
                last = 'string';
            } else if (c === '/' && !/^([\w$]+|[)\]])$/.test(last) || c === '/' && /^(return|typeof|case|in|of|void|delete|throw|new|yield|await)$/.test(last)) {
                i++;
                let inClass = false;
                while (i < source.length && (source[i] !== '/' || inClass)) {
                    if (source[i] === '\\') i++;
                    else if (source[i] === '[') inClass = true;
                    else if (source[i] === ']') inClass = false;
                    i++;
                }
                i++;
                while (/[a-z]/.test(source[i] ?? '')) i++;
                last = ')';
            } else if (/[\w$]/.test(c)) {
                const word = /^[\w$]+/.exec(source.slice(i))[0];
                i += word.length;
                last = word;
            } else {
                if (c === '\n') line++;
                else if (!/\s/.test(c)) {
                    if (c === '{') depth++;
                    if (c === '}' && depth-- === 0 && close) {
                        i++;
                        return;
                    }
                    last = c;
                }
                i++;
            }
        }
    };
    code(null);
    return found;
}

/** Attributes of a tag that are never shown or read out: names, links between elements, kinds, styling. */
const CODE_ATTRIBUTE = /^(class|id|for|name|type|key|role|slot|style|href|src|target|value|is|tabindex|inputmode|autocomplete|data-.*|aria-(controls|labelledby|describedby|live|haspopup|current|owns)|lwc:.*|for:.*)$/;

/** The text a template shows or has read out: what stands between its tags, and the attributes that name or explain. */
function templateTexts(source) {
    const found = [];
    const html = source.replace(/<!--[\s\S]*?-->/g, '');
    for (const [, tag, text] of html.matchAll(/<([^>]*)>([^<]*)/g)) {
        for (const [, name, value] of tag.matchAll(/([\w:-]+)="([^"]*)"/g)) if (!CODE_ATTRIBUTE.test(name)) found.push(value);
        found.push(text);
    }
    // What is in braces is asked of the script, which is read on its own.
    return found.map((t) => t.replace(/\{[^}]*\}/g, '').replace(/\s+/g, ' ').trim()).filter(Boolean);
}

/** The texts one screen file holds that may be shown: not a name in code ("ageGroup", "room"), a selector or a list of classes. */
function shownTexts(file) {
    if (file.endsWith('.html')) return templateTexts(fs.readFileSync(path.join(root, file), 'utf8'));
    return textsOf(readSource(path.join(root, file))).map((t) => t.text.trim())
        .filter((t) => t && !/^[a-z][^\s]*$/.test(t) && !/\bkv-|\[(aria|data)-/.test(t));
}

/**
 * A sheet's words written out (docs/protocol/kinds.md, KIND-6), with the names only a preschool uses. Not "center", which
 * on People and access means the whole organization, nor "admin", which is also whoever uses Kvell.
 */
const SHEET_WORD = /(?<![\w-])(teachers?|(class)?rooms?|age groups?|child(ren)?|kids?|school|naps?|leads?|assistants?|floats?|substitutes?|ratios?|usual schedules?|planning time|special programs?|toddlers?|infants?|preschool|pre-k)(?![\w-])/i;

/** The texts that write a sheet's word themselves, screen by screen (its folder), in order. */
function fixedWords() {
    const found = {};
    for (const file of screenFiles()) {
        const screen = file.split('/')[3];
        if (screen === 'kvellKinds') continue; // where they belong
        const texts = shownTexts(file).filter((t) => SHEET_WORD.test(t));
        if (texts.length) (found[screen] ??= []).push(...texts);
    }
    return Object.fromEntries(Object.entries(found).map(([screen, texts]) => [screen, texts.sort()]));
}

module.exports = { fixedWords, screenFiles, textsOf, templateTexts, shownTexts };
