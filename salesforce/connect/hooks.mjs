/**
 * Lets Node load the screens' own code: `c/name` (Salesforce's name for a component) is
 * core/screens/lwc/name/name.js, or name.ts for a screen written in TypeScript (T30, D294), whose types `load` erases
 * the same way (core/build/eraseTypes.cjs). A screen has one source: a `.js` beside its `.ts` is refused, in words,
 * and not passed over (`screenFile`). The screens' files and the connector's are read as modules. `c/kvellPart` (the words true of Salesforce alone, SHOW-800) is Salesforce's own component,
 * salesforce/force-app/main/default/lwc/kvellPart. The rules' static resource (`@salesforce/resourceUrl/kvellRules`) is the rules
 * already compiled (core/engine/wasm/compiled.js), as in Jest, so the rules' doorway answers at once.
 * The connector's own files are TypeScript (T28): `load` erases their types (core/build/eraseTypes.cjs) itself, so they run on
 * every Node that has module.registerHooks (22.15 and later), including 22.15 to 22.17, which don't run `.ts` by themselves.
 * A helper that a screen imports without an ending (`./leaveShared`, which is how Salesforce reads it) is its `.ts` when only that is there (T31).
 * This file and the two entry points stay plain JavaScript: they run before the hooks exist.
 * Registered with Node's module.registerHooks by the entry points.
 */
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import types from '../../core/build/eraseTypes.cjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const LWC = path.join(here, '..', '..', 'core', 'screens', 'lwc');
const PART = path.join(here, '..', 'force-app', 'main', 'default', 'lwc', 'kvellPart');
// With a closing slash, so a folder whose name only begins like one of these (lwcOther) is not taken for it.
const inside = (folder) => `${pathToFileURL(folder).href}/`;
const MODULES = [inside(LWC), inside(here), inside(PART)];
const RULES = 'kvell:rules';
const COMPILED = pathToFileURL(path.join(here, '..', '..', 'core', 'engine', 'wasm', 'compiled.js')).href;

/** A screen's file: its `.ts` or its `.js`, whichever is there; both is refused, since one of them would be quietly ignored. */
export function screenFile(folder, name) {
    const ts = path.join(folder, `${name}.ts`);
    const js = path.join(folder, `${name}.js`);
    if (existsSync(ts) && existsSync(js)) throw new Error(`${folder} has both ${name}.js and ${name}.ts: a screen has one source (delete the .js: the .ts is the source).`);
    return existsSync(ts) ? ts : js;
}

export function resolve(specifier, context, next) {
    const component = /^c\/(\w+)$/.exec(specifier);
    if (component) {
        const folder = path.join(component[1] === 'kvellPart' ? path.dirname(PART) : LWC, component[1]);
        // A screen's file is its .js, or its .ts (T30): the one that is there.
        const file = screenFile(folder, component[1]);
        return { url: pathToFileURL(file).href, shortCircuit: true };
    }
    // A helper beside a screen is imported without an ending (`./leaveShared`, as Salesforce resolves it): its `.ts` when it is one (T31).
    if (/^\.\.?\//.test(specifier) && !/\.\w+$/.test(specifier) && context.parentURL && MODULES.some((m) => context.parentURL.startsWith(m))) {
        const base = path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier);
        if (!existsSync(`${base}.js`) && existsSync(`${base}.ts`)) return { url: pathToFileURL(`${base}.ts`).href, shortCircuit: true };
    }
    if (specifier === '@salesforce/resourceUrl/kvellRules') return { url: RULES, shortCircuit: true };
    return next(specifier, context);
}

export function load(url, context, next) {
    if (url === RULES) return { format: 'module', source: `import compiled from ${JSON.stringify(COMPILED)};\nexport default compiled.default;`, shortCircuit: true };
    if (url.endsWith('.ts') && MODULES.some((m) => url.startsWith(m))) return { format: 'module', source: types.erase(readFileSync(fileURLToPath(url), 'utf8')), shortCircuit: true };
    if (url.endsWith('.js') && MODULES.some((m) => url.startsWith(m))) return next(url, { ...context, format: 'module' });
    return next(url, context);
}
