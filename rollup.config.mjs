// Builds a local preview of Kvell's screens with synthetic data, no Salesforce needed.
import lwc from '@lwc/rollup-plugin';
import replace from '@rollup/plugin-replace';
import resolve from '@rollup/plugin-node-resolve';
import path from 'node:path';

// preview/modules/c links to force-app/main/default/lwc: the builder expects <dir>/<namespace>/<name>.
const LWC_DIR = path.resolve('preview/modules');

export default {
    input: 'preview/app.js',
    output: { file: 'preview/dist/app.js', format: 'esm' },
    plugins: [
        replace({ preventAssignment: true, 'process.env.NODE_ENV': JSON.stringify('development') }),
        lwc({ modules: [{ dir: LWC_DIR }] }),
        resolve()
    ]
};
