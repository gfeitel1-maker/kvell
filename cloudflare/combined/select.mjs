// Package independent synthetic departments. No shared-room worker or implicit school.
import { execFileSync } from 'node:child_process';
import { appendFileSync, copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { rollup } from 'rollup';
import school from '../trial/rollup.config.mjs';
import { selection } from './editions.mjs';

const [destination, ...ids] = process.argv.slice(2);
const selected = selection(ids);
const root = resolve(destination);
const run = (...args) => execFileSync(process.execPath, args, { stdio: 'inherit' });
const copy = (from, to) => copyFileSync(from, join(root, to));
const multi = selected.size > 1;
if (multi) mkdirSync(root);
for (const [id, label] of selected) {
    const dir = multi ? join(root, id) : root;
    if (id === 'eclc') {
        mkdirSync(dir);
        const { output, ...options } = school;
        const bundle = await rollup(options);
        try {
            await bundle.write({ ...output, file: join(dir, 'app.js') });
        } finally {
            await bundle.close();
        }
        for (const file of ['index.html', '_headers']) copyFileSync('cloudflare/trial/' + file, join(dir, file));
        copyFileSync('core/brand/kvell-mark.svg', join(dir, 'kvell-mark.svg'));
        copyFileSync('core/brand/kvell.ico', join(dir, 'favicon.ico'));
        run('core/build/page.mjs', '--css', join(dir, 'kvell-page.css'));
    } else {
        run('cloudflare/combined/build.mjs', dir, id);
    }
    if (multi) {
        const page = join(dir, 'index.html');
        const html = readFileSync(page, 'utf8').replace('src="/camp.js"', 'src="./camp.js"')
            .replace('href="/favicon.ico"', 'href="./favicon.ico"')
            .replace('<h1>Kvell (preview)</h1>', '<h1><a href="../">Departments</a> · ' + label + '</h1>');
        writeFileSync(page, html);
    }
}
if (multi) {
    const first = ids[0] + '/';
    for (const file of ['_headers', 'kvell-page.css', 'favicon.ico', 'kvell-mark.svg']) copy(join(root, first, file), file);
    appendFileSync(join(root, 'kvell-page.css'), readFileSync('core/screens/lwc/kvellStyles/kvellStyles.css', 'utf8').replaceAll(':host', ':root'));
    const links = [...selected].map(([id, label]) => '<a class="kv-button kv-button_secondary" href="./' + id + '/">' + label + '</a>');
    const html = readFileSync('cloudflare/trial/index.html', 'utf8')
        .replace(/<div id="app">[\s\S]*?<\/script>/, '<main class="kv-card"><h2>Departments</h2><p>Fictional data only. Leaving a department resets its changes.</p><nav class="kv-actions">' + links.join('') + '</nav></main>');
    writeFileSync(join(root, 'index.html'), html);
}
