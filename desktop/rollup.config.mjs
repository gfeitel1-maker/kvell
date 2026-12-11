// Builds Kvell on one computer (desktop/): its screens (dist/app.js, as the preview's, with Salesforce's
// Apex answered by desktop/apex.js) and its server as one file (dist/server.cjs), for the one-file program.
import lwc from '@lwc/rollup-plugin';
import replace from '@rollup/plugin-replace';
import resolve from '@rollup/plugin-node-resolve';
import fs from 'node:fs';
import path from 'node:path';

const LWC_DIR = path.resolve('force-app/main/default/lwc');
const modules = fs.readdirSync(LWC_DIR).map((name) => {
    const js = path.join(LWC_DIR, name, `${name}.js`);
    return { name: `c/${name}`, path: fs.existsSync(js) ? js : path.join(LWC_DIR, name, `${name}.css`) };
});
const APEX = path.resolve('desktop/apex.js');

/** `@salesforce/apex/KvellController.loadCenter` as a call to Kvell here; `@salesforce/user/Id` as the admin here. */
const salesforce = {
    name: 'kvell-desktop-salesforce',
    resolveId(id) {
        return id.startsWith('@salesforce/') ? `\0${id}` : null;
    },
    load(id) {
        if (!id.startsWith('\0@salesforce/')) return null;
        const apex = /^\0@salesforce\/apex\/(\w+\.\w+)$/.exec(id);
        if (apex) return `import { call } from ${JSON.stringify(APEX)};\nexport default (params) => call(${JSON.stringify(apex[1])}, params);`;
        if (id === '\0@salesforce/user/Id') return 'export default window.KVELL_ME;';
        throw new Error(`Kvell here doesn't answer ${id.slice(1)}`);
    }
};

export default [
    {
        input: 'desktop/app.js',
        output: { file: 'desktop/dist/app.js', format: 'esm' },
        plugins: [salesforce, replace({ preventAssignment: true, 'process.env.NODE_ENV': JSON.stringify('production') }), lwc({ modules }), resolve()]
    },
    {
        input: 'desktop/server.mjs',
        output: { file: 'desktop/dist/server.cjs', format: 'cjs' },
        external: (id) => id.startsWith('node:')
    }
];
