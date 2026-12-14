// What every browser gives a page and Jest's page (jsdom) lacks: text to bytes and back, which the
// rules' page side (kvellEngine) uses to pass questions to the rules as WebAssembly. Node's own.
const { TextEncoder, TextDecoder } = require('node:util');

if (typeof globalThis.TextEncoder === 'undefined') globalThis.TextEncoder = TextEncoder;
if (typeof globalThis.TextDecoder === 'undefined') globalThis.TextDecoder = TextDecoder;
