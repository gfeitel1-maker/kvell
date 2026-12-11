// Builds Kvell without Salesforce: on one computer (desktop/), its screens (dist/app.js, as the preview's,
// with Salesforce's Apex answered by desktop/apex.js) and its server as one file (dist/server.cjs), for the
// one-file program; on Cloudflare (cloud/), the same screens with the Apex answered by cloud/apex.js.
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

/** `@salesforce/apex/KvellController.loadCenter` as a call to `apex` (a file); `@salesforce/user/Id` as the admin here. */
const salesforce = (apex) => ({
    name: 'kvell-salesforce',
    resolveId(id) {
        return id.startsWith('@salesforce/') ? `\0${id}` : null;
    },
    load(id) {
        if (!id.startsWith('\0@salesforce/')) return null;
        const method = /^\0@salesforce\/apex\/(\w+\.\w+)$/.exec(id);
        if (method) return `import { call } from ${JSON.stringify(path.resolve(apex))};\nexport default (params) => call(${JSON.stringify(method[1])}, params);`;
        if (id === '\0@salesforce/user/Id') return 'export default window.KVELL_ME;';
        throw new Error(`Kvell here doesn't answer ${id.slice(1)}`);
    }
});
const screens = (input, apex, file) => ({
    input,
    output: { file, format: 'esm' },
    plugins: [salesforce(apex), replace({ preventAssignment: true, 'process.env.NODE_ENV': JSON.stringify('production') }), lwc({ modules }), resolve()]
});

export default [
    screens('desktop/app.js', 'desktop/apex.js', 'desktop/dist/app.js'),
    screens('cloud/app.js', 'cloud/apex.js', 'cloud/public/app.js'),
    {
        input: 'desktop/server.mjs',
        output: { file: 'desktop/dist/server.cjs', format: 'cjs' },
        external: (id) => id.startsWith('node:')
    }
];
