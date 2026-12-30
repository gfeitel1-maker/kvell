import {run} from 'node:test';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
import console from 'node:console';

export function checkRuns(reviews,events) {
    const passed=events.filter(({type,data})=>type==='test:pass' && data.details?.type==='test'
        && data.skip===undefined && data.todo===undefined);
    for(const [id,[,,file,scenarios]] of Object.entries(reviews)){
        const source=resolve(file);
        for(const title of scenarios){
            const matches=passed.filter(({data})=>data.file===source && data.name===title);
            assert.equal(matches.length,1,id+': expected one passing test named "'+title+'" in '+file);
        }
    }
}

if (import.meta.main) {
    const results=[];
    for await (const event of run({files:['cloudflare/combined/camp.test.mjs','scripts/engineering/department-check.test.mjs']})){
        if(event.type==='test:fail') console.error(event.data.name,event.data.details.error);
        if(event.type==='test:stderr') console.error(event.data.message.trimEnd());
        if(event.type==='test:pass'||event.type==='test:fail') results.push(event);
    }
    assert(!results.some(e=>e.type==='test:fail'),'Department checks failed');
    checkRuns(JSON.parse(readFileSync('docs/engineering/department-reviews.json','utf8')),results);
    console.log(results.length+' department results checked');
}
