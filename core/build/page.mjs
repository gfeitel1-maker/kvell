// The page around Kvell (D254): every page that holds Kvell (the preview, the trial site, the Windows program's and
// Cloudflare's page, Cloudflare's time-off form) takes its look from the house tokens alone, the --kv-* properties the
// screens use (core/screens/lwc/kvellStyles), written for the page as :root, then core/build/page.css, which uses
// only those tokens. scripts/pageStyles.test.js fails a raw colour, size, font or space in any of them.
//
//   node core/build/page.mjs --css <file>          writes the page's style sheet (the preview and the trial link it)
//   node core/build/page.mjs <page.html> <file>    copies a page, its link to kvell-page.css written in as a <style>
//                                                  (Windows and Cloudflare serve only the files they name, D141, D142)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SHARED = path.join(root, 'core/screens/lwc/kvellStyles/kvellStyles.css');
const PAGE = path.join(root, 'core/build/page.css');
/** The one link every page holds, wherever its style sheet is. */
export const LINK = /<link rel="stylesheet" href="[^"]*kvell-page\.css">/;

/** The house tokens as the page's own: the shared file's first :host block, as :root. */
export function tokens() {
    const css = fs.readFileSync(SHARED, 'utf8');
    const start = css.indexOf(':host {');
    const end = css.indexOf('\n}\n', start);
    if (start < 0 || end < 0) throw new Error('kvellStyles.css has no :host block of tokens');
    return `:root${css.slice(start + ':host'.length, end)}\n}\n`;
}

/** The page's whole style sheet: the tokens, then the page's own rules. */
export function pageCss() {
    return `/* Built by core/build/page.mjs from kvellStyles.css's tokens and core/build/page.css (D254). */\n${tokens()}\n${fs.readFileSync(PAGE, 'utf8')}`;
}

/** A page with its link to the style sheet replaced by the sheet itself. */
export function withStyles(html) {
    if (!LINK.test(html)) throw new Error('the page has no link to kvell-page.css');
    return html.replace(LINK, () => `<style>\n${pageCss()}</style>`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const [a, b] = process.argv.slice(2);
    if (a === '--css' && b) fs.writeFileSync(b, pageCss());
    else if (a && b) fs.writeFileSync(b, withStyles(fs.readFileSync(a, 'utf8')));
    else {
        process.stderr.write('Use: node core/build/page.mjs --css <file>, or node core/build/page.mjs <page.html> <file>\n');
        process.exit(1);
    }
}
