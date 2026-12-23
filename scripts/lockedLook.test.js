/**
 * The locked look (D302): the shared values change only by a decision, and no screen gains styling of its own.
 * What it reads is scripts/look/look.js; how to work with it is skills/design/styling-conventions, "The locked look".
 */
const crypto = require('crypto');
const { rulesOf, sharedLook, approvedLook, differences, handStyling, styledFiles, beyond, list, read, SHARED } = require('./look/look');

// approved.json is the look as it was locked on 2026-12-23. It is never edited: a change goes in changes.json.
const LOCKED = 'e787b522fda564aff64135e6e03c99e188e43108cf01ea984c8b53c4e34f4637';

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

    test('SHOW-785 the look as it was locked is never edited', () => {
        expect(crypto.createHash('sha256').update(read('scripts/look/approved.json')).digest('hex')).toBe(LOCKED);
    });

    test('SHOW-785 every recorded change names a decision and says why', () => {
        for (const change of list('changes.json')) {
            expect(change).toEqual({ what: expect.stringMatching(/^(token --kv-|rule )/), to: change.to === null ? null : expect.any(String), decision: expect.stringMatching(/^D\d+$/), why: expect.stringMatching(/\w+ \w+/) });
        }
    });

    test('SHOW-785 the check finds a changed colour, size and shared rule, a new one and one taken out', () => {
        const css = read(SHARED);
        const found = (changed) => {
            expect(changed).not.toBe(css);
            return differences(sharedLook(css), sharedLook(changed));
        };
        expect(found(css.replace('--kv-blue: #2f5d8a;', '--kv-blue: #2f5d8b;'))).toEqual([{ what: 'token --kv-blue', to: '#2f5d8b' }]);
        expect(found(css.replace('--kv-space-4: 16px;', '--kv-space-4: 18px;'))).toEqual([{ what: 'token --kv-space-4', to: '18px' }]);
        expect(found(css.replace('--kv-space-4: 16px;', ''))).toEqual([{ what: 'token --kv-space-4', to: null }]);
        expect(found(`${css}\n.kv-extra { color: var(--kv-ink); }`)).toEqual([{ what: 'rule .kv-extra', to: 'color: var(--kv-ink)' }]);
        // A second rule for the same class, and one only for a phone, are changes too.
        expect(found(`${css}\n.kv-card { border-width: 2px; }`)).toEqual([{ what: 'rule .kv-card', to: expect.stringMatching(/border-width: 2px$/) }]);
        expect(found(`${css}\n@media (max-width: 720px) { :host { --kv-space-4: 8px; } }`)).toEqual([{ what: 'rule @media (max-width: 720px) { :host', to: expect.stringMatching(/--kv-space-4: 8px$/) }]);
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
    const listed = list('screens.json');
    const now = Object.fromEntries(styledFiles().map((file) => [file, handStyling(file)]));

    test('SHOW-786 a screen, its markup, its code and the pages around Kvell style nothing by hand but what the list still holds', () => {
        none(Object.entries(now).flatMap(([file, lines]) => beyond(lines, listed[file] ?? []).map((line) => `${file}: ${line}`)),
            'A screen arranges the shared pieces; it doesn\'t style them (D302). Use a shared class for this look (skills/design/styling-conventions). '
            + 'Never add to scripts/look/screens.json.');
    });

    test('SHOW-786 what a screen no longer does by hand is off the list, so it can\'t come back', () => {
        none(Object.entries(listed).flatMap(([file, lines]) => beyond(lines, now[file] ?? []).map((line) => `${file}: ${line}`)),
            'Good: this styling is gone. Take it off the list with\n  node scripts/look/look.js strike');
    });

    test('SHOW-786 the check finds a look in a style sheet, in markup, in a drawing and in code', () => {
        expect(handStyling('a.css', '@import \'c/kvellStyles\'; .a { display: grid; gap: var(--kv-space-2); color: var(--kv-ink) } @media (max-width: 720px) { .a { padding: 0; } }'))
            .toEqual(['.a { gap: var(--kv-space-2) }', '.a { color: var(--kv-ink) }', '@media (max-width: 720px) { .a { padding: 0 }']);
        expect(handStyling('a.css', '.a { --mine: 3px; font: inherit; border-radius: 0; opacity: 0.4; box-shadow: none; letter-spacing: 1px; line-height: 1 }')).toHaveLength(7);
        expect(handStyling('a.html', '<div class="a" style="color: var(--kv-blue); top: 0"></div><svg width="20" class="b"><path stroke-width="1.7" d="M0 0"></path></svg>'))
            .toEqual(['<div style> { color: var(--kv-blue) }', '<svg> width="20"', '<path> stroke-width="1.7"']);
        expect(handStyling('a.js', 'box.style.color = x; box.style.width = y; box.style.setProperty("padding", z); const s = `top:${a}px;background: ${b}`; // style.color = c'))
            .toEqual(['code .style.color', 'code setProperty padding', 'code "background: ${b}"']);
    });

    test('SHOW-786 arranging is free: where a thing sits is not styling', () => {
        expect(handStyling('a.css', '.a { display: flex; flex: 1; grid-template-columns: 1fr 1fr; position: sticky; top: 0; width: var(--kv-field); order: 2; align-items: center; overflow: auto }')).toEqual([]);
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
