import {readFileSync} from 'node:fs';
import {installedSelection, selection} from '../cloudflare/combined/editions.ts';

function requireFields(value, fields) {
    if (!value || typeof value !== 'object' || Array.isArray(value) ||
        Object.keys(value).length !== fields.length || fields.some(key => !Object.hasOwn(value,key))) {
        throw Error('Expected only ' + fields.join(', '));
    }
}

function label(value) {
    return typeof value === 'string' && /^[a-z0-9][a-z0-9._-]{0,63}$/i.test(value);
}

function plan(record) {
    requireFields(record, ['version','target','host','mode','storage','departments','capabilities','history']);
    const {version,target,host,mode,storage,departments,capabilities,history} = record;
    if (version !== 1 || !label(target) || !label(host)) throw Error('Check version, target and host');
    const saved = mode === 'installed';
    if (!(saved || mode === 'preview') || storage !== (saved ? 'authenticated' : 'temporary')) {
        throw Error('Match installed with authenticated storage or preview with temporary storage');
    }
    if (!Array.isArray(departments)) throw Error('List departments');
    (saved ? installedSelection : selection)(departments);
    if (!Array.isArray(capabilities) || !capabilities.length || !capabilities.every(item => ['editor','schedule'].includes(item)) || new Set(capabilities).size !== capabilities.length) {
        throw Error('Use distinct editor or schedule views');
    }
    if (!Array.isArray(history) || !history.length) throw Error('Missing maintenance history');
    for (const entry of history) {
        requireFields(entry,['revision','action','evidence']);
        if (![entry.revision,entry.evidence].every(label) ||
            !['setup','verify','change','restore','upgrade','extend'].includes(entry.action)) throw Error('Invalid history entry');
    }
    return 'Plan only. Confirm target and authority independently. Build selection: ' +
        (saved ? '--install ' : '--only ') + departments.join(' ');
}

try {
    const source = readFileSync(0,'utf8');
    const record = JSON.parse(source);
    const countKeys = text => text.match(/"(?:[^"\\]|\\.)*"\s*:/g)?.length ?? 0;
    if (countKeys(source) !== countKeys(JSON.stringify(record))) throw Error('Duplicate installation field');
    console.log(plan(record));
} catch (error) {
    console.error(error instanceof SyntaxError ? 'Invalid installation JSON' : error.message);
    process.exitCode = 1;
}
