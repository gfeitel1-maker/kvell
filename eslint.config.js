const js = require('@eslint/js');
const globals = require('globals');
const babelParser = require('@babel/eslint-parser');

module.exports = [
    { ignores: ['node_modules/**', 'coverage/**', '.sf/**', '.sfdx/**', 'preview/dist/**', 'desktop/dist/**', 'cloud/public/**', 'cloud/node_modules/**', 'cloud/.wrangler/**', '.claude/**'] },
    js.configs.recommended,
    {
        files: ['force-app/**/*.js'],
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
        files: ['**/__tests__/**/*.js', 'scripts/**/*.js'],
        languageOptions: { globals: { ...globals.jest, ...globals.node, DOMParser: 'readonly' } }
    },
    {
        files: ['*.config.js', 'scripts/**/*.js'],
        languageOptions: { sourceType: 'commonjs', globals: { ...globals.node } }
    },
    {
        files: ['scripts/**/*.mjs'],
        languageOptions: { sourceType: 'module', globals: { ...globals.node } }
    },
    {
        files: ['desktop/**/*.js', 'desktop/**/*.mjs', 'cloud/**/*.js', 'cloud/**/*.mjs'],
        languageOptions: { sourceType: 'module', globals: { ...globals.node, ...globals.browser } }
    },
    {
        files: ['desktop/**/*.test.mjs', 'desktop/__tests__/**/*.js', 'cloud/**/*.test.mjs'],
        languageOptions: { globals: { ...globals.node, ...globals.jest } }
    },
    {
        files: ['preview/**/*.js', 'scripts/synthetic.test.js', 'scripts/demoRecords.test.js', 'scripts/memoryDoor.test.js', 'scripts/previewCenter.test.js'],
        languageOptions: { sourceType: 'module', globals: { ...globals.browser, ...globals.jest } }
    }
];
