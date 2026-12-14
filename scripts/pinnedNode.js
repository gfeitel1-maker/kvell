/**
 * The Node every check and every recording uses: the version in .nvmrc (GitHub's jobs take it from
 * there too). Names are put in order by Node's own language data (ICU), and another Node may order some
 * names otherwise, so a recording made on it would change answers with nothing changed in Kvell. The
 * recorders (core/engine/compare/compare.mjs --record, scripts/coverCases/record.mjs) refuse any other.
 */
const fs = require('fs');
const path = require('path');

const PINNED = `v${fs.readFileSync(path.join(__dirname, '..', '.nvmrc'), 'utf8').trim()}`;

/** Why a recording can't be made on this Node, or null when it can. */
function recordingRefusal(version = process.version) {
    if (version === PINNED) return null;
    return [
        `Not recorded: this is Node ${version}, and Kvell's answers are recorded on Node ${PINNED} only (.nvmrc).`,
        "Names are put in order by Node's own language data (ICU), which another Node may order differently, so the recorded answers would change with nothing changed in Kvell.",
        `Run it again with Node ${PINNED.slice(1)} (for example \`nvm install && nvm use\` in this folder).`
    ].join(' ');
}

module.exports = { PINNED, recordingRefusal };
