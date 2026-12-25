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
const { readSource } = require('./lib/sourceFiles');
// Babel's parser, which @babel/core (a dependency here) reads the screens with.
const { parse } = require('@babel/parser');

const root = path.join(__dirname, '..');
const LWC = path.join(root, 'core/screens/lwc');

/** Every text in a script: strings as they are, templates and joined strings with each ${…} or other part as "${}". */
function scriptTexts(source) {
    const ast = parse(source, { sourceType: 'module', plugins: ['decorators'] });
    const out = [];
    const joined = (node) =>
        node.type === 'StringLiteral' ? node.value
            : node.type === 'TemplateLiteral' ? node.quasis.map((q) => q.value.cooked ?? q.value.raw).join('${}')
                : node.type === 'BinaryExpression' && node.operator === '+' ? joined(node.left) + joined(node.right)
                    : '${}';
    // The parts a joined string is made of that aren't its words: read on their own.
    const leaves = (node) => (node.type === 'BinaryExpression' && node.operator === '+' ? [...leaves(node.left), ...leaves(node.right)] : [node]);
    const walk = (node) => {
        if (!node || typeof node !== 'object') return;
        if (Array.isArray(node)) return node.forEach(walk);
        if (node.type === 'StringLiteral' || node.type === 'TemplateLiteral' || (node.type === 'BinaryExpression' && node.operator === '+')) {
            // 'Absence ' + 'removed.' or name + ' removed.' read as the one sentence it makes.
            out.push(joined(node));
            for (const leaf of leaves(node)) {
                if (leaf.type === 'TemplateLiteral') walk(leaf.expressions);
                else if (leaf.type !== 'StringLiteral') walk(leaf);
            }
            return;
        }
        for (const key of Object.keys(node)) if (key !== 'loc' && key !== 'leadingComments' && key !== 'trailingComments') walk(node[key]);
    };
    walk(ast.program);
    return out;
}

/** Every text an LWC template shows: the words between its tags, each {binding} as "${}". */
function templateTexts(source) {
    return source
        .replace(/<!--[\s\S]*?-->/g, '')
        .split(/<[^>]*>/)
        .map((t) => t.replace(/\{[^}]*\}/g, '${}').replace(/\s+/g, ' ').trim())
        .filter(Boolean);
}

/** @param {string} file a path ending .ts or .html (a `.ts` is read as the JavaScript it builds to) */
function texts(file) {
    return file.endsWith('.html') ? templateTexts(fs.readFileSync(file, 'utf8')) : scriptTexts(readSource(file));
}

/** The words the saved line starts its sentences with, from describeChange's own texts, and its "Saved". */
function lineVerbs() {
    const verbs = new Set(['Saved']);
    for (const t of texts(path.join(LWC, 'kvellChangeWords/kvellChangeWords.ts'))) {
        // "Removed ${…}", "Set aside …", and a verb chosen on its own ('Placed', 'Recorded').
        const m = /^([A-Z][a-z]+)(?: |\$\{\})/.exec(t) ?? /^([A-Z][a-z]+ed)$/.exec(t);
        if (m) verbs.add(m[1]);
    }
    // "Not approved: …" names a decision, but a sentence starting "Not" on a screen is a refusal or a hold
    // ("Not saved yet", "Not set aside: …"), which is the screen's to say.
    verbs.delete('Not');
    return verbs;
}

/**
 * Whether a sentence says a save worked, as the saved line would: it starts with one of the saved line's
 * words ("Removed …", "Saved …"), or ends with one ("Absence removed.", "${} saved."), or says who now
 * covers ("Cara is now covering Toddlers."). A refusal or a hold ("wasn't saved", "not saved yet") and
 * what was already so ("1 day already recorded.") say no such thing.
 * @param {string} sentence
 * @param {Set<string>} verbs
 */
function saysSaved(sentence, verbs) {
    const t = sentence.trim();
    if (!/\.$/.test(t)) return false;
    // A refusal or a hold: "wasn't removed", "Added Snow, but not saved yet."
    if (/\bnot\b|n't\b/i.test(t)) return false;
    if (/\bnow covering\b/i.test(t)) return true;
    const first = /^([A-Z][a-z]+)[ :.]/.exec(t);
    if (first && verbs.has(first[1])) return true;
    // What was so before, or isn't: "1 day already recorded.", "Nothing changed."
    if (/\b(?:never|nothing|no|already|yet)\b/i.test(t)) return false;
    // "… removed." or "… was removed." reports a save; "Past days are kept." or "what's marked." says how things are.
    const last = /(?:^|[\s}])(?:(\S+) )?([a-z]+)\.$/.exec(t);
    if (last && /^(?:is|are|be|been|being|has|have|can|will|it's|what's)$/i.test(last[1] ?? '')) return false;
    if (last) last[1] = last[2];
    return Boolean(last && [...verbs].some((v) => v.toLowerCase() === last[1]));
}

/** Each sentence of a text: "Saved. Undo" is two. */
function sentences(text) {
    return text.split(/(?<=\.)\s+/);
}

/**
 * What a screen may still say that starts as the saved line does, each with why the saved line can't
 * say it. An entry that no longer matches anything fails the check too, so the list can't go stale.
 */
const ALLOWED = [
    // Saves the saved line never says, since they can't be undone (SHOW-134): said where they were made.
    ['kvellAutosave/kvellAutosave.ts', 'Saved.', "SAVED: the frame's own word, which a screen's line never shows (lineWords)"],
    ['kvellApp/kvellApp.ts', 'Saved.', "the frame's saved line itself"],
    ['kvellWhoOpens/kvellWhoOpens.ts', 'Saved.', 'SETUP-101: who may open a location is not offered to Undo, so the saved line never says it'],
    ['kvellWhoOpens/kvellWhoOpens.ts', '${} was saved.', 'SETUP-101: as above, each part of it'],
    ['kvellImport/kvellImport.ts', 'Saved.', "IMPORT: an import saves in many parts; the saved line names only its last part, the screen the whole import's outcome"],
    ['kvellImport/kvellImport.ts', 'Saved ${}, from ${}.', 'IMPORT-15: the rows of each part of an import, which the saved line never lists'],
    ['kvellWriteMessage/kvellWriteMessage.ts', 'Added ${}, ready to send.', 'MSG-49: messages written are never offered to Undo, so the saved line never says it'],
    ['kvellToSend/kvellToSend.ts', '${} sent.', 'MSG: sending is never offered to Undo, so the saved line never says it'],
    ['kvellSave/kvellSave.ts', 'The ${} were sent.', 'MSG: a send whose answer was lost, found sent; never offered to Undo'],
    ['kvellFormLink/kvellFormLink.ts', 'A new link was made.', 'LEAVE: the form link is made outside the history (needformlink), so the saved line never says it'],
    ['kvellFormLink/kvellFormLink.ts', 'The link was made.', 'LEAVE: as above'],
    ['kvellSalesforceApp/kvellSalesforceApp.ts', '${} was removed.', "ACCESS-48: a location removed takes its history with it, so there's no saved line for it"],
    ['kvellTimeOffForm/kvellTimeOffForm.ts', 'Thanks, your request was sent.', "D65: the teachers' form, with no frame and no saved line"],
    // The first setup stands in place of the whole frame (D190), so no saved line shows while it runs.
    ['kvellFirstSetup/kvellFirstSetup.ts', '${} saved.', 'D190: the first setup has no saved line'],
    ['kvellFirstSetup/kvellFirstSetup.ts', '${} added.', 'D190: the first setup has no saved line'],
    ['kvellFirstSetup/kvellFirstSetup.ts', '${} placed.', 'D190: the first setup has no saved line'],
    // What a save did beyond itself, which the saved line only counts or doesn't know.
    ['kvellAcceptPlan/kvellAcceptPlan.ts', 'Removed ${} (${}).', "LEAVE-27: which days a canceled earlier request's absences were on; the saved line names only the accept"],
    ['kvellLeave/kvellLeave.ts', '${} was recorded.', "LEAVE-60: an absence whose save had no answer, found in the records later; the frame said it couldn't tell"],
    ['kvellImport/kvellImport.ts', 'Skipped the sheet "${}" in ${}.', 'IMPORT: a sheet not read, nothing saved'],
    ['kvellImport/importPlan.ts', 'Row ${}: template example, skipped.', 'IMPORT: a row not read, nothing saved'],
    // Said inside a pop-up, which sits over the saved line while open.
    ['kvellGrid/kvellGrid.ts', 'Took ${} out of ', "ACT-77: said in the room's pop-up, open over the saved line"],
    ['kvellGrid/kvellGrid.ts', 'Removed: ${}', "ACT-18: said in the room's pop-up, open over the saved line"],
    ['kvellStandIn/kvellStandIn.ts', 'Took ${} out of ', "SHOW-161: said in the person's pop-up, open over the saved line"],
    ['kvellStandIn/kvellStandIn.ts', 'Put ${} in for ', "SHOW-161: said in the person's pop-up, open over the saved line"],
    ['kvellStandInDay/kvellStandInDay.ts', 'Put ${} in for ', "SHOW-161: said in the person's pop-up, open over the saved line"],
    ['kvellStandInDay/kvellStandInDay.ts', 'Took ${} out of ', "SHOW-161: said in the person's pop-up, open over the saved line"],
    // The move to People and access: its answers are kept with its draft, outside the history, so the saved line never says any of it.
    ['kvellMove/kvellMove.ts', 'Added.', 'access-move.md: someone added to the draft of a move'],
    ['kvellMoveWords/kvellMoveWords.ts', 'Let in to ${}.', 'access-move.md: an answer to choose, not a save'],
    ['kvellMoveWords/kvellMoveWords.ts', 'Changed outside People and access.', 'access-move.md: what became of a location since the move, by someone else'],
    ['kvellMoveWords/kvellMoveWords.ts', 'Changed in People and access ${}${}.', 'access-move.md: as above'],
    // Not a save at all: how things stand, an instruction, a hint, or a copy to the clipboard.
    ['kvellGrid/kvellGrid.ts', 'Marked fine ${}.', "SHOW-60: a room's state, read out with it"],
    ['kvellTeacherWeek/kvellTeacherWeek.ts', 'Changed for this day only.', "a block's state, in its hint"],
    ['kvellTeacherWeek/kvellTeacherWeek.ts', 'Put back on Coverage.', 'an instruction (a day switched, still to come)'],
    ['kvellTeacherWeek/kvellTeacherWeek.ts', 'Put it back on Coverage, then', 'an instruction'],
    ['kvellTeacherWeek/kvellTeacherWeek.ts', 'Put it back to usual below, then', 'an instruction'],
    ['kvellShiftSwitch/kvellShiftSwitch.ts', 'Put that switch back first.', 'an instruction'],
    ['kvellSetup/kvellSetup.html', 'Turned on, ', 'a hint for a setting'],
    ['kvellSetup/kvellSetup.ts', 'Turned off, Kvell starts', 'a hint for a setting'],
    ['kvellSetup/kvellSetup.ts', 'Turned on, a ${}', 'a hint for a setting'],
    ['kvellLeave/leaveRequests.ts', 'Accepted: ', "the request's own state in its panel, not a save just made"],
    ['kvellLeave/leaveRequests.ts', 'Sent with ${}', "a request's notice check, not a save"],
    ['kvellWriteMessage/kvellWriteMessage.ts', 'Added ${} from ${}${}.', 'a form helper: teachers added to the list being written, nothing saved'],
    ['kvellFormLink/kvellFormLink.ts', 'Copied.', 'copied to the clipboard, nothing saved'],
    ['kvellLeave/kvellLeave.ts', 'Copied.', 'copied to the clipboard, nothing saved'],
    ['kvellToSend/kvellToSend.ts', 'Copied.', 'copied to the clipboard, nothing saved'],
    ['kvellHome/kvellHome.ts', 'Plan copied.', 'copied to the clipboard, nothing saved']
];

/** Every screen file (not tests), scripts and templates, as `folder/file`, the wording module itself left out. */
function screenFiles() {
    const out = [];
    for (const dir of fs.readdirSync(LWC)) {
        const full = path.join(LWC, dir);
        if (dir === 'kvellChangeWords' || !fs.statSync(full).isDirectory()) continue;
        for (const f of fs.readdirSync(full)) if (/\.[jt]s$/.test(f) || f.endsWith('.html')) out.push(`${dir}/${f}`);
    }
    return out;
}

/** Each sentence in these texts that says a save worked, as `file: sentence`, with which allowed ones it used. */
function doubled(file, list, verbs, used = new Set()) {
    const found = [];
    for (const t of list) {
        for (const sentence of sentences(t)) {
            if (!saysSaved(sentence, verbs)) continue;
            const allowed = ALLOWED.findIndex(([f, start]) => f === file && sentence.trim().startsWith(start));
            if (allowed >= 0) used.add(allowed);
            else found.push(`${file}: ${sentence.trim()}`);
        }
    }
    return found;
}

describe('SHOW-790 one place says a save worked: the frame\'s saved line', () => {
    const verbs = lineVerbs();

    test('SHOW-790 the check reads the saved line\'s own words', () => {
        expect(['Removed', 'Added', 'Set', 'Moved', 'Saved', 'Recorded', 'Placed'].filter((v) => !verbs.has(v))).toEqual([]);
    });

    test('SHOW-790 the check catches a save said again, in a script or a template, however it is worded', () => {
        const js = `
            const absence = 'Absence';
            export const a = 'Absence removed.';
            export const b = \`\${absence} removed.\`;
            export const c = 'Cara is now covering Toddlers.';
            export const d = name + ' saved.';
            export const e = \`Removed \${absence}.\`;
            export const f = 'Saved.';`;
        const html = '<template><p class="note">Absence removed.</p><p>{name} is now covering {room}.</p><span>{teacher} added. Undo</span></template>';
        expect(doubled('x/x.js', scriptTexts(js), verbs)).toEqual([
            'x/x.js: Absence removed.',
            'x/x.js: ${} removed.',
            'x/x.js: Cara is now covering Toddlers.',
            'x/x.js: ${} saved.',
            'x/x.js: Removed ${}.',
            'x/x.js: Saved.'
        ]);
        expect(doubled('x/x.html', templateTexts(html), verbs)).toEqual(['x/x.html: Absence removed.', 'x/x.html: ${} is now covering ${}.', 'x/x.html: ${} added.']);
        // A refusal, a hold, and what was so before say nothing of a save that worked.
        const fine = "export const g = ['Absence wasn\\'t removed.', 'Not saved yet.', '1 day already recorded.', 'Saving…', 'Open it again to finish.'];";
        expect(doubled('x/x.js', scriptTexts(fine), verbs)).toEqual([]);
    });

    test('SHOW-790 no screen says again what the saved line says, beyond what is listed with why', () => {
        const used = new Set();
        const found = screenFiles().flatMap((file) => doubled(file, texts(path.join(LWC, file)), verbs, used));
        // A save that worked is the saved line's to say: hand the frame the change (describeChange words it) instead.
        expect(found).toEqual([]);
        expect(ALLOWED.filter((_, i) => !used.has(i)).map(([f, start]) => `${f}: ${start}`)).toEqual([]);
    });

    test('SHOW-790 the saved line is the frame\'s alone: only it adds "Saved." to what was done', () => {
        const withSaved = screenFiles().filter((file) => texts(path.join(LWC, file)).some((t) => /. Saved\.$/.test(t)));
        expect(withSaved).toEqual(['kvellApp/kvellApp.ts']);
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
        for (const app of ['windows/app.ts', 'cloudflare/app.ts']) expect(texts(path.join(root, app)).filter((t) => /^Saved\b/.test(t))).toEqual([]);
    });
});
