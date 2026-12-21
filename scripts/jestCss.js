/**
 * Jest's stylesheet step for the screens (SHOW-783). jsdom's CSS parser can't read a container query, and every test
 * that fails on a console error would then fail on it, so the tests see each style file without its `@container`
 * blocks: jsdom lays nothing out, so nothing a test checks is in them. The real file (read from disk by the tests
 * that check its words, and built into every part) is unchanged.
 */
const lwc = require('@lwc/jest-transformer');

/** @param {string} css the file without its @container blocks (braces balanced, one level of rules inside) */
function withoutContainers(css) {
    let out = '';
    let at = 0;
    for (let from = css.indexOf('@container'); from !== -1; from = css.indexOf('@container', at)) {
        out += css.slice(at, from);
        let depth = 0;
        let i = css.indexOf('{', from);
        for (; i < css.length; i++) {
            if (css[i] === '{') depth++;
            else if (css[i] === '}' && --depth === 0) break;
        }
        at = i + 1;
    }
    return out + css.slice(at);
}

module.exports = {
    ...lwc,
    process(source, filename, ...rest) {
        return lwc.process(filename.endsWith('.css') ? withoutContainers(source) : source, filename, ...rest);
    },
    getCacheKey(source, filename, ...rest) {
        return `${lwc.getCacheKey(source, filename, ...rest)}-containers`;
    }
};
