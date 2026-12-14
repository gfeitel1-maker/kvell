/**
 * The Node every check and every recording uses: the version in .nvmrc (GitHub's jobs take it from
 * there too), as Node's own official build, with the language data (ICU) that build carries. Names are
 * put in order by that language data, and another Node, or the same version built with other ICU (as
 * Homebrew's node@22 is), may order some names otherwise, so a recording made on it would change answers
 * with nothing changed in Kvell. The recorders (core/engine/compare/compare.mjs --record,
 * scripts/coverCases/record.mjs) refuse any other.
 *
 * Without that Node installed, run a script on it with `npx -y node@22.23.5 <script>` (Node's official
 * build, fetched once by npm and kept in its cache).
 */
const fs = require('fs');
const path = require('path');

const PINNED = `v${fs.readFileSync(path.join(__dirname, '..', '.nvmrc'), 'utf8').trim()}`;
// The ICU of Node's official build of that version (pinnedNode.test.js checks it on GitHub's, which is it).
const PINNED_ICU = '78.3';

const howTo = () => `Run it with Node's official ${PINNED.slice(1)}: \`npx -y node@${PINNED.slice(1)} <the script and its options>\` from the kvell folder.`;

/** Why a recording can't be made on this Node, or null when it can. */
function recordingRefusal(version = process.version, icu = process.versions.icu) {
    if (version !== PINNED) {
        return [
            `Not recorded: this is Node ${version}, and Kvell's answers are recorded on Node ${PINNED} only (.nvmrc).`,
            "Names are put in order by Node's own language data (ICU), which another Node may order differently, so the recorded answers would change with nothing changed in Kvell.",
            howTo()
        ].join(' ');
    }
    if (icu !== PINNED_ICU) {
        return [
            `Not recorded: this Node ${version} has ICU ${icu}, and Kvell's answers are recorded with ICU ${PINNED_ICU}, the language data of Node's official ${PINNED} build.`,
            'Names are put in order by that language data, so other data may order them differently and change the recorded answers with nothing changed in Kvell.',
            howTo()
        ].join(' ');
    }
    return null;
}

module.exports = { PINNED, PINNED_ICU, recordingRefusal };
