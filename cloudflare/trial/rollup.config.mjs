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

export default screens('core/preview/app.js', 'cloudflare/trial/public/app.js', { first: [swap(ON)], part: 'core/preview/part.js' });

// The caller packages the separately reviewed Camp page and shared static assets.
// Never let an environment variable change the original trial's contents.
export function combinedPreview() {
    const combined = fileURLToPath(new URL('combined.ts', import.meta.url));
    return screens('core/preview/app.js', 'cloudflare/combined/public/app.js', {
        first: [swap(combined)], part: 'core/preview/part.js'
    });
}
