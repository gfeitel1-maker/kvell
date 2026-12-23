/**
 * The one way the tests and tools list source files, so a screen written in TypeScript is never left out
 * of what every screen is held to (T30; docs/engineering/tickets.md). A scanner that lists screens or
 * code takes its files from here instead of writing a pattern that names `.js` alone: scripts/typescript.test.js
 * fails a scanner that does.
 */
const fs = require('fs');
const path = require('path');

/** Folders that hold no source of Kvell's own. */
const SKIPPED = ['node_modules', '.git', '.claude', '.sf', '.sfdx', 'dist', 'target', 'public', '.wrangler', 'coverage', '.screen-check'];

/** A source file: JavaScript (`.js`, `.mjs`, `.cjs`) or TypeScript (`.ts`, but not a `.d.ts` declaration file). */
const isSource = (name) => /\.(?:[cm]?js|ts)$/.test(name) && !/\.d\.ts$/.test(name);

/** Every file under `dir` that `keep` accepts (by name), as absolute paths, skipping the folders that hold no source of Kvell's own. */
function walk(dir, { keep = isSource, skip = SKIPPED } = {}) {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) return skip.includes(e.name) ? [] : walk(full, { keep, skip });
        return keep(e.name) ? [full] : [];
    });
}

/** Every source file under `dir`, `.js` and `.ts`, as absolute paths. */
const sourcesUnder = (dir) => walk(dir);

/** Every folder named `lwc` under `root` (the folders screens live in: core/screens/lwc, Salesforce's own). */
function lwcFolders(root) {
    const found = [];
    const look = (dir) => {
        for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
            if (!e.isDirectory() || SKIPPED.includes(e.name)) continue;
            if (e.name === 'lwc') found.push(path.join(dir, e.name));
            else look(path.join(dir, e.name));
        }
    };
    look(root);
    return found.sort();
}

/** Every source file of every screen (each folder of an `lwc` folder, down through its subfolders), `.js` and `.ts`, as absolute paths. */
const screenSources = (root) => lwcFolders(root).flatMap((dir) => sourcesUnder(dir));

/**
 * The JavaScript source files in any `lwc` folder, outside its `__tests__` (as paths from `root` with `/`): a screen, or a helper beside one, is
 * TypeScript (D294), so each is a mistake: a screen left unconverted, or a stale `.js` kept beside the `.ts` that replaced it. Inside an `lwc` folder
 * nothing is skipped but `__tests__` (and packages and git): a folder there named `public`, `dist`, `target`, `coverage` or `.screen-check` is searched too.
 */
const screenJavaScript = (root) => lwcFolders(root)
    .flatMap((dir) => walk(dir, { keep: (name) => /\.[cm]?js$/.test(name), skip: ['node_modules', '.git', '__tests__'] }))
    .map((f) => path.relative(root, f).split(path.sep).join('/'));

/** The `.ts` files under any `lwc` folder, as paths from `root` with `/`. */
const screenTypeScript = (root) => screenSources(root).filter((f) => f.endsWith('.ts')).map((f) => path.relative(root, f).split(path.sep).join('/'));

/** A tsconfig `include` entry (`a/**\/*.ts`, `a/*.ts`, a plain path) as a test of a path from the root. */
const includePattern = (p) => new RegExp(`^${p.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*\//g, '(?:.*/)?').replace(/\*/g, '[^/]*')}$`);

/** The files (paths from the root) that no entry of `include` names: the ones the type check would never read. */
const notIncluded = (files, include) => files.filter((f) => !include.some((p) => includePattern(p).test(f)));

/** The JavaScript of a source file: a `.ts` with its types erased (the build's own step), so a scan reads what ships. */
const readSource = (file) => {
    const text = fs.readFileSync(file, 'utf8');
    return file.endsWith('.ts') ? require('../../core/build/eraseTypes.cjs').erase(text) : text;
};

module.exports = { screenJavaScript, readSource, SKIPPED, isSource, walk, sourcesUnder, lwcFolders, screenSources, screenTypeScript, includePattern, notIncluded };
