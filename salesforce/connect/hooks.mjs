/**
 * Lets Node load the screens' own plain JavaScript unchanged: `c/name` (Salesforce's name for a
 * component) is core/screens/lwc/name/name.js, and those files and the connector's are
 * read as modules. `c/kvellPart` (the words true of Salesforce alone, SHOW-800) is Salesforce's own component,
 * salesforce/force-app/main/default/lwc/kvellPart. The rules' static resource (`@salesforce/resourceUrl/kvellRules`) is the rules
 * already compiled (core/engine/wasm/compiled.js), as in Jest, so the rules' doorway answers at once.
 * The connector's own files are TypeScript (T28): `load` erases their types (core/build/eraseTypes.cjs) itself, so they run on
 * every Node that has module.registerHooks (22.15 and later), including 22.15 to 22.17, which don't run `.ts` by themselves.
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

export function resolve(specifier, context, next) {
    const component = /^c\/(\w+)$/.exec(specifier);
    if (component) {
        const folder = path.join(component[1] === 'kvellPart' ? path.dirname(PART) : LWC, component[1]);
        // A screen's file is its .js, or its .ts (T30): the one that is there.
        const file = path.join(folder, `${component[1]}.${existsSync(path.join(folder, `${component[1]}.ts`)) ? 'ts' : 'js'}`);
        return { url: pathToFileURL(file).href, shortCircuit: true };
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
