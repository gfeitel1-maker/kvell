const js = require('@eslint/js');
const globals = require('globals');
const babelParser = require('@babel/eslint-parser');
const types = require('./core/build/eraseTypes.cjs');

// TypeScript files (the connecting code, T27) are linted as the JavaScript they are: their types are erased first, which
// leaves every line and column where it was, so a message points at the right place in the .ts file.
const typescript = {
    preprocess: (text) => [types.erase(text)],
    postprocess: (messages) => messages.flat(),
    supportsAutofix: false
};

module.exports = [
    { ignores: ['node_modules/**', 'coverage/**', '.sf/**', '.sfdx/**', 'core/preview/dist/**', 'windows/dist/**', 'cloudflare/public/**', 'cloudflare/node_modules/**', 'cloudflare/.wrangler/**', 'cloudflare/trial/public/**', 'cloudflare/trial/.wrangler/**', '**/*.d.ts', '.claude/**', 'preview/dist/**', 'desktop/dist/**', 'cloud/**', 'core/engine/target/**', '.screen-check/**'] },
    js.configs.recommended,
    { files: ['**/*.ts'], processor: typescript },
    {
        files: ['salesforce/force-app/**/*.js', 'salesforce/force-app/**/*.ts', 'core/screens/**/*.js', 'core/screens/**/*.ts'],
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: 'module',
            globals: { ...globals.browser },
            // Lightning components use decorators such as @api.
            parser: babelParser,
            parserOptions: { requireConfigFile: false, babelOptions: { parserOpts: { plugins: [['decorators', { decoratorsBeforeExport: false }]] } } }
        }
    },
    {
        files: ['**/__tests__/**/*.js', 'scripts/**/*.js', 'salesforce/*.test.js'],
        languageOptions: { globals: { ...globals.jest, ...globals.node, DOMParser: 'readonly' } }
    },
    {
        files: ['*.config.js', 'core/build/*.cjs', 'scripts/**/*.js', 'salesforce/*.test.js', 'core/engine/wasm/compiled.js'],
        languageOptions: { sourceType: 'commonjs', globals: { ...globals.node } }
    },
    {
        files: ['scripts/**/*.mjs', 'salesforce/*.mjs'],
        languageOptions: { sourceType: 'module', globals: { ...globals.node } }
    },
    {
        files: ['windows/**/*.js', 'windows/**/*.ts', 'windows/**/*.mjs', 'cloudflare/**/*.js', 'cloudflare/**/*.ts', 'cloudflare/**/*.mjs', 'core/build/**/*.mjs'],
        languageOptions: { sourceType: 'module', globals: { ...globals.node, ...globals.browser } }
    },
    {
        // The rules' engine: its tests and the comparison run in Node.
        files: ['core/engine/**/*.mjs', 'core/door/compare/*.mjs'],
        languageOptions: { sourceType: 'module', globals: { ...globals.node, ...globals.browser } }
    },
    {
        // The one door runs in the browser, in Node and in Cloudflare's Worker: only what all three have.
        files: ['core/door/*.js', 'core/door/*.ts'],
        languageOptions: { sourceType: 'module', globals: { ...globals.es2021, console: 'readonly' } }
    },
    {
        // The keeper in Rust's JavaScript side (step 4) runs in Node and in Cloudflare's Worker, which both
        // have WebAssembly and text encoding; its test runs in Node.
        files: ['core/door/rustDoor.ts'],
        languageOptions: { globals: { WebAssembly: 'readonly', TextEncoder: 'readonly', TextDecoder: 'readonly' } }
    },
    {
        // The page of a center's move makes its digests with what Node, a browser and Cloudflare's Worker all have.
        files: ['core/door/moveDesk.ts'],
        languageOptions: { globals: { crypto: 'readonly', TextEncoder: 'readonly' } }
    },
    {
        files: ['core/door/*.test.mjs'],
        languageOptions: { sourceType: 'module', globals: { ...globals.node } }
    },
    {
        files: ['core/door/__tests__/**/*.js'],
        languageOptions: { sourceType: 'module', globals: { ...globals.node, ...globals.jest } }
    },
    {
        // The connector runs on Node.
        files: ['salesforce/connect/*.ts'],
        languageOptions: { globals: { Buffer: 'readonly' } }
    },
    {
        files: ['salesforce/connect/*.test.mjs'],
        languageOptions: { sourceType: 'module', globals: { ...globals.node } }
    },
    {
        files: ['windows/**/*.test.mjs', 'core/door/__tests__/**/*.js', 'cloudflare/**/*.test.mjs'],
        languageOptions: { globals: { ...globals.node, ...globals.jest } }
    },
    {
        files: ['core/preview/**/*.js', 'scripts/synthetic.test.js', 'scripts/demoRecords.test.js', 'scripts/memoryDoor.test.js', 'scripts/previewCenter.test.js', 'scripts/previewForm.test.js', 'scripts/strangeAnswers.test.js', 'scripts/taken.test.js', 'scripts/engineering/*.js'],
        languageOptions: { sourceType: 'module', globals: { ...globals.browser, ...globals.jest } }
    }
];
