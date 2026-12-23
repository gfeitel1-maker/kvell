import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { built, differences, sameCode } from './same-code.mjs';
import types from '../../../core/build/eraseTypes.cjs';

const before = `import { b } from './b.js';
export class K {
    constructor(sql) { this.sql = sql; }
    get(id) { return this.sql.all('SELECT 1', id)[0]?.n; }
}
`;
const after = `import type { Sql } from 'kvell/door';
import { b } from './b.ts';
export class K {
    declare sql: Sql;
    constructor(sql: Sql) { this.sql = sql; }
    get(id: string): number | undefined { return (this.sql.all('SELECT 1', id)[0] as { n: number } | undefined)?.n; }
}
`;

test('types, a declared field, casts and an import written with .ts are the same code once the types are erased', () => {
    assert.equal(sameCode(before, types.erase(after)), true);
});

test('a change of one character in the code is caught, and the statements that differ are shown', () => {
    assert.equal(sameCode(before, types.erase(after.replace('SELECT 1', 'SELECT 2'))), false);
    const d = differences('export const a = 1;\nexport const b = 2;\n', 'export const a = 1;\nexport const b = 3;\n');
    assert.deepEqual(d.only.before, ['export const b = 2;']);
    assert.deepEqual(d.only.after, ['export const b = 3;']);
    // Statements in another order are not the same code.
    assert.notEqual(differences('a(); b();', 'b(); a();'), null);
    // A field kept (not declared) is a statement of its own: it would change what the class makes.
    assert.equal(sameCode('class A { x = 1; }', types.erase('class A { x: number = 1; }')), true);
    assert.equal(sameCode('class A {}', types.erase('class A { x: number; }')), false);
    // An import of another file is not the same code, whatever its extension.
    assert.equal(sameCode("import { a } from './a.js';", "import { a } from './b.ts';"), false);
    assert.equal(sameCode("import { a } from './a.js';", "import { a } from './a.ts';"), true);
});

test('two builds are compared as code, other files byte for byte, and a file in only one is said', () => {
    const dir = mkdtempSync(join(tmpdir(), 'same-built-'));
    try {
        for (const d of ['one', 'two']) mkdirSync(join(dir, d, 'sub'), { recursive: true });
        writeFileSync(join(dir, 'one', 'a.js'), '// one\nconst a = 1;\n');
        writeFileSync(join(dir, 'two', 'a.js'), 'const a   =   1; // two\n');
        writeFileSync(join(dir, 'one', 'sub', 'b.js'), 'const b = 1;');
        writeFileSync(join(dir, 'two', 'sub', 'b.js'), 'const b = 2;');
        writeFileSync(join(dir, 'one', 'c.css'), 'a{}');
        writeFileSync(join(dir, 'two', 'c.css'), 'a{ }');
        writeFileSync(join(dir, 'one', 'd.txt'), 'd');
        const found = Object.fromEntries(built(join(dir, 'one'), join(dir, 'two')).map((f) => [f.file, f.verdict]));
        assert.deepEqual(found, { 'a.js': 'same code', 'c.css': 'bytes differ', 'd.txt': 'only in the first build', 'sub/b.js': 'code differs' });
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
