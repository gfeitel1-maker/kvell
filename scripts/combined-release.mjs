import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

const name = 'kvell-combined';
const config = 'cloudflare/combined/wrangler.jsonc';
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const json = file => JSON.parse(readFileSync(file, 'utf8'));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

function manifest(directory) {
    const files = new Map();
    for (const entry of readdirSync(directory, { recursive:true, withFileTypes:true })) {
        if (entry.isDirectory()) continue;
        assert(entry.isFile(), 'Unexpected link or special file');
        const file = join(entry.parentPath, entry.name);
        const path = relative(directory, file).split(sep).join('/');
        assert(/^[a-zA-Z0-9_./-]+$/.test(path), 'Unexpected asset path');
        files.set(path, readFileSync(file));
    }
    for (const path of ['index.html','camp.html','front-desk.html','_headers']) {
        assert(files.get(path)?.length, 'Missing combined file ' + path);
    }
    return files;
}

async function observe(request, url, expected) {
    try {
        const response = await request(url, {
            redirect:'error', cache:'no-store', signal:AbortSignal.timeout(15000),
        });
        const bytes = Buffer.from(await response.arrayBuffer());
        return {status:response.status, sha256:hash(bytes), match:response.status === 200 && bytes.equals(expected)};
    } catch (error) {
        return {error:error.name, match:false};
    }
}

function requireActive(wrangler, version) {
    const {versions} = JSON.parse(wrangler('deployments','status','--json'));
    assert(versions?.length === 1 && versions[0].percentage === 100 &&
        versions[0].version_id === version, 'Unexpected active combined deployment');
}

export async function release({revision, previous, destination, origin, account, current},
    {git, build, wrangler, request, pause, record}) {
    assert(/^[a-f0-9]{40}$/.test(revision), 'Supply the approved commit');
    assert(/^[a-f0-9]{32}$/.test(account) && uuid.test(current), 'Supply the account and current version');
    assert(/^https:\/\/kvell-combined\.[a-z0-9][a-z0-9-]*\.workers\.dev$/.test(origin), 'Unexpected combined origin');
    assert(previous && destination && !existsSync(destination), 'Supply previous build and fresh output path');
    const target = json(config);
    assert(target.name === name && target.workers_dev && !target.account_id && !target.routes && !target.route);
    function clean() {
        assert(git('rev-parse','HEAD').trim() === revision && !git('status','--porcelain').trim(),
            'Expected clean approved revision');
    }
    clean();
    build(resolve(destination), resolve(previous));
    const files = manifest(destination);
    requireActive(wrangler, current);
    const prior = await observe(request, origin + '/', readFileSync(join(previous, 'index.html')));
    assert(prior.match, 'Previous build does not match the approved combined origin');
    clean();
    const receipt = wrangler('deploy','--assets',resolve(destination));
    const version = receipt.match(/^Current Version ID: (\S+)\s*$/m)?.[1];
    assert(uuid.test(version) && version !== current && receipt.split(/\r?\n/).some(line => line.trim() === origin),
        'Unconfirmed deployment. Inspect the active release before retrying');
    record({revision, origin, version});
    requireActive(wrangler, version);
    const served = [...files].filter(([path]) => path.split('/').at(-1) !== '_headers');
    let consecutive = 0;
    for (let sweep = 1; sweep <= 6; sweep++) {
        if (sweep > 1) await pause(12000);
        let matches = 0;
        for (const [path, expected] of served) {
            const url = origin + '/' + path.replace(/(^|\/)index\.html$/, '$1').replace(/\.html$/, '');
            const result = await observe(request, url, expected);
            record({sweep, path, url, expected:hash(expected), ...result});
            if (result.match) matches++;
        }
        consecutive = matches === served.length ? consecutive + 1 : 0;
        record({sweep, matches, total:served.length, consecutive});
        if (consecutive === 2) {
            requireActive(wrangler, version);
            clean();
            const final = manifest(destination);
            assert(final.size === files.size && [...final].every(([path, bytes]) => files.get(path)?.equals(bytes)),
                'Build changed during verification');
            record({verified:version, revision, sweeps:[sweep-1,sweep], files:matches});
            return;
        }
    }
    throw new Error('Combined assets did not match twice consecutively. Stop live checks');
}

if (import.meta.main) {
    const [revision, previous, destination] = process.argv.slice(2);
    assert(process.argv.length === 5, 'Supply approved commit, previous build and new output directory');
    assert.equal(process.version, 'v' + readFileSync('.nvmrc','utf8').trim());
    assert.equal(json('cloudflare/node_modules/wrangler/package.json').version,
        json('cloudflare/package.json').devDependencies.wrangler, 'Restore pinned Wrangler before release');
    const {CLOUDFLARE_ACCOUNT_ID:account, KVELL_COMBINED_ORIGIN:origin, KVELL_COMBINED_VERSION:current} = process.env;
    await release({revision, previous, destination, account, origin, current}, {
        git: (...args) => execFileSync('git', args, {encoding:'utf8'}),
        build: (out, last) => execFileSync(process.execPath, ['cloudflare/combined/build.mjs', out, '--previous', last],
            {stdio:['ignore',2,2]}),
        wrangler: (...args) => execFileSync('cloudflare/node_modules/.bin/wrangler',
            [...args,'--config',config,'--name',name], {encoding:'utf8', env:{...process.env, NO_COLOR:'1', WRANGLER_SEND_METRICS:'false'}}),
        request:fetch, pause:wait, record:event => console.log(JSON.stringify({at:new Date(), ...event})),
    });
}
