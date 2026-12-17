import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { sameCode } from "./same-code.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

const before = `import { LightningElement, api } from 'lwc';
export default class Box extends LightningElement {
    @api records;
    get count() { return this.records.rooms.length; }
}
`;

test("types written as comments, and a cast in brackets, are the same code", () => {
  const after = `// @ts-check
/** @import { Records } from 'kvell/types' */
import { LightningElement, api } from 'lwc';
export default class Box extends LightningElement {
    /** @type {Records | undefined} */
    @api records;
    /** @returns {number} */
    get count() {
        return /** @type {Records} */ (this.records).rooms.length;
    }
}
`;
  assert.equal(sameCode(before, after), true);
});

test("a change of one character in the code is caught", () => {
  assert.equal(sameCode(before, before.replace("rooms", "room")), false);
  assert.equal(sameCode(before, before.replace(".length", "?.length")), false);
  assert.equal(sameCode("const a = 1;", "const a = 2;"), false);
  assert.equal(sameCode("const a = 'x';", "const a = 'y';"), false);
});

test("every screen file parses, so no screen falls outside the check", () => {
  const files = JSON.parse(
    readFileSync(join(root, "tsconfig.json"), "utf8"),
  ).include;
  for (const f of files.filter((x) => x.endsWith(".js"))) {
    const text = readFileSync(join(root, f), "utf8");
    assert.equal(sameCode(text, text), true, f);
  }
});
