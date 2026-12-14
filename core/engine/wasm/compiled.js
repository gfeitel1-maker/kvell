/**
 * The rules as WebAssembly (the static resource core/screens/staticresources/kvellRules.resource), compiled
 * at once, for Node: where a browser is given the static resource's address for
 * `@salesforce/resourceUrl/kvellRules` and fetches it, Jest (jest.config.js) and the connector
 * (salesforce/connect/hooks.mjs) are given this, so the rules' doorway (kvellRules) starts the rules
 * before the first question, with nothing to wait for. Node compiles a module of this size at once;
 * a browser's page may not, which is why the browser fetches and waits (rulesReady).
 */
const fs = require('node:fs');
const path = require('node:path');

exports.default = new WebAssembly.Module(fs.readFileSync(path.join(__dirname, '..', '..', 'screens', 'staticresources', 'kvellRules.resource')));
