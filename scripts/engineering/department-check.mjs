import {run} from 'node:test';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
import console from 'node:console';

export function checkRuns(reviews,events) {
    const passed=events.filter(({type,data})=>type==='test:pass' && !data.skip && !data.todo);
    for(const [id,[,,file,scenario]] of Object.entries(reviews)){
        assert(passed.some(({data})=>data.file===resolve(file) && data.name.startsWith(scenario)),
            id+': run the named regression in '+file+' from camp.test.mjs or register its verification runner');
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
