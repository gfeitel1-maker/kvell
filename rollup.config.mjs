// Builds a local preview of Kvell's screens with synthetic data, no Salesforce needed.
import lwc from '@lwc/rollup-plugin';
import replace from '@rollup/plugin-replace';
import resolve from '@rollup/plugin-node-resolve';
import fs from 'node:fs';
import path from 'node:path';

// Each component under force-app/main/default/lwc becomes c/<name>, pointing straight at its file
// (no links, so it works on Windows checkouts too). Style-only components point at their CSS.
const LWC_DIR = path.resolve('force-app/main/default/lwc');
const modules = fs.readdirSync(LWC_DIR).map((name) => {
    const js = path.join(LWC_DIR, name, `${name}.js`);
    return { name: `c/${name}`, path: fs.existsSync(js) ? js : path.join(LWC_DIR, name, `${name}.css`) };
});

export default {
    input: 'preview/app.js',
    output: { file: 'preview/dist/app.js', format: 'esm' },
    plugins: [
        replace({ preventAssignment: true, 'process.env.NODE_ENV': JSON.stringify('development') }),
        lwc({ modules }),
        resolve()
    ]
};
