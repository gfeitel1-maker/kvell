/**
 * Lets Node load the screens' own plain JavaScript unchanged: `c/name` (Salesforce's name for a
 * component) is core/screens/lwc/name/name.js, and those files and the connector's are
 * read as modules. `c/kvellPart` (the words true of Salesforce alone, SHOW-800) is Salesforce's own component,
 * salesforce/force-app/main/default/lwc/kvellPart. The rules' static resource (`@salesforce/resourceUrl/kvellRules`) is the rules
 * already compiled (core/engine/wasm/compiled.js), as in Jest, so the rules' doorway answers at once.
 * Registered with Node's module.registerHooks by the entry points.
 */
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const LWC = path.join(here, '..', '..', 'core', 'screens', 'lwc');
const PART = path.join(here, '..', 'force-app', 'main', 'default', 'lwc', 'kvellPart');
const MODULES = [pathToFileURL(LWC).href, pathToFileURL(here).href, pathToFileURL(PART).href];
const RULES = 'kvell:rules';
const COMPILED = pathToFileURL(path.join(here, '..', '..', 'core', 'engine', 'wasm', 'compiled.js')).href;

export function resolve(specifier, context, next) {
    const component = /^c\/(\w+)$/.exec(specifier);
    if (component) return { url: pathToFileURL(path.join(component[1] === 'kvellPart' ? path.dirname(PART) : LWC, component[1], `${component[1]}.js`)).href, shortCircuit: true };
    if (specifier === '@salesforce/resourceUrl/kvellRules') return { url: RULES, shortCircuit: true };
    return next(specifier, context);
}

export function load(url, context, next) {
    if (url === RULES) return { format: 'module', source: `import compiled from ${JSON.stringify(COMPILED)};\nexport default compiled.default;`, shortCircuit: true };
    if (url.endsWith('.js') && MODULES.some((m) => url.startsWith(m))) return next(url, { ...context, format: 'module' });
    return next(url, context);
}
