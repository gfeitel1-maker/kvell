// Builds the trial site (D202): the preview with its example centers (core/preview/app.js), with
// core/preview/trial.js swapped for on.ts wherever it is imported, so every tool for builders is left out
// of the build, and c/kvellKept for kept.ts, so nothing is kept in the visitor's browser (CLOUD-581). Run from the kvell folder, as every build is (`npm run trial:build`).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { screens } from '../../core/build/screens.mjs';

const TRIAL = fileURLToPath(new URL('../../core/preview/trial.js', import.meta.url));
const ON = fileURLToPath(new URL('on.ts', import.meta.url));
const KEPT = fileURLToPath(new URL('kept.ts', import.meta.url));
const swap = (entry) => ({
    name: 'kvell-trial',
    resolveId(id, importer) {
        if (id === 'c/kvellKept') return KEPT;
        if (!importer || !id.startsWith('.')) return null;
        const asked = path.resolve(path.dirname(importer), id);
        return asked === TRIAL || `${asked}.js` === TRIAL ? entry : null;
    }
});

function preview(entry, file) {
    return screens('core/preview/app.js', file, { first: [swap(entry)], part: 'core/preview/part.js' });
}

export default preview(ON, 'cloudflare/trial/public/app.js');

// The caller packages the separately reviewed Camp page and shared static assets.
// Never let an environment variable change the original trial's contents.
export function combinedPreview() {
    const entry = fileURLToPath(new URL('combined.ts', import.meta.url));
    return preview(entry, 'cloudflare/combined/public/app.js');
}
