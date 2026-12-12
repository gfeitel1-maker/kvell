/**
 * Lets Node load the screens' own plain JavaScript unchanged: `c/name` (Salesforce's name for a
 * component) is core/screens/lwc/name/name.js, and those files and the connector's are
 * read as modules. Registered with Node's module.registerHooks by the entry points.
 */
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const LWC = path.join(here, '..', 'salesforce/force-app', 'main', 'default', 'lwc');
const MODULES = [pathToFileURL(LWC).href, pathToFileURL(here).href];

export function resolve(specifier, context, next) {
    const component = /^c\/(\w+)$/.exec(specifier);
    if (component) return { url: pathToFileURL(path.join(LWC, component[1], `${component[1]}.js`)).href, shortCircuit: true };
    return next(specifier, context);
}

export function load(url, context, next) {
    if (url.endsWith('.js') && MODULES.some((m) => url.startsWith(m))) return next(url, { ...context, format: 'module' });
    return next(url, context);
}
