/**
 * SHOW-800, MSG-800: the shared screens (core/screens/lwc) name no part. What is true of one part alone (how
 * Email goes, whose step puts the form online, access through the part's own settings) comes from
 * `c/kvellPart`, which each part gives in its own file with the same keys: Salesforce's component
 * (salesforce/force-app/main/default/lwc/kvellPart), windows/part.ts, cloudflare/part.ts and
 * core/preview/part.js (the preview and the trial site), handed to the screens by core/build/screens.mjs.
 *
 * The text read is every string and template text in the screens' JavaScript (imports and comments
 * left out) and every line of their templates (comments left out), so words passed on from a part's
 * own refusal at run time are never read here, and are fine.
 */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const { readSource } = require('./lib/sourceFiles');
/** A file's text; a `.ts` file as the JavaScript it is (types erased, T30), as that is what the scans read. */
const read = (...p) => {
    const file = path.join(root, ...p);
    return /\.html$|\.css$/.test(file) ? fs.readFileSync(file, 'utf8') : readSource(file);
};
const LWC = path.join('core', 'screens', 'lwc');
/**
 * A part named, or one part's own way of working: everything SHOW-800 lists (Salesforce, Cloudflare, Windows,
 * one computer, a part's skill), with the platforms a part runs on or may (Microsoft 365) and Salesforce's own words.
 */
const NAMES_A_PART = /salesforce|cloudflare|windows|one computer|this computer|microsoft 365|office 365|\bm365\b|\bskills?\b|deploy-to-org|\bapex\b|\bthe org\b|\borg's\b/i;
/** Text that names a part but is never shown: each with why. */
const NOT_SHOWN = {
    // The value Salesforce keeps for the Email channel, read from and written to the records.
    'core/screens/lwc/kvellRecords/kvellRecords.ts': ['Salesforce Email'],
    // The reason the move's calls give for someone opening a location by the part's own settings; what is shown for it is c/kvellPart's.
    'core/screens/lwc/kvellMoveWords/kvellMoveWords.ts': ['salesforce']
};
const PARTS = {
    salesforce: 'salesforce/force-app/main/default/lwc/kvellPart/kvellPart.ts',
    windows: 'windows/part.ts',
    cloudflare: 'cloudflare/part.ts',
    preview: 'core/preview/part.js'
};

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

/** What names a part in one screen file: "file:line: text". */
function partNamed(file) {
    const source = read(file);
    const texts = /\.[jt]s$/.test(file)
        ? textsOf(source)
        : source.replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, '')).split('\n').map((text, i) => ({ line: i + 1, text }));
    const allowed = Object.entries(NOT_SHOWN).filter(([f]) => f === file).flatMap(([, t]) => t);
    return texts.filter((t) => NAMES_A_PART.test(t.text) && !allowed.includes(t.text)).map((t) => `${file}:${t.line}: ${t.text.trim()}`);
}

test('SHOW-800 no shared screen names a part or says one part\'s own way of working; that comes from c/kvellPart', () => {
    const files = screenFiles();
    expect(files.length).toBeGreaterThan(100);
    expect(files.flatMap(partNamed)).toEqual([]);
    // Each exception is still there, so none outlives what it excuses.
    for (const [file, texts] of Object.entries(NOT_SHOWN)) for (const t of texts) expect(textsOf(read(file)).map((x) => x.text)).toContain(t);
});

/** The ways to send no part has yet, and the words for a way not available here: said by the shared piece alone. */
const WAY_WORDS = /\b(Outlook|Vonage|Microsoft Teams)\b|available now/; // the keys (outlook, vonage, teams) are names in code, never shown
const SHARED_WAYS = 'core/screens/lwc/kvellMessages/kvellMessages.ts';

test('MSG-800 no screen but the shared piece names a way to send that isn\'t built, says "not available now", or reads the part\'s ways itself', () => {
    const files = screenFiles().filter((f) => f !== SHARED_WAYS);
    const named = files.flatMap((file) => {
        const source = read(file);
        const texts = /\.[jt]s$/.test(file) ? textsOf(source) : source.replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, '')).split('\n').map((text, i) => ({ line: i + 1, text }));
        return texts.filter((t) => WAY_WORDS.test(t.text)).map((t) => `${file}:${t.line}: ${t.text.trim()}`);
    });
    expect(named).toEqual([]);
    // Which ways the part has is read in the shared piece only; every screen asks it (canSendBy, wayLabel, notAvailableLine).
    expect(files.filter((f) => /\.[jt]s$/.test(f) && /PART\.channels/.test(read(f)))).toEqual([]);
    expect(read(SHARED_WAYS)).toMatch(/ALL_CHANNELS\.filter\(\(c\) => PART\.channels\.includes\(c\)\)/);
});

test('SHOW-800 the guard catches a part named in a script or a template', () => {
    const said = (source) => textsOf(source).map((t) => [t.line, t.text]);
    expect(said("import x from '@salesforce/apex/A.b';\n// Salesforce\nconst a = `sent through ${b ? 'Cloudflare' : `${c}`}.`;"))
        .toEqual([[3, 'sent through '], [3, 'Cloudflare'], [3, ''], [3, ''], [3, '.']]);
    expect(said("/** Salesforce\n */ const a = x / 2 / y, r = /it's \\/[/]/g.test(\"Windows\");")).toEqual([[2, 'Windows']]);
    expect(partNamed('core/screens/lwc/kvellSetup/kvellSetup.ts')).toEqual([]);
    for (const words of ['Kvell on one computer', 'Sign in with Microsoft 365', 'Use the deploy-to-org skill', 'Kvell on Cloudflare', 'Windows only']) expect([words, NAMES_A_PART.test(words)]).toEqual([words, true]);
});

test('SHOW-800 every part gives c/kvellPart the same words, and every build hands the screens its own', () => {
    const parts = Object.fromEntries(Object.entries(PARTS).map(([name, file]) => [name, require(path.join(root, file)).PART]));
    for (const [name, part] of Object.entries(parts)) {
        expect([name, Object.isFrozen(part), Object.keys(part).sort()]).toEqual([name, true, ['channels', 'emailHow', 'emailIn', 'formNotOnline', 'hostCopies', 'move', 'otherAccess', 'people']]);
        // D276: Copy is everywhere; a way no part has built is in none.
        expect([name, part.channels.includes('copy'), part.channels.every((c) => ['email', 'copy'].includes(c))]).toEqual([name, true, true]);
        expect([name, typeof part.emailHow, typeof part.otherAccess, typeof part.formNotOnline('co-op'), typeof part.hostCopies]).toEqual([name, 'string', 'string', 'string', 'string']);
        expect(part.formNotOnline('co-op')).toContain("your co-op's own step");
        // People and access: every line is there to say, and nothing is said of what a part doesn't look up.
        expect([name, Object.isFrozen(part.people), Object.keys(part.people).sort()]).toEqual([name, true, ['fromAccount', 'late', 'left', 'nameOut', 'nameStays', 'notListed', 'outside', 'removing', 'stays']]);
        expect([name, part.people.outside(null).length, part.people.stays('Jordan').length, part.people.left({})]).toEqual([name, 1, 1, []]);
        expect([name, part.people.outside(null)[0]]).toEqual([name, expect.stringContaining("Kvell can't stop them.")]);
    }
    // A center's move: the same words to say on each part that has one, and the preview plays either by what its page holds.
    const moves = Object.fromEntries(['salesforce', 'cloudflare'].map((name) => [name, parts[name].move()]));
    expect(Object.keys(moves.cloudflare).sort()).toEqual(Object.keys(moves.salesforce).sort());
    expect(parts.windows.move()).toBeNull();
    expect([parts.preview.move({ salesforce: {} }), parts.preview.move({ cloudflare: {} })]).toEqual([moves.salesforce, moves.cloudflare]);
    expect(JSON.stringify(moves.salesforce)).not.toMatch(/cloudflare/i);
    expect(JSON.stringify(moves.cloudflare)).not.toMatch(/salesforce/i);
    // What is to be taken out of a group is described, and what must stay in it is named.
    const out = moves.salesforce.left({ What: 'oldPermission', name: 'Morgan Example', place: '', group: 'Office Staff' });
    expect(out.byHand).toBe(true);
    expect(out.lines.join(' ')).toContain('take out the Kvell permission set that isn\'t "Kvell Admin" or "Kvell Time Off Form"');
    // What each part says of Email (Setup's ways to send).
    expect(Object.fromEntries(Object.entries(parts).map(([name, part]) => [name, [part.channels, part.emailIn, part.emailHow]]))).toEqual({
        salesforce: [['email', 'copy'], true, 'Email is sent through Salesforce, which has a daily limit.'],
        windows: [['copy'], false, ''],
        cloudflare: [['copy'], false, ''],
        // D276: the preview and the trial imitate Salesforce's ways, saying nothing of how (D228).
        preview: [['email', 'copy'], true, '']
    });
    // Only Salesforce's words name Salesforce.
    for (const name of ['windows', 'cloudflare', 'preview']) expect(`${name}: ${[...Object.values(parts[name]), ...Object.values(parts[name].people)].map((w) => (typeof w === 'function' ? w('center') : w)).join(' ')}`).not.toMatch(/salesforce|deploy-to-org/i);
    // The screens take Salesforce's component under Jest and in Salesforce.
    expect(require('c/kvellPart').PART).toBe(parts.salesforce);
    // Each build outside Salesforce names its part's file (core/build/screens.mjs refuses a build without one).
    expect(read('core/build/screens.mjs')).toMatch(/if \(!part\) throw/);
    const builds = { 'windows/rollup.config.mjs': [PARTS.windows], 'cloudflare/rollup.config.mjs': [PARTS.cloudflare, PARTS.cloudflare], 'core/preview/rollup.config.mjs': [PARTS.preview], 'cloudflare/trial/rollup.config.mjs': [PARTS.preview] };
    for (const [config, want] of Object.entries(builds)) expect([config, [...read(config).matchAll(/part: '([^']+)'/g)].map((m) => m[1])]).toEqual([config, want]);
});
