/**
 * Kvell's TypeScript build step (T27, wiki/decisions.md): the one thing that turns a `.ts` file into the
 * JavaScript it is. It only erases: Node's own type stripping (`module.stripTypeScriptTypes`, Node 22.13
 * and later, the version in .nvmrc) cuts every type out and puts a blank in its place, so each line and
 * column stays where it was, decorators (`@api`) stay as written, and nothing is rewritten or lowered. A
 * file that uses what can't simply be erased (an enum, a namespace, a parameter property) is refused by
 * Node itself, and tsconfig.json's `erasableSyntaxOnly` refuses it in the checker first.
 *
 * Who uses it, each by its own door:
 * - Rollup (windows, Cloudflare's screens, the preview, the trial site): `eraseTypes()`, a plugin that
 *   core/build/screens.mjs and each part's server build put first.
 * - Jest: this file is a transformer (`process`), set in jest.config.js for `.ts`; it erases, then hands the
 *   JavaScript to the same transformer every `.js` file goes through (@lwc/jest-transformer).
 * - Node run directly (`node windows/server.ts`, the tests): Node 22.18 and later erases by itself, and
 *   `npm run windows` says in words (core/build/needNode.cjs) when it can't. The connector's hooks
 *   (salesforce/connect/hooks.mjs) call `erase` for the connector's own `.ts` files on every Node that has
 *   hooks (22.15 and later), including 22.15 to 22.17, which only have hooks.
 * - Wrangler bundles the Worker itself (esbuild erases the same types); nothing here runs for it.
 *
 * Nothing is written to disk: no output is kept, so none can go stale beside its source.
 */
const { stripTypeScriptTypes } = require('node:module');

/** The words said when this Node has no type stripper (before 22.13), instead of "stripTypeScriptTypes is not a function". */
const TOO_OLD = `Kvell needs Node 22.13 or newer to build its code, and this is Node ${process.versions.node}. Install a newer Node (https://nodejs.org; Kvell's own version is in .nvmrc), then try again.`;

/** `code` of a .ts file as the JavaScript it is: types cut out, nothing else touched. */
function erase(code) {
    if (typeof stripTypeScriptTypes !== 'function') throw new Error(TOO_OLD);
    // Node calls its stripper experimental and says so once per process on stderr; this is the one place
    // it is used, and what it does is tested (scripts/typescript.test.js), so the notice is left out.
    const { emitWarning } = process;
    process.emitWarning = (warning, ...rest) => {
        if (!/stripTypeScriptTypes/.test(String(warning?.message ?? warning))) emitWarning.call(process, warning, ...rest);
    };
    try {
        return stripTypeScriptTypes(code, { mode: 'strip' });
    } finally {
        process.emitWarning = emitWarning;
    }
}

/** A Rollup plugin: every `.ts` file it is given goes on as JavaScript. */
function eraseTypes() {
    return {
        name: 'kvell-erase-types',
        transform(code, id) {
            if (!/\.ts$/.test(id.split('?')[0])) return null;
            return { code: erase(code), map: null };
        }
    };
}

/** A Jest transformer for `.ts`: erased here, then as any other file of Kvell's (@lwc/jest-transformer). */
const lwc = () => require('@lwc/jest-transformer');
const transformer = {
    process(source, filePath, ...rest) {
        return lwc().process(erase(source), filePath, ...rest);
    },
    getCacheKey(source, filePath, ...rest) {
        return lwc().getCacheKey(erase(source), filePath, ...rest);
    }
};

module.exports = { erase, eraseTypes, ...transformer };
