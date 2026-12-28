// The preview built over a made-up department whose every word is nonsense (scripts/lib/strangeSheet.js), for
// words.mjs alone: written under .screen-check/, never into core/preview/dist or any part's build.
// Two swaps, neither in the code that ships: every location's sheet is the strange one, and the example centers
// are retold in made-up words (retell.js).
/* global process */
import { createRequire } from 'node:module';
import { writeFileSync, copyFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rollup } from 'rollup';
import { screens } from '../../../core/build/screens.mjs';
import { pageCss } from '../../../core/build/page.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const { STRANGE } = createRequire(import.meta.url)('../../../scripts/lib/strangeSheet.js');
// The preview's imports of its example centers, and what each answers that holds records.
const CENTERS = { './centers/index': ['exampleCenter'], './centers/locations': ['exampleLocations'], './centers/access': ['accessCenter'], './centers/joined': ['joinedCenter'], './centers/move': ['moveCenter'], './syntheticCenter': ['thirtyRoomFixture'] };

function strangePlugin() {
    const preview = resolve('core/preview');
    let swapped = false;
    return {
        name: 'kvell-strange',
        resolveId(id, importer) {
            if (id === 'kvell-retell') return join(HERE, 'retell.js');
            if (importer === join(preview, 'app.js') && CENTERS[id]) return `\0retold:${id}`;
            return null;
        },
        load(id) {
            if (!id.startsWith('\0retold:')) return null;
            const from = id.slice(8);
            const real = JSON.stringify(join(preview, `${from}.js`));
            return [`export * from ${real};`, `import * as real from ${real};`, "import { retell } from 'kvell-retell';",
                ...CENTERS[from].map((name) => `export const ${name} = (...a) => retell(real.${name}(...a));`)].join('\n');
        },
        transform(code, id) {
            if (!id.split('?')[0].endsWith(join('kvellKinds', 'kvellKinds.ts'))) return null;
            const line = /^export const sheetOf\b.*$/m;
            if (!line.test(code)) this.error('kvellKinds no longer has its one line of sheetOf for the strange sheet to take the place of');
            swapped = true;
            return { code: code.replace(line, () => `export const sheetOf: (center?: object | null) => Sheet = () => (${JSON.stringify(STRANGE)} as unknown as Sheet);`), map: null };
        },
        buildEnd(error) {
            if (!error && !swapped) this.error('the strange sheet took no place: kvellKinds was not built');
        }
    };
}

/** Builds it into `folder`, from Kvell's own folder. */
export async function buildStrange(folder) {
    const config = screens('core/preview/app.js', join(folder, 'app.js'), { mode: 'development', part: 'core/preview/part.js', first: [strangePlugin()] });
    const bundle = await rollup({ ...config, onwarn: (w) => process.stderr.write(`${w.message}\n`) });
    await bundle.write(config.output);
    await bundle.close();
    writeFileSync(join(folder, 'kvell-page.css'), pageCss());
    copyFileSync('core/brand/kvell-mark.svg', join(folder, 'kvell-mark.svg'));
}
