/**
 * The locked look (D302): the shared values change only by a decision, and no screen gains styling of its own.
 * What it reads is scripts/look/look.js; how to work with it is skills/design/styling-conventions, locked-look.md.
 */
const crypto = require('crypto');
const { rulesOf, sharedLook, approvedLook, differences, handStyling, styledFiles, allowedStyling, beyond, list, read, SHARED } = require('./look/look');

// The two lists as they stood when the look was locked, 2026-12-23. They are never edited: what happens since goes in changes.json and gone.json.
const LOCKED = {
    'approved.json': '7f5e12e1cb97773b96345e8327b324dec1d8babe09cac038997768b732dffe12',
    'screens.json': '4ecb530782a89d88b037ed0343863013dc74ca9b3f2e54790c59d9dbb44734b6'
};

/** Fails with the lines at fault and what to do about them. */
const none = (lines, help) => {
    if (lines.length) throw new Error(`${help}\n\n${lines.join('\n')}`);
};

describe('SHOW-785 the shared look is locked', () => {
    test('SHOW-785 every token and shared rule is as approved, or its change names the decision that allows it', () => {
        none(differences(approvedLook(), sharedLook()).map((d) => `${d.what} -> ${d.to ?? '(gone)'}`),
            'The shared look (kvellStyles.css) is locked: it changes only when the owner decides (D302). Put it back, or, with a decision in hand, run\n'
            + '  node scripts/look/look.js approve D<number> "<why>"');
    });

    test('SHOW-785 SHOW-786 the lists as they were when the look was locked are never edited', () => {
        for (const [name, hash] of Object.entries(LOCKED)) expect([name, crypto.createHash('sha256').update(read(`scripts/look/${name}`)).digest('hex')]).toEqual([name, hash]);
    });

    test('SHOW-785 every recorded change names a decision and says why', () => {
        for (const change of list('changes.json')) {
            expect(change).toEqual({ what: expect.stringMatching(/^(token --kv-|rule |order$)/), to: change.to === null ? null : expect.any(String), decision: expect.stringMatching(/^D\d+$/), why: expect.stringMatching(/\w+ \w+/) });
        }
    });

    test('SHOW-785 the check finds a changed colour, size and shared rule, a new one, one taken out, one moved and one written twice', () => {
        const css = read(SHARED);
        const found = (changed) => {
            expect(changed).not.toBe(css);
            return differences(sharedLook(css), sharedLook(changed)).filter((d) => d.what !== 'order');
        };
        expect(found(css.replace('--kv-blue: #2f5d8a;', '--kv-blue: #2f5d8b;'))).toEqual([{ what: 'token --kv-blue', to: '#2f5d8b' }]);
        expect(found(css.replace('--kv-space-4: 16px;', '--kv-space-4: 18px;'))).toEqual([{ what: 'token --kv-space-4', to: '18px' }]);
        expect(found(css.replace('--kv-space-4: 16px;', ''))).toEqual([{ what: 'token --kv-space-4', to: null }]);
        expect(found(`${css}\n.kv-extra { color: var(--kv-ink); }`)).toEqual([{ what: 'rule .kv-extra', to: 'color: var(--kv-ink)' }]);
        // A second rule for the same class, and one only for a phone, are changes too.
        expect(found(`${css}\n.kv-card { border-width: 2px; }`)).toEqual([{ what: 'rule .kv-card', to: expect.stringMatching(/border-width: 2px$/) }]);
        expect(found(`${css}\n@media (max-width: 720px) { :host { --kv-space-4: 8px; } }`)).toEqual([{ what: 'rule @media (max-width: 720px) { :host', to: expect.stringMatching(/--kv-space-4: 8px$/) }]);
        // A value written twice, where the last or an !important one wins; a rule moved past another; anything brought in.
        expect(found(css.replace('--kv-space-4: 16px;', '--kv-space-4: 18px !important; --kv-space-4: 16px;'))).toHaveLength(1);
        const [first] = css.match(/\n\.kv-button_secondary \{[^}]*\}/);
        expect(differences(sharedLook(css), sharedLook(css.replace(first, '') + first))).toEqual([{ what: 'order', to: expect.any(String) }]);
        expect(differences(sharedLook(css), sharedLook(`@import 'c/other';\n${css}`)).map((d) => d.what)).toContain("rule @import 'c/other'");
        expect(() => sharedLook(`${css}\n.kv-extra { color: red`)).toThrow('ends in the middle of a rule');
        // A comment is not a change.
        expect(differences(sharedLook(css), sharedLook(`/* a note; with { marks } */${css}`))).toEqual([]);
    });

    test('SHOW-785 recorded changes are made in turn on the locked look', () => {
        const was = { 'token --kv-a': '1px', 'token --kv-b': '2px' };
        expect(approvedLook(was, [{ what: 'token --kv-a', to: '3px' }, { what: 'token --kv-a', to: '4px' }, { what: 'token --kv-b', to: null }, { what: 'token --kv-c', to: '5px' }]))
            .toEqual({ 'token --kv-a': '4px', 'token --kv-c': '5px' });
    });
});

describe('SHOW-786 no screen gains styling of its own', () => {
    const listed = allowedStyling();
    const now = Object.fromEntries(styledFiles().map((file) => [file, handStyling(file)]));

    test('SHOW-786 a screen, its markup, its code and the pages around Kvell style nothing by hand but what the list still holds', () => {
        none(Object.entries(now).flatMap(([file, lines]) => beyond(lines, listed[file] ?? []).map((line) => `${file}: ${line}`)),
            'A screen arranges the shared pieces; it doesn\'t style them (D302). Use a shared class for this look (skills/design/styling-conventions). '
            + 'What was there when the look was locked is in scripts/look/screens.json, which is never added to.');
    });

    test('SHOW-786 what a screen no longer does by hand is off the list, so it can\'t come back', () => {
        none(Object.entries(listed).flatMap(([file, lines]) => beyond(lines, now[file] ?? []).map((line) => `${file}: ${line}`)),
            'Good: this styling is gone. Take it off the list with\n  node scripts/look/look.js strike');
    });

    test('SHOW-786 the check finds a look in a style sheet, however it is written', () => {
        expect(handStyling('a.css', '@import \'c/kvellStyles\'; .a { display: grid; gap: var(--kv-space-2); color: var(--kv-ink) } @media (max-width: 720px) { .a { padding: 0; } }'))
            .toEqual(['.a { gap: var(--kv-space-2) }', '.a { color: var(--kv-ink) }', '@media (max-width: 720px) { .a { padding: 0 }']);
        for (const look of ['--mine: 3px', 'font: inherit', 'border-radius: 0', 'opacity: 0.4', 'box-shadow: none', 'line-height: 1', '-webkit-text-fill-color: red', '-webkit-box-shadow: none', 'scrollbar-color: red blue',
            'column-rule: 1px solid', 'zoom: 1.1', 'transform: scale(1.1)', 'margin: 4px auto', 'something-new: 1']) expect([look, handStyling('a.css', `.a { ${look} }`)]).toEqual([look, [`.a { ${look} }`]]);
        expect(handStyling('a.css', '@import \'c/myLook\';')).toEqual(['@import \'c/myLook\'']);
    });

    test('SHOW-786 the check finds a look in markup and in a drawing', () => {
        expect(handStyling('a.html', '<div class="a" style="color: var(--kv-blue); top: 0"></div><svg width="20" class="b"><path stroke-width="1.7" d="M0 0"></path></svg><b STYLE = "font-size: 3em">'))
            .toEqual(['<div style> { color: var(--kv-blue) }', '<svg> width="20"', '<path> stroke-width="1.7"', '<b style> { font-size: 3em }']);
        expect(handStyling('a.html', '<i style=color:red></i><path fill=red></path><font color=red></font><STYLE>.a{color:red}</STYLE><link rel="stylesheet" href="a.css"><script>box.style.color = x</script>')).toHaveLength(6);
        expect(handStyling('a.html', '<div class="a" style={place} title="color: red" onclick={go}></div><!-- <i style="color:red"> -->')).toEqual([]);
    });

    test('SHOW-786 the check finds a look set from code, and leaves words and places alone', () => {
        for (const look of ['box.style.color = x', 'box.style.cssText = x', 'box.style["color"] = x', 'Object.assign(box.style, x)', 'const { color } = box.style', 'box.style.setProperty("padding", z)', 'box.setAttribute("style", x)',
            'box.setAttribute("fill", x)', 'box.animate([], 3)', 'sheet.insertRule(x)', 'const s = `top:${a}px;background: ${b}`', 'const s = "color:" + c', 'const s = "<style>.a{}</style>"', 'const s = "a/*"; box.style.color = "*/"',
            // As TypeScript writes them.
            'box!.style!.color = x', 'box.style.setProperty?.("color", x)', 'box.setAttribute?.("style", x)',
            // Built from pieces: what is put in is not read, what is written is.
            'const s = `grid-row: ${r}; color: ${c}; ${more}`', 'const s = `${base}background:${c}`', '(box as HTMLElement).style.color = x', '(box.style as any).color = x', '(<HTMLElement>box).style.background = x']) {
            expect([look, handStyling('a.js', look).length]).toEqual([look, 1]);
        }
        expect(handStyling('a.js', 'box.style!.width = y; box.style.setProperty?.("width", y); const p = `${base}top:${a}px;${more}`; const w = `${name}: ${count}`; box.style.width = y; box.style.transform = `translate(${x}px, 0)`; const s = `top:${a}px;height:${b}px`; // box.style.color = c\nsay("Saving failed; filter: none found"); say("Kvell; gap: 3 rooms"); say("gap: 08:00 to 09:00")')).toEqual([]);
    });

    test('SHOW-786 arranging is free: where a thing sits is not styling', () => {
        expect(handStyling('a.css', '.a { display: flex; flex: 1; grid-template-columns: 1fr 1fr; position: sticky; top: 0; width: var(--kv-field); order: 2; align-items: center; overflow: auto; margin-left: auto; margin: 0 auto; margin-right: auto !important; transform: translateX(-50%) }')).toEqual([]);
    });

    test('SHOW-786 every part\'s screens and pages are read, a new file with them', () => {
        const files = styledFiles();
        for (const file of ['core/screens/lwc/kvellHome/kvellHome.css', 'core/screens/lwc/kvellHome/kvellHome.html', 'core/build/page.css', 'core/preview/index.html', 'cloudflare/form.html', 'windows/app.ts',
            'salesforce/force-app/main/default/pages/KvellTimeOff.page', 'salesforce/force-app/main/default/lwc/kvellPart/kvellPart.ts']) expect(files).toContain(file);
        expect(files.filter((f) => /node_modules|\/dist\/|\/public\/|__tests__|\.test\./.test(f))).toEqual([]);
    });

    test('SHOW-786 a look moved to a shared class goes with its element everywhere, where code writes the class too', () => {
        // Each shared piece, and the lines a screen struck off when its class took that piece (gone.json).
        const MOVED = {
            'kv-plain-list': ['list-style: none', 'padding: 0'],
            'kv-small-strong': ['font-size: var(--kv-text-sm)', 'font-weight: var(--kv-weight-strong)'],
            'kv-small-muted': ['font-size: var(--kv-text-sm)', 'color: var(--kv-muted)']
        };
        const left = (html, code, gone = []) => {
            const lists = [...html.matchAll(/class="([^"]*)"/g)].map((m) => m[1]);
            // A class list in code: a string with a shared class in it, or any on a line that speaks of a class.
            const strings = (text) => [...text.matchAll(/'((?:\\.|[^'\\\n])*)'|"((?:\\.|[^"\\\n])*)"|`((?:\\.|[^`\\])*)`/g)].map((m) => m[1] ?? m[2] ?? m[3]);
            lists.push(...strings(code).filter((s) => /\bkv-/.test(s)), ...code.split('\n').filter((line) => /class/i.test(line) && !/^\s*(\*|\/[/*])/.test(line)).flatMap(strings));
            const words = [...new Set(lists)].map((l) => l.replace(/\$\{[^}]*\}/g, ' ').trim().split(/\s+/)).filter((w) => w.every((c) => /^[a-z][\w-]*$/.test(c))); // a sentence isn't one
            return Object.entries(MOVED).flatMap(([moved, lines]) => {
                const struck = gone.map((g) => /^\.([\w-]+) \{/.exec(g)?.[1]).filter((c) => c && lines.every((l) => gone.includes(`.${c} { ${l} }`)));
                const own = new Set([...struck, ...words.filter((w) => w.includes(moved)).flat().filter((c) => !c.startsWith('kv-'))]);
                return words.filter((w) => !w.includes(moved) && w.some((c) => own.has(c))).map((w) => `${w.join(' ')} (without ${moved})`);
            });
        };
        expect(left('<p class="a"></p>', '', ['.a { list-style: none }', '.a { padding: 0 }'])).toEqual(['a (without kv-plain-list)']);
        expect(left('<p class="a kv-small-strong"></p>', "const x = { className: on ? 'a on' : 'b' };")).toEqual(['a on (without kv-small-strong)']);
        expect(left('<p class="a kv-small-strong"></p><p class="a"></p>', '')).toEqual(['a (without kv-small-strong)']);
        expect(left('<p class="a kv-small-strong"></p>', 'return `kv-card a${x ? \' kv-b\' : \'\'}`;')).toEqual(['kv-card a (without kv-small-strong)']);
        expect(left('<p class="a kv-small-strong"></p>', "const x = { className: 'a' };\nsay('a word');")).toEqual(['a (without kv-small-strong)']);
        const found = {};
        for (const file of styledFiles().filter((f) => f.includes('/lwc/') && f.endsWith('.html'))) {
            const code = styledFiles().filter((f) => f.endsWith('.ts') && f.startsWith(file.slice(0, file.lastIndexOf('/') + 1))).map(read).join('\n');
            const missing = left(read(file), code, list('gone.json')[file.replace(/html$/, 'css')]);
            if (missing.length) found[file] = missing;
        }
        expect(found).toEqual({});
    });

    test('SHOW-786 a line written twice counts twice, and a new screen starts with nothing', () => {
        expect(beyond(['a', 'a'], ['a'])).toEqual(['a']);
        expect(beyond(['a'], [])).toEqual(['a']);
    });

    test('the reader keeps quoted marks, urls and nested blocks whole', () => {
        expect(rulesOf('.a { background: url("data:;{}") } @media print { .b { content: "}"; color: red } }'))
            .toEqual([['.a', [['background', 'url("data:;{}")']]], ['@media print { .b', [['content', '"}"'], ['color', 'red']]]]);
    });
});
