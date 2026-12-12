// The screens as one file for a browser, for every part that runs them outside Salesforce: the preview
// (core/preview), the Windows program (windows/) and Cloudflare (cloudflare/). Each part's
// rollup.config.mjs calls screens() with its own page and its own answer to Salesforce's Apex.
import lwc from '@lwc/rollup-plugin';
import replace from '@rollup/plugin-replace';
import resolve from '@rollup/plugin-node-resolve';
import fs from 'node:fs';
import path from 'node:path';

// Each component under core/screens/lwc becomes c/<name>, pointing straight at its file
// (no links, so it works on Windows checkouts too). Style-only components point at their CSS.
const LWC_DIR = path.resolve('core/screens/lwc');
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

/**
 * Builds `input` into `file`. With `apex`, the screens' Salesforce calls go to that file; without it
 * (the preview), its page answers them itself.
 */
export const screens = (input, file, { apex, mode = 'production' } = {}) => ({
    input,
    output: { file, format: 'esm' },
    plugins: [
        ...(apex ? [salesforce(apex)] : []),
        replace({ preventAssignment: true, 'process.env.NODE_ENV': JSON.stringify(mode) }),
        lwc({ modules }),
        resolve()
    ]
});
