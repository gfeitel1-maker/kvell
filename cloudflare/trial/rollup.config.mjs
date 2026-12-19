// Builds the trial site (D202): the preview with its example centers (core/preview/app.js), with
// core/preview/trial.js swapped for on.js, so every tool for builders is left out of the build.
import path from 'node:path';
import { screens } from '../../core/build/screens.mjs';

const PREVIEW = path.resolve('core/preview/app.js');
const swap = {
    name: 'kvell-trial',
    resolveId(id, importer) {
        return id === './trial' && importer === PREVIEW ? path.resolve('cloudflare/trial/on.js') : null;
    }
};

export default screens('core/preview/app.js', 'cloudflare/trial/public/app.js', { first: [swap] });
