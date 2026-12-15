// Makes Kvell's icon files from its mark (core/brand/kvell-mark.svg, D173), drawn by the Chrome already on
// this computer, so nothing is installed:
//   core/brand/kvell.ico: 16, 24, 32, 48, 64 and 256 pixels, for Windows and a browser's tab;
//   salesforce/force-app/main/default/contentassets/kvellLogo.asset: 256 pixels (PNG), the Salesforce app's logo.
// Run from the repository root after the mark changes: node skills/design/visual-design/icons.mjs
// (CHROME_PORT names another debugging port if a shoot is running).
/* global process, Buffer, console */
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startChrome } from '../../tools/browser.mjs';

const ICO_SIZES = [16, 24, 32, 48, 64, 256];
const SALESFORCE = 256;
const mark = readFileSync('core/brand/kvell-mark.svg', 'utf8');

/** PNG bytes of the mark at each size, on a clear background. */
async function draw(sizes) {
    const browser = await startChrome({ width: 400, height: 400, port: Number(process.env.CHROME_PORT || 0), profile: mkdtempSync(join(tmpdir(), 'kvell-icons-')) });
    try {
        const pictures = await browser.js(`
            const svg = ${JSON.stringify(mark)};
            const out = [];
            for (const n of ${JSON.stringify(sizes)}) {
                const img = new Image();
                img.src = 'data:image/svg+xml;base64,' + btoa(svg.replace('<svg ', '<svg width="' + n + '" height="' + n + '" '));
                await img.decode();
                const c = document.createElement('canvas');
                c.width = c.height = n;
                c.getContext('2d').drawImage(img, 0, 0, n, n);
                out.push(c.toDataURL('image/png').split(',')[1]);
            }
            return out;`);
        return pictures.map((b) => Buffer.from(b, 'base64'));
    } finally {
        await browser.close();
    }
}

/** An .ico holding each PNG as it is (Windows Vista and later, and every browser, read PNGs in an .ico). */
function ico(sizes, pngs) {
    const head = Buffer.alloc(6 + 16 * pngs.length);
    head.writeUInt16LE(0, 0);
    head.writeUInt16LE(1, 2);
    head.writeUInt16LE(pngs.length, 4);
    let offset = head.length;
    pngs.forEach((png, i) => {
        const at = 6 + 16 * i;
        head.writeUInt8(sizes[i] >= 256 ? 0 : sizes[i], at);
        head.writeUInt8(sizes[i] >= 256 ? 0 : sizes[i], at + 1);
        head.writeUInt16LE(1, at + 4);
        head.writeUInt16LE(32, at + 6);
        head.writeUInt32LE(png.length, at + 8);
        head.writeUInt32LE(offset, at + 12);
        offset += png.length;
    });
    return Buffer.concat([head, ...pngs]);
}

const pngs = await draw([...ICO_SIZES, SALESFORCE]);
writeFileSync('core/brand/kvell.ico', ico(ICO_SIZES, pngs.slice(0, ICO_SIZES.length)));
writeFileSync('salesforce/force-app/main/default/contentassets/kvellLogo.asset', pngs[ICO_SIZES.length]);
console.log(`Wrote core/brand/kvell.ico (${ICO_SIZES.join(', ')} pixels) and the Salesforce app's logo (${SALESFORCE} pixels).`);
