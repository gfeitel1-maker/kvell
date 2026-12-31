import {readFileSync} from 'node:fs';
import {seasonFrom} from '../cloudflare/combined/calendar.ts';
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
    requireFields(record, ['version','target','host','mode','storage','departments','capabilities','history',...(Object.hasOwn(record,'seasons') ? ['seasons'] : [])]);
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
    if (Object.hasOwn(record,'seasons')) {
        if (!saved || !record.seasons || typeof record.seasons!=='object' || Array.isArray(record.seasons)) throw Error('Check installed seasons');
        for (const [id,season] of Object.entries(record.seasons)) {
            if (!departments.includes(id) || id==='eclc') throw Error('Select a staffing department for each season');
            requireFields(season,['first','weeks']);
            const {first,weeks}=season;
            if (typeof first!=='string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(first) ||
                !Number.isInteger(weeks) || !Number.isFinite(Date.parse(first)) ||
                new Date(first).toISOString().slice(0,10)!==first ||
                seasonFrom(Date.parse(first),weeks).at(-1).getUTCFullYear()>9999) throw Error('Invalid season');
        }
    }
    return record;
}

export function installationRecord(source) {
    const record = JSON.parse(source);
    const countKeys = text => text.match(/"(?:[^"\\]|\\.)*"\s*:/g)?.length ?? 0;
    if (countKeys(source) !== countKeys(JSON.stringify(record))) throw Error('Duplicate installation field');
    return plan(record);
}

if (import.meta.main) try {
    const record=installationRecord(readFileSync(0,'utf8'));
    console.log('Plan only. Confirm target and authority independently. Build selection: ' +
        (record.seasons ? '--record < installation.json' : (record.mode==='installed' ? '--install ' : '--only ') + record.departments.join(' ')));
} catch (error) {
    console.error(error instanceof SyntaxError ? 'Invalid installation JSON' : error.message);
    process.exitCode = 1;
}
