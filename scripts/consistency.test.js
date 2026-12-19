/**
 * The same job, the same button, on every screen (the screen audit of 2026-12-17, D179, D180): the
 * checks read every screen's markup, so a new screen or a changed one keeps to them. What a screen
 * works out as it runs (a class from its code) is checked by its own tests.
 */
const fs = require('fs');
const path = require('path');

const lwc = path.join(__dirname, '..', 'core/screens/lwc');
const screens = fs
    .readdirSync(lwc)
    .map((dir) => [dir, path.join(lwc, dir, `${dir}.html`)])
    .filter(([, file]) => fs.existsSync(file))
    .map(([dir, file]) => ({ dir, html: fs.readFileSync(file, 'utf8') }));

/** Each element whose opening tag matches, with everything inside it, its tag's own closing found by counting. */
function elements(html, opening) {
    const found = [];
    for (const m of html.matchAll(opening)) {
        const tag = /^<([a-z0-9-]+)/.exec(m[0])[1];
        const tags = new RegExp(`<${tag}\\b[^>]*>|</${tag}>`, 'g');
        tags.lastIndex = m.index;
        let depth = 0;
        let end = html.length;
        for (const t of html.matchAll(tags)) {
            if (t.index < m.index) continue;
            depth += t[0].startsWith('</') ? -1 : 1;
            if (depth === 0) {
                end = t.index + t[0].length;
                break;
            }
        }
        found.push({ open: m[0], body: html.slice(m.index, end), line: html.slice(0, m.index).split('\n').length });
    }
    return found;
}

/** Every <button> in some markup: its class (as written: a {binding} stays as it is) and its words. */
function buttons(html) {
    return [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)].map((b) => ({
        className: (/\bclass=(?:"([^"]*)"|(\{[^}]*\}))/.exec(b[1]) ?? [])[1] ?? (/\bclass=(\{[^}]*\})/.exec(b[1]) ?? [])[1] ?? '',
        text: b[2].replace(/<[^>]*>/g, '').trim(),
        attrs: b[1]
    }));
}

/** A screen's own code: every .js file in its folder, run or not. */
const codeOf = (dir) =>
    fs
        .readdirSync(path.join(lwc, dir))
        .filter((f) => f.endsWith('.js'))
        .map((f) => fs.readFileSync(path.join(lwc, dir, f), 'utf8'))
        .join('\n');

/** The body of a method or getter (`name(` or `get name(`) in some code, its braces counted; '' when none. */
function bodyOf(code, name, getter = false) {
    const m = new RegExp(`\\n\\s+${getter ? 'get ' : ''}${name}\\([^)]*\\)\\s*\\{`).exec(code);
    if (!m) return '';
    let depth = 0;
    for (let i = m.index + m[0].length - 1; i < code.length; i += 1) {
        if (code[i] === '{') depth += 1;
        if (code[i] === '}') depth -= 1;
        if (depth === 0) return code.slice(m.index, i + 1);
    }
    return '';
}

/**
 * The classes a button set by code can have ({name} or {row.name}): the strings in its getter, or in the
 * property its code builds (`name: …` up to the line's end). null when the code can't be found.
 */
function classesSetBy(code, binding) {
    const name = binding.replace(/[{}]/g, '').split('.').pop();
    const source = bodyOf(code, name, true) || [...code.matchAll(new RegExp(`\\b${name}:([^\\n]*)`, 'g'))].map((m) => m[1]).join('\n');
    if (!source) return null;
    const names = source.match(/\bkv-[\w-]+/g);
    return names ? names.join(' ') : null;
}

/** The opening tag of the innermost element still open at a place in some markup (counting opening and closing tags). */
function openAt(html, at) {
    const open = [];
    for (const t of html.slice(0, at).matchAll(/<(\/?)(div|header|section|span|li|template)\b[^>]*>/g)) {
        if (t[1]) open.pop();
        else if (!t[0].endsWith('/>')) open.push(t[0]);
    }
    return open[open.length - 1] ?? '';
}

/** A button's classes, those its code sets included (every one it may have, run together). */
function classesIn(dir, b) {
    if (!b.className.startsWith('{')) return b.className.split(/\s+/);
    const set = classesSetBy(codeOf(dir), b.className);
    return set === null ? null : set.split(/[\s$]+/);
}

const classes = (b) => b.className.split(/\s+/);
const solid = (b) => classes(b).includes('kv-button') && !['kv-button_secondary', 'kv-button_text'].some((c) => classes(b).includes(c));

// Boxes drawn with the question box's look that hold a form, not a question (the teacher week's Move…
// and Assign cover forms, which the condensing proposals P2 and P10 take up): checked by their own tests.
// Time off's note on a request like an earlier one (LEAVE-26) asks which of two answers, neither a "no".
const NOT_QUESTIONS = [/class="kv-ask block-menu"/, /class="kv-ask assign"/, /class="kv-ask related"/];

test('SHOW-181 every "Are you sure?" is the shared question box: small buttons, the yes first and solid, the no always "Keep"', () => {
    const wrong = [];
    let asked = 0;
    for (const { dir, html } of screens) {
        for (const box of elements(html, /<(?:div|span|section)\b[^>]*\bclass="[^"]*\bkv-ask\b[^"]*"[^>]*>/g)) {
            if (NOT_QUESTIONS.some((n) => n.test(box.open))) continue;
            const inside = buttons(box.body);
            if (!inside.length) continue;
            asked += 1;
            const where = `${dir}.html:${box.line}`;
            for (const b of inside) if (!classes(b).includes('kv-button_small')) wrong.push(`${where}: "${b.text}" isn't small`);
            const no = inside.filter((b) => classes(b).includes('kv-button_secondary'));
            if (no.length !== 1 || no[0].text !== 'Keep') wrong.push(`${where}: the no reads ${no.map((b) => `"${b.text}"`).join(', ') || 'nothing'}, not "Keep"`);
            if (!solid(inside[0])) wrong.push(`${where}: the yes, "${inside[0].text}", isn't first and solid`);
        }
        // An answer asked on its row (a table's or a list's line) keeps the same word: never "Keep it",
        // "Keep these", "Not yet" or "Cancel" for "don't". "Keep mine" and "Keep both" answer a choice, not a no.
        for (const b of buttons(html)) {
            if (/^(?:Keep .+|Not yet)$/.test(b.text) && !['Keep mine', 'Keep both'].includes(b.text)) wrong.push(`${dir}: "${b.text}"`);
            if (b.text === 'Keep' && !['kv-button_secondary', 'kv-button_small'].every((c) => classes(b).includes(c))) wrong.push(`${dir}: a Keep drawn "${b.className}"`);
        }
    }
    expect(asked).toBeGreaterThan(15);
    expect(wrong).toEqual([]);
});

test('SHOW-180 every panel, editor and form closes with the one small outlined "Close", never Collapse or Back', () => {
    const wrong = [];
    let closes = 0;
    for (const { dir, html } of screens) {
        for (const b of buttons(html)) {
            if (/^(?:‹\s*)?(?:Collapse|Back to the day|Back)$/.test(b.text)) wrong.push(`${dir}: "${b.text}" closes something`);
            if (b.text !== 'Close') continue;
            closes += 1;
            if (!['kv-button', 'kv-button_secondary', 'kv-button_small'].every((c) => classes(b).includes(c))) wrong.push(`${dir}: a Close drawn "${b.className}"`);
        }
    }
    expect(closes).toBeGreaterThan(10);
    expect(wrong).toEqual([]);
});

test('SHOW-179 a right-column action card holds at most one solid button, first, the rest outlined and as wide as the column', () => {
    const wrong = [];
    let cards = 0;
    for (const { dir, html } of screens) {
        for (const card of elements(html, /<div\b[^>]*\bclass="[^"]*\bkv-side-actions\b[^"]*"[^>]*>/g)) {
            cards += 1;
            // The card's own buttons, not those inside a box in it: a question asked there (SHOW-181) or
            // Time off's address with its small "Copy the address" (LEAVE-61).
            const inner = card.body.slice(card.open.length, card.body.lastIndexOf('</div>'));
            const own = buttons(inner.replace(/<div\b[\s\S]*?<\/div>/g, ''));
            const fixed = own.filter((b) => !b.className.startsWith('{'));
            const solids = fixed.filter(solid);
            if (solids.length > 1) wrong.push(`${dir}.html:${card.line}: ${solids.length} solid buttons`);
            if (solids.length && own[0] !== solids[0] && !own[0].className.startsWith('{')) wrong.push(`${dir}.html:${card.line}: the solid button isn't first`);
            for (const b of fixed) if (classes(b).includes('kv-button_small') || classes(b).includes('kv-button_text')) wrong.push(`${dir}.html:${card.line}: "${b.text}" isn't a full-width button`);
        }
    }
    expect(cards).toBeGreaterThanOrEqual(5);
    expect(wrong).toEqual([]);
});

// Words a button never says, with the one it says instead.
const RETIRED = {
    Retry: 'Try again',
    'Save a Kvell file': 'Download a Kvell file',
    'Back to today': 'Stop preparing the new year',
    "Back to Kvell's words": "Use Kvell's words",
    "Back to Kvell's wording": "Use Kvell's wording",
    'Read the message': 'Save request'
};

test('SHOW-182 the same job, the same button and word: Try again, Cancel and Change drawn one way; one name for each action', () => {
    const wrong = [];
    for (const { dir, html } of screens) {
        for (const b of buttons(html)) {
            if (RETIRED[b.text]) wrong.push(`${dir}: "${b.text}" (say "${RETIRED[b.text]}")`);
            if (/^(?:Go to|Fix it in|Fix it on) /.test(b.text)) wrong.push(`${dir}: "${b.text}" (going to another screen is "Open in …")`);
            // A row's own Try again in a list (To send's Sent and failed) is a row action, small and outlined (D45).
            if (b.text === 'Try again' && !classes(b).includes('kv-button_small') && !solid(b)) wrong.push(`${dir}: an outlined Try again`);
            if (b.text === 'Cancel' && !classes(b).includes('kv-button_secondary')) wrong.push(`${dir}: a Cancel drawn "${b.className}"`);
            if (b.text === 'Change' && !['kv-button_secondary', 'kv-button_small'].every((c) => classes(b).includes(c))) wrong.push(`${dir}: a Change drawn "${b.className}"`);
        }
    }
    // Labels a screen's code makes: the same words.
    for (const dir of fs.readdirSync(lwc)) {
        for (const file of fs.readdirSync(path.join(lwc, dir)).filter((f) => f.endsWith('.js'))) {
            const code = fs.readFileSync(path.join(lwc, dir, file), 'utf8');
            for (const m of code.matchAll(/['"`](Go to |Fix it (?:in|on) |Retry['"`]|Create \$\{|Back to Kvell)/g)) wrong.push(`${dir}/${file}: ${m[1]}`);
        }
    }
    expect(wrong).toEqual([]);
});

test('SHOW-183 the same state in the same words: Fully staffed, "No … yet.", "Give the … a name.", "Use N characters or fewer."', () => {
    const retired = /['"`](All covered|Covered all day|None yet\.|Enter a name\.|Type a name\.|A name can be at most)/g;
    // Any too-long message in another form ("Keep the note to 255 characters.", "Keep each … to …"): every
    // string saying "characters." must be "Use N characters or fewer." (with " in each …" at most).
    const tooLong = /['"`]([^'"`\n]*\bcharacters\b[^'"`\n]*\.)['"`]/g;
    const fine = /^(?:Use (?:\$\{[\w.]+\}|\d+) characters or fewer(?: in each [\w -]+)?\.| characters or fewer\.)$/;
    const wrong = [];
    let said = 0;
    const apex = path.join(__dirname, '..', 'salesforce', 'force-app', 'main', 'default', 'classes');
    const files = [
        ...fs.readdirSync(lwc).flatMap((dir) => fs.readdirSync(path.join(lwc, dir)).filter((f) => /\.(js|html)$/.test(f)).map((f) => path.join(lwc, dir, f))),
        ...fs.readdirSync(apex).filter((f) => f.endsWith('.cls') && !f.endsWith('Test.cls')).map((f) => path.join(apex, f))
    ];
    for (const file of files) {
        const code = fs.readFileSync(file, 'utf8');
        const where = path.relative(path.join(__dirname, '..'), file);
        for (const m of code.matchAll(retired)) wrong.push(`${where}: ${m[1]}`);
        for (const m of code.matchAll(/\bKeep\b[^'"`\n]*\bto\b[^'"`\n]*\bcharacters\b/g)) wrong.push(`${where}: ${m[0]}`);
        for (const m of code.matchAll(tooLong)) {
            if (/^\s*(?:\/\/|\*)/.test(code.slice(code.lastIndexOf('\n', m.index) + 1, m.index))) continue; // a comment
            if (fine.test(m[1])) said += 1;
            else if (/^(?:Use|Keep|Up to|At most|[A-Z]\w* can be)/.test(m[1])) wrong.push(`${where}: ${m[1]}`);
        }
    }
    expect(said).toBeGreaterThan(8);
    expect(wrong).toEqual([]);
});

test('SHOW-184 a message\'s text is one height wherever it is written, and its fill-in fields are small outlined buttons', () => {
    const MESSAGE_SCREENS = ['kvellToSend', 'kvellWriteMessage', 'kvellMessageWording', 'kvellLeave'];
    const boxes = screens
        .filter((s) => MESSAGE_SCREENS.includes(s.dir))
        .flatMap(({ dir, html }) => [...html.matchAll(/<textarea\b[^>]*data-field="(?:body|text)"[^>]*>/g)].map((m) => [dir, /\bkv-textarea_message\b/.test(m[0])]));
    expect(boxes.length).toBe(4);
    expect(boxes.filter(([, ok]) => !ok)).toEqual([]);
    const tokens = screens.flatMap(({ dir, html }) => [...html.matchAll(/<button\b[^>]*\bdata-token=[^>]*>/g)].map((m) => [dir, /class="([^"]*)"/.exec(m[0])?.[1]]));
    expect(tokens.length).toBe(2);
    for (const [dir, cls] of tokens) expect([dir, cls]).toEqual([dir, 'kv-button kv-button_secondary kv-button_small kv-focus']);
});

test.each(['kvellRoomWeek'])('SHOW-186 %s holds its head in one card: back, the week, moving between weeks, then its line', (dir) => {
    const { html } = screens.find((s) => s.dir === dir);
    const [head] = elements(html, /<div class="kv-card kv-surface week-head">/g);
    expect(head).toBeDefined();
    expect(['data-action="back"', 'data-nav="previous"', 'data-nav="this"', 'data-nav="next"', 'who-bar'].map((part) => [part, head.body.includes(part)])).toEqual(
        ['data-action="back"', 'data-nav="previous"', 'data-nav="this"', 'data-nav="next"', 'who-bar'].map((part) => [part, true])
    );
    // Nothing of the week's moving is left outside the card.
    expect(html.replace(head.body, '').includes('data-nav=')).toBe(false);
});

test('TEACH-663 SHOW-186 kvellTeacherWeek moves between weeks in one place: Coverage\'s bar at 900px and wider, its own card narrower, each with the way back and Coverage\'s arrows', () => {
    const { html } = screens.find((s) => s.dir === 'kvellTeacherWeek');
    const [bar] = elements(html, /<c-kvell-heading lwc:if=\{head\} bar[^>]*>/g);
    const [card] = elements(html, /<div lwc:else class="kv-card kv-surface week-bar">/g);
    for (const head of [bar, card]) {
        expect(['data-action="back"', 'data-nav="previous"', 'data-action="choose-date"', 'data-nav="next"', 'data-nav="today"', 'kv-button_step'].map((part) => [part, head.body.includes(part)]))
            .toEqual(['data-action="back"', 'data-nav="previous"', 'data-action="choose-date"', 'data-nav="next"', 'data-nav="today"', 'kv-button_step'].map((part) => [part, true]));
    }
    // Nothing of the week's moving is left outside the two, and "This week" is gone (D214, D216).
    expect(html.replace(bar.body, '').replace(card.body, '').includes('data-nav=')).toBe(false);
    expect(html.includes('data-nav="this"')).toBe(false);
});

/** A handler's body with the bodies of the methods it calls on `this`, one step down. */
function handlerWithCalls(code, name) {
    const own = bodyOf(code, name);
    return [own, ...[...own.matchAll(/this\.(\w+)\(/g)].map((m) => bodyOf(code, m[1]))].join('\n');
}

test('SHOW-181 every question box as its code draws it: classes set by code small, Keep puts focus back on what asked, Escape answers as Keep', () => {
    const wrong = [];
    for (const { dir, html } of screens) {
        const code = codeOf(dir);
        for (const box of elements(html, /<(?:div|span|section)\b[^>]*\bclass="[^"]*\bkv-ask\b[^"]*"[^>]*>/g)) {
            if (NOT_QUESTIONS.some((n) => n.test(box.open))) continue;
            const inside = buttons(box.body);
            if (!inside.length) continue;
            const where = `${dir}.html:${box.line}`;
            for (const b of inside) {
                const set = classesIn(dir, b);
                if (set === null) wrong.push(`${where}: "${b.text}" has classes its code sets where this check can't find them (${b.className})`);
                else if (!set.includes('kv-button_small')) wrong.push(`${where}: "${b.text}" isn't small (${b.className})`);
            }
            const keep = inside.find((b) => b.text === 'Keep');
            const onKeep = keep && (/\bonclick=\{(\w+)\}/.exec(keep.attrs) ?? [])[1];
            if (!onKeep || !/focus/i.test(handlerWithCalls(code, onKeep))) wrong.push(`${where}: Keep (${onKeep ?? 'no handler'}) doesn't put focus back`);
            if (!/\bonkeydown=/.test(box.open) && !/'Escape'/.test(code)) wrong.push(`${where}: nothing answers Escape`);
        }
    }
    expect(wrong).toEqual([]);
});

test('SHOW-179 an action card\'s buttons as its code draws them: classes set by code never small or text buttons', () => {
    const wrong = [];
    for (const { dir, html } of screens) {
        for (const card of elements(html, /<div\b[^>]*\bclass="[^"]*\bkv-side-actions\b[^"]*"[^>]*>/g)) {
            const inner = card.body.slice(card.open.length, card.body.lastIndexOf('</div>'));
            for (const b of buttons(inner.replace(/<div\b[\s\S]*?<\/div>/g, '')).filter((x) => x.className.startsWith('{'))) {
                const set = classesIn(dir, b);
                if (set === null) wrong.push(`${dir}.html:${card.line}: "${b.text}" has classes its code sets where this check can't find them (${b.className})`);
                else if (!set.includes('kv-button') || set.some((c) => ['kv-button_small', 'kv-button_text'].includes(c))) wrong.push(`${dir}.html:${card.line}: "${b.text}" can be drawn "${set.join(' ')}"`);
            }
        }
    }
    expect(wrong).toEqual([]);
});

test('SHOW-180 every Close: in its panel\'s head row beside its title, named for a screen reader with what it closes, and Escape does the same', () => {
    const wrong = [];
    for (const { dir, html } of screens) {
        const code = codeOf(dir);
        for (const m of html.matchAll(/<button\b([^>]*)>\s*Close\s*<\/button>/g)) {
            const where = `${dir}.html:${html.slice(0, m.index).split('\n').length}`;
            const label = /\baria-label=(?:"([^"]*)"|\{([^}]*)\})/.exec(m[1]) ?? [];
            if (!label[0] || (label[1] !== undefined && !/^Close ./.test(label[1]))) wrong.push(`${where}: Close isn't named with what it closes`);
            // Its place: the head row holding the title (kv-panel-head, kv-list-head or a screen's own head row).
            const opened = openAt(html, m.index);
            if (!/class="[^"]*\b(?:kv-panel-head|kv-list-head|[\w-]*head)\b/.test(opened)) wrong.push(`${where}: Close isn't in its panel's head row (it is in ${opened || 'nothing'})`);
            if (!/'Escape'/.test(code)) wrong.push(`${where}: nothing answers Escape`);
        }
    }
    expect(wrong).toEqual([]);
});
