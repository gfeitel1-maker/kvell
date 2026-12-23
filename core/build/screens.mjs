// The screens as one file for a browser, for every part that runs them outside Salesforce: the preview
// (core/preview), the Windows program (windows/) and Cloudflare (cloudflare/). Each part's
// rollup.config.mjs calls screens() with its own page and its own answer to Salesforce's Apex.
import lwc from '@lwc/rollup-plugin';
import replace from '@rollup/plugin-replace';
import resolve from '@rollup/plugin-node-resolve';
import fs from 'node:fs';
import path from 'node:path';
import types from './eraseTypes.cjs';

// Each component under core/screens/lwc becomes c/<name>, pointing straight at its file
// (no links, so it works on Windows checkouts too). A component's file is its `.js`, or its `.ts` (T30,
// types erased by the plugin below); style-only components point at their CSS.
const LWC_DIR = path.resolve('core/screens/lwc');
const modules = fs.readdirSync(LWC_DIR).map((name) => {
    const code = ['js', 'ts'].map((ext) => path.join(LWC_DIR, name, `${name}.${ext}`)).filter((file) => fs.existsSync(file));
    if (code.length > 1) throw new Error(`core/screens/lwc/${name} has both ${name}.js and ${name}.ts: a screen has one source.`);
    return { name: `c/${name}`, path: code[0] ?? path.join(LWC_DIR, name, `${name}.css`) };
});

/**
 * A screen's own files import each other without an extension (`from './leaveShared'`, as Salesforce reads them:
 * the copy it is sent keeps those words). The LWC plugin takes every such import for a `.js`, so one whose file is a
 * `.ts` (T31) is pointed at it here, before the plugin looks.
 */
const tsSiblings = () => ({
    name: 'kvell-ts-siblings',
    resolveId(source, importer) {
        if (!importer || !source.startsWith('.') || /\.\w+$/.test(source)) return null;
        const from = importer.split('?')[0];
        if (!from.startsWith(`${LWC_DIR}${path.sep}`)) return null;
        const base = path.resolve(path.dirname(from), source);
        return !fs.existsSync(`${base}.js`) && fs.existsSync(`${base}.ts`) ? `${base}.ts` : null;
    }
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

// The rules as WebAssembly, the same file Salesforce takes as its static resource.
const RULES = path.resolve('core/screens/staticresources/kvellRules.resource');

/**
 * `@salesforce/resourceUrl/kvellRules` (the rules, kvellRules) as the address of kvellRules.wasm beside
 * the built file, which this writes there: the page fetches the rules from the place it was served from.
 */
const rules = () => ({
    name: 'kvell-rules',
    resolveId(id) {
        return id === '@salesforce/resourceUrl/kvellRules' ? '\0kvell-rules' : null;
    },
    load(id) {
        if (id !== '\0kvell-rules') return null;
        this.emitFile({ type: 'asset', fileName: 'kvellRules.wasm', source: fs.readFileSync(RULES) });
        return "export default new URL('kvellRules.wasm', import.meta.url).href;";
    }
});

/**
 * `c/kvellPart` (SHOW-800), the words true of one part alone, as the part's own file: Salesforce has its
 * component (salesforce/force-app/main/default/lwc/kvellPart), every other part a file of its own.
 */
const partWords = (part) => ({
    name: 'kvell-part',
    resolveId(id) {
        return id === 'c/kvellPart' ? path.resolve(part) : null;
    }
});

/**
 * Builds `input` into `file`. With `apex`, the screens' Salesforce calls go to that file; without it
 * (the preview), its page answers them itself. `first` are plugins put before the rest (the trial site's
 * swap of one file, cloudflare/trial). `part` is the part's own words, given to the screens as c/kvellPart.
 */
export const screens = (input, file, { apex, part, mode = 'production', first = [] } = {}) => {
    if (!part) throw new Error(`Building ${input} needs its part's words (part: <file>), given to the screens as c/kvellPart.`);
    return {
        input,
        output: { file, format: 'esm' },
        plugins: [
            ...first,
            partWords(part),
            rules(),
            ...(apex ? [salesforce(apex)] : []),
            replace({ preventAssignment: true, 'process.env.NODE_ENV': JSON.stringify(mode) }),
            // TypeScript files (the parts' own, T27) lose their types before LWC reads them; the rest pass through.
            tsSiblings(),
            types.eraseTypes(),
            lwc({ modules }),
            resolve()
        ]
    };
};
