/**
 * One look everywhere (D18, D20, D45-D47): only the shared style file may name colours, and it may
 * only use warm grey, white, blue and greys for text and lines.
 */
const fs = require('fs');
const path = require('path');

const lwc = path.join(__dirname, '..', 'force-app/main/default/lwc');
const SHARED = path.join(lwc, 'kvellStyles', 'kvellStyles.css');
const ALLOWED = new Set(['#f6f5f2', '#ffffff', '#2f5d8a', '#2b2a27', '#6b6862', '#dcd9d2']);
const ALLOWED_RGBA = [/^rgba\(47, 93, 138, [0-9.]+\)$/, /^rgba\(43, 42, 39, [0-9.]+\)$/];
const COLOUR = /#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|hsla?\([^)]*\)/g;

const cssFiles = fs
    .readdirSync(lwc)
    .flatMap((dir) => fs.readdirSync(path.join(lwc, dir)).filter((f) => f.endsWith('.css')).map((f) => path.join(lwc, dir, f)));

describe('one visual system', () => {
    test('only the shared style file names colours', () => {
        for (const file of cssFiles.filter((f) => f !== SHARED)) {
            expect([path.basename(file), fs.readFileSync(file, 'utf8').match(COLOUR)]).toEqual([path.basename(file), null]);
        }
    });

    test('the shared style file uses only Kvell\'s grey, white, blue and greys', () => {
        const css = fs.readFileSync(SHARED, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
        for (const colour of css.match(COLOUR)) {
            const ok = ALLOWED.has(colour.toLowerCase()) || ALLOWED_RGBA.some((r) => r.test(colour));
            expect([colour, ok]).toEqual([colour, true]);
        }
    });

    test('no component sets a colour in its code or markup either', () => {
        const files = fs
            .readdirSync(lwc)
            .flatMap((dir) => fs.readdirSync(path.join(lwc, dir)).filter((f) => /\.(js|html)$/.test(f)).map((f) => path.join(lwc, dir, f)));
        const named = /\b(color|background|fill|stroke|border)[^;"'`]*:\s*(red|green|orange|yellow|purple|pink|black|gray|grey|blue|white)\b/i;
        for (const file of files) {
            const source = fs.readFileSync(file, 'utf8');
            expect([path.basename(file), source.match(COLOUR), named.test(source)]).toEqual([path.basename(file), null, false]);
        }
    });

    test('component styles never use a named colour', () => {
        const named = /:\s*(red|green|orange|yellow|purple|pink|black|gray|grey|blue|white)\b/i;
        for (const file of cssFiles) {
            const css = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
            expect([path.basename(file), named.test(css)]).toEqual([path.basename(file), false]);
        }
    });

    test('every screen imports the shared style file', () => {
        for (const file of cssFiles.filter((f) => f !== SHARED)) {
            expect([path.basename(file), fs.readFileSync(file, 'utf8').includes("@import 'c/kvellStyles';")]).toEqual([path.basename(file), true]);
        }
    });
});
