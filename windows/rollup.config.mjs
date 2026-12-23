// Builds Kvell on one computer (D141): its screens (dist/app.js, with Salesforce's Apex answered by
// windows/apex.ts) and its server as one file (dist/server.cjs), for the one-file program.
import { screens } from '../core/build/screens.mjs';
import types from '../core/build/eraseTypes.cjs';

export default [
    screens('windows/app.ts', 'windows/dist/app.js', { apex: 'windows/apex.ts', part: 'windows/part.ts' }),
    {
        input: 'windows/server.ts',
        output: { file: 'windows/dist/server.cjs', format: 'cjs' },
        // The door's files are TypeScript (core/door): their types are erased as they come in.
        plugins: [types.eraseTypes()],
        external: (id) => id.startsWith('node:')
    }
];
