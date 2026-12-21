/**
 * SHOW-790: a save that worked is said once, in the frame's saved line ("Removed an absence, Wynn
 * Willowmere on Wed, Dec 16. Saved." with Undo), worded by kvellChangeWords' describeChange. No screen
 * writes its own words for it, and the preview's strip over Kvell doesn't either.
 *
 * How it is checked, so a new screen can't bring the doubling back: every piece of text a screen's code
 * holds (each string, and each template with its ${…} parts) is read with Babel, as the build reads it.
 * A sentence that starts with one of the words the saved line itself starts with (taken from
 * kvellChangeWords' own texts, so the list follows the saved line's words as they change) is the saved
 * line said again, and fails the check, unless it is one of the few listed below, each with why the
 * saved line can't say it. "Saved." is the frame's (kvellAutosave's SAVED, which a screen's line never
 * shows) and is checked the same way.
 */
const fs = require('fs');
const path = require('path');
// Babel's parser, which @babel/core (a dependency here) reads the screens with.
const { parse } = require('@babel/parser');

const root = path.join(__dirname, '..');
const LWC = path.join(root, 'core/screens/lwc');

/** Every text in a file: strings as they are, templates with each ${…} as "${}". */
function texts(file) {
    const ast = parse(fs.readFileSync(file, 'utf8'), { sourceType: 'module', plugins: ['decorators'] });
    const out = [];
    const walk = (node) => {
        if (!node || typeof node !== 'object') return;
        if (Array.isArray(node)) return node.forEach(walk);
        if (node.type === 'StringLiteral') out.push(node.value);
        if (node.type === 'TemplateLiteral') out.push(node.quasis.map((q) => q.value.cooked ?? q.value.raw).join('${}'));
        for (const key of Object.keys(node)) if (key !== 'loc' && key !== 'leadingComments' && key !== 'trailingComments') walk(node[key]);
    };
    walk(ast.program);
    return out;
}

/** The words the saved line starts its sentences with, from describeChange's own texts, and its "Saved". */
function lineVerbs() {
    const verbs = new Set(['Saved']);
    for (const t of texts(path.join(LWC, 'kvellChangeWords/kvellChangeWords.js'))) {
        const m = /^([A-Z][a-z]+)(?: |\$\{\})/.exec(t);
        if (m) verbs.add(m[1]);
    }
    // "Not approved: …" names a decision, but a sentence starting "Not" on a screen is a refusal or a hold
    // ("Not saved yet", "Not set aside: …"), which is the screen's to say.
    verbs.delete('Not');
    return verbs;
}

/**
 * What a screen may still say that starts as the saved line does, each with why the saved line can't
 * say it. An entry that no longer matches anything fails the check too, so the list can't go stale.
 */
const ALLOWED = [
    ['kvellAutosave/kvellAutosave.js', 'Saved.', "SAVED: the frame's own word, which a screen's line never shows (lineWords)"],
    ['kvellWhoOpens/kvellWhoOpens.js', 'Saved.', 'SETUP-101: who may open a location is not offered to Undo, so the saved line never says it'],
    ['kvellImport/kvellImport.js', 'Saved.', "IMPORT: an import saves in many parts; the saved line names only its last part, the screen the whole import's outcome"],
    ['kvellImport/kvellImport.js', 'Saved ${}, from ${}.', 'IMPORT-15: the rows of each part of an import, which the saved line never lists'],
    ['kvellImport/kvellImport.js', 'Skipped the sheet "${}" in ${}.', 'IMPORT: a sheet not read, nothing saved'],
    ['kvellWriteMessage/kvellWriteMessage.js', 'Added ${}, ready to send.', 'MSG-49: messages written are never offered to Undo, so the saved line never says it'],
    ['kvellWriteMessage/kvellWriteMessage.js', 'Added ${} from ${}${}.', 'a form helper: teachers added to the list being written, nothing saved'],
    ['kvellSetup/kvellSetup.js', 'Added ${}, but not saved yet.', 'SHOW-134: a hold, not a save'],
    ['kvellSetup/kvellSetup.js', 'Removed ${}, but not saved yet.', 'SHOW-134: a hold, not a save'],
    ['kvellSetup/kvellSetup.js', 'Turned off, Kvell starts', 'a hint for a setting, not a save'],
    ['kvellSetup/kvellSetup.js', 'Turned on, a ${}', 'a hint for a setting, not a save'],
    ['kvellLeave/leaveRequests.js', 'Accepted: ', "the request's own state in its panel, not a save just made"],
    ['kvellLeave/leaveRequests.js', 'Sent with ${}', "a request's notice check, not a save"],
    ['kvellAcceptPlan/kvellAcceptPlan.js', 'Accepted. ${}', 'LEAVE-22: which days were recorded and skipped, with Open in Coverage; the saved line only counts them'],
    ['kvellGrid/kvellGrid.js', 'Took ${} out of ', "ACT-77: said in the room's pop-up, open over the saved line"],
    ['kvellGrid/kvellGrid.js', 'Removed: ${}', "ACT-18: said in the room's pop-up, open over the saved line"],
    ['kvellStandIn/kvellStandIn.js', 'Took ${} out of ', "SHOW-161: said in the person's pop-up, open over the saved line"],
    ['kvellStandIn/kvellStandIn.js', 'Put ${} in for ', "SHOW-161: said in the person's pop-up, open over the saved line"],
    ['kvellStandInDay/kvellStandInDay.js', 'Put ${} in for ', "SHOW-161: said in the person's pop-up, open over the saved line"],
    ['kvellStandInDay/kvellStandInDay.js', 'Took ${} out of ', "SHOW-161: said in the person's pop-up, open over the saved line"],
    ['kvellSchoolYear/kvellSchoolYear.js', 'Saved ${} on ${}${}.', 'ACT-75: the covers a changed placing took off with it, which the saved line only counts'],
    ['kvellSchoolYear/kvellSchoolYear.js', 'Removed ${} on every ', 'ACT-75: the covers a removed placing took with it, which the saved line only counts'],
    ['kvellSchoolYear/kvellSchoolYear.js', 'Removed ${} from ${}${}.', 'ACT-75: the covers a removed placing took with it, which the saved line only counts']
];

/** Every screen file (not tests), as `folder/file.js`, the wording module itself left out. */
function screenFiles() {
    const out = [];
    for (const dir of fs.readdirSync(LWC)) {
        const full = path.join(LWC, dir);
        if (dir === 'kvellChangeWords' || !fs.statSync(full).isDirectory()) continue;
        for (const f of fs.readdirSync(full)) if (f.endsWith('.js')) out.push(`${dir}/${f}`);
    }
    return out;
}

describe('SHOW-790 one place says a save worked: the frame\'s saved line', () => {
    test('SHOW-790 no screen says again what the saved line says, beyond what is listed with why', () => {
        const verbs = lineVerbs();
        expect(verbs.has('Removed') && verbs.has('Added') && verbs.has('Set')).toBe(true); // read from the saved line's words
        const found = [];
        const used = new Set();
        for (const file of screenFiles()) {
            for (const t of texts(path.join(LWC, file))) {
                const m = /^([A-Z][a-z]+)[ :.]/.exec(t);
                if (!m || !verbs.has(m[1]) || !/\.$/.test(t.trim())) continue;
                const allowed = ALLOWED.findIndex(([f, start]) => f === file && t.startsWith(start));
                if (allowed >= 0) used.add(allowed);
                else found.push(`${file}: ${t}`);
            }
        }
        // A save that worked is the saved line's to say: route it there (describeChange) instead.
        expect(found).toEqual([]);
        expect(ALLOWED.filter((_, i) => !used.has(i)).map(([f, start]) => `${f}: ${start}`)).toEqual([]);
    });

    test('SHOW-790 the saved line is the frame\'s alone: only it adds "Saved." to what was done', () => {
        const withSaved = screenFiles().filter((file) => texts(path.join(LWC, file)).some((t) => /. Saved\.$/.test(t)));
        expect(withSaved).toEqual(['kvellApp/kvellApp.js']);
    });

    test('SHOW-790 the preview\'s strip over Kvell (the preview and the trial) says nothing of a save', () => {
        // What the preview does with a save's answer (its 'save' listener) never writes the strip (#status).
        const ast = parse(fs.readFileSync(path.join(root, 'core/preview/app.js'), 'utf8'), { sourceType: 'module' });
        const listeners = [];
        const writes = [];
        const walk = (node, inSave) => {
            if (!node || typeof node !== 'object') return;
            if (Array.isArray(node)) return node.forEach((n) => walk(n, inSave));
            const save = node.type === 'CallExpression' && node.callee.property?.name === 'addEventListener' && node.arguments[0]?.value === 'save';
            if (save) listeners.push(node);
            if (inSave && node.type === 'AssignmentExpression' && node.left.type === 'MemberExpression' && node.left.object.name === 'status') writes.push(node.loc.start.line);
            for (const key of Object.keys(node)) if (key !== 'loc') walk(node[key], inSave || save);
        };
        walk(ast.program, false);
        expect([listeners.length, writes]).toEqual([1, []]);
        expect(texts(path.join(root, 'core/preview/app.js'))).not.toContain('Saved.');
        // The parts in Salesforce, on one computer and on Cloudflare share the Salesforce frame, which has no strip.
        for (const app of ['windows/app.js', 'cloudflare/app.js']) expect(texts(path.join(root, app)).filter((t) => /^Saved\b/.test(t))).toEqual([]);
    });
});
