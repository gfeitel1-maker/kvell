#!/usr/bin/env node
import process from 'node:process';
import console from 'node:console';
import { Buffer } from 'node:buffer';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { accessSync, constants, appendFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { startChrome, sleep } from '../../../skills/tools/browser.mjs';
import { FIXED_CLOCK } from '../../../skills/test/screen-check/page.mjs';

const [, , journey, root] = process.argv;
assert(['doctor','week','coverage','technicians','all'].includes(journey) && root, 'Choose a journey and an existing private evidence directory');
assert.equal(process.versions.node, readFileSync('.nvmrc','utf8').trim());
accessSync(process.env.KVELL_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',constants.X_OK);
const proof = mkdtempSync(join(resolve(root), journey + '-'));
const record = data => appendFileSync(join(proof,'trace.jsonl'), JSON.stringify(data) + '\n');
console.log(proof);
const scratch = mkdtempSync(join(proof, 'scratch-'));
const site = join(scratch,'site');
const profile = join(scratch,'profile');
const problems = [];
const gap = '[data-gap][data-room-id="2"][data-start="16:00"][data-end="16:30"]';
let server, chrome;
const visible = selector => 'deep(document,' + JSON.stringify(selector) + ').find(e=>e.getClientRects().length)';
async function wait(condition) {
    for (let i = 0; i < 100; i++) {
        if (await chrome.js('return Boolean(' + condition + ')')) return;
        await sleep(75);
    }
    throw Error('Missing expected state ' + condition);
}
async function capture(name) {
    await chrome.js('await document.fonts.ready;await Promise.allSettled(document.getAnimations({subtree:true}).filter(a=>a.effect.getTiming().iterations===1).map(a=>a.finished))');
    const image = await chrome.send('Page.captureScreenshot');
    writeFileSync(join(proof,name+'.png'), Buffer.from(image.data,'base64'));
    const {nodes} = await chrome.send('Accessibility.getFullAXTree');
    writeFileSync(join(proof,name+'.json'),JSON.stringify(nodes));
    record({observed:name});
}
async function activate(selector, keyboard = false) {
    const find = visible(selector);
    await wait(find);
    record({activate:selector, keyboard});
    const point = await chrome.js('const el='+find+'; el.scrollIntoView({block:"center",behavior:"instant"}); el.focus();const r=el.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}');
    if (keyboard) return key('Enter',13);
    for (const type of ['mousePressed','mouseReleased']) {
        await chrome.send('Input.dispatchMouseEvent',{type,button:'left',clickCount:1,...point});
    }
}
async function key(key, windowsVirtualKeyCode) {
    record({key});
    for (const type of ['keyDown','keyUp']) await chrome.send('Input.dispatchKeyEvent',{type,key,code:key,windowsVirtualKeyCode,text:key==='Enter' && type==='keyDown'?'\r':''});
}
async function week() {
    await activate('[aria-label="Next week"]',true);
    await wait(visible('.day-slot button[data-date="2026-12-14"]'));
    await capture('week-forward');
    await activate('[aria-label="Previous week"]');
    await wait(visible('.day-slot button[data-date="2026-12-07"]'));
    await capture('week-back');
}
async function coverage() {
    await activate('[data-screen="day"]');
    await wait(visible(gap));
    await capture('coverage-open');
    await activate(gap,true);
    const selector = 'dialog[open] select[name="person"]';
    await wait(visible(selector));
    const form = await chrome.js('const f=document.querySelector("dialog[open] form").elements; return [f.start.value,f.end.value,...Array.from(f.person.options).slice(1).map(o=>[o.textContent,o.disabled])]');
    record({form});
    assert.deepEqual(form,['16:00','16:30',['Sam Reed',true],['Lee Brook',false]]);
    await capture('coverage-choices');
    await chrome.js('document.querySelector('+JSON.stringify(selector)+').focus()');
    record({type:'l'});
    await chrome.send('Input.dispatchKeyEvent',{type:'char',text:'l',key:'l',code:'KeyL',windowsVirtualKeyCode:76});
    assert.equal(await chrome.js('return document.querySelector("dialog[open] select").selectedOptions[0].textContent'),'Lee Brook');
    await activate('dialog[open] form button',true);
    await wait(visible('[data-revert]'));
    assert.equal(await chrome.js('return Boolean('+visible(gap)+')'),false);
    const names = () => chrome.js("return deep(document,'.person[data-group=\"Plant room\"]').filter(b=>b.getClientRects().length).map(b=>b.textContent.trim()).sort()");
    assert.deepEqual(await names(),['Lee Brook','Rae Stone']);
    await capture('coverage-assigned');
    await activate('[data-revert]');
    await wait(visible(gap));
    assert.deepEqual(await names(),['Rae Stone']);
    await capture('coverage-restored');
}
async function technicians() {
    await activate('[data-screen="teachers"]');
    const row='button.teacher[data-id="2"]';
    await wait(visible(row));
    assert.equal(await chrome.js('return '+visible(row)+'.textContent.trim()'),'Rae Stone');
    await capture('technicians-list');
    await activate(row,true);
    const details=visible('dialog[open],[role=dialog]');
    await wait(details);
    const text=await chrome.js('return '+details+'.innerText');
    assert.match(text,/Plant operator/);
    assert.match(text,/Plant room/);
    await capture('technicians-record');
    await key('Escape',27);
    await wait('!'+details);
    await wait(visible(row+':focus'));
    await capture('technicians-return');
}

try {
    const git = (...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
    record({journey,node:process.version,revision:git('rev-parse','HEAD'),changes:git('status','--short')});
    execFileSync(process.execPath,['cloudflare/combined/build.mjs',site,'--only','facilities'],{stdio:'inherit'});
    const csp=readFileSync(join(site,'_headers'),'utf8').match(/Content-Security-Policy: (.*)/)[1];
    const files = new Set(readdirSync(site).filter(file=>file!=='_headers'));
    const types = {html:'text/html',css:'text/css',js:'text/javascript',wasm:'application/wasm',svg:'image/svg+xml',ico:'image/x-icon'};
    server = createServer((req,res)=>{
        const file=req.url==='/'?'index.html':req.url.slice(1);
        record({method:req.method,file});
        if(req.method!=='GET'||!files.has(file)) {
            problems.push('Unexpected request');
            return res.writeHead(404).end();
        }
        res.writeHead(200,{'Content-Security-Policy':csp,'Content-Type':types[file.split('.').pop()]});
        res.end(readFileSync(join(site,file)));
    });
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    const url='http://127.0.0.1:'+server.address().port+'/';
    chrome=await startChrome({width:1280,height:850,port:0,profile,args:['--disable-background-networking']});
    const {send,on,js}=chrome;
    on('Runtime.exceptionThrown',e=>problems.push(e.exceptionDetails.text));
    on('Fetch.requestPaused',({requestId,request})=>{
        const ok=request.method==='GET' && request.url.startsWith(url);
        if (!ok) problems.push('Unexpected browser request');
        send(ok?'Fetch.continueRequest':'Fetch.failRequest',ok?{requestId}:{requestId,errorReason:'BlockedByClient'}).catch(e=>problems.push(e.message));
    });
    await send('Fetch.enable');
    await send('Runtime.enable');
    await send('Page.enable');
    await send('Emulation.setTimezoneOverride',{timezoneId:'America/New_York'});
    await send('Page.addScriptToEvaluateOnNewDocument',{source:FIXED_CLOCK});
    await send('Page.navigate',{url});
    await wait(visible('.day-slot button[data-date="2026-12-07"]'));
    assert.equal(await js('return location.href'),url);
    assert.equal(await js('return document.documentElement.dataset.edition'),'facilities');
    assert.deepEqual(await js("return deep(document,'.day-slot button').filter(x=>x.getClientRects().length).map(x=>x.dataset.date)"),
        ['2026-12-07','2026-12-08','2026-12-09','2026-12-10','2026-12-11']);
    record({ready:url,chrome:(await send('Browser.getVersion')).product,viewport:await js('return [innerWidth,innerHeight]')});
    await capture('ready');
    console.log('READY Facilities');
    for (const action of [week,coverage,technicians]) if(journey==='all'||journey===action.name) await action();
    assert.deepEqual(problems,[]);
    if (journey==='all') await (await import('../../../scripts/verify-blank.mjs')).verifyBlank(scratch);
} catch (error) {
    record({error:error.message,problems});
    if (chrome) await capture('failure').catch(()=>{});
    throw error;
} finally {
    try {
        if (chrome) await chrome.close();
    } finally {
        if (server?.listening) {
            server.closeAllConnections();
            await new Promise(done=>server.close(done));
        }
        rmSync(scratch,{recursive:true,force:true,maxRetries:5});
        assert(!existsSync(scratch));
        record({clean:true});
    }
}
assert(existsSync(join(proof,'ready.png')));
if (journey==='all') {
    const folder='.cursor/skills/verify-kvell/features';
    const read=file=>readFileSync(join(folder,file),'utf8');
    const files=Array.from(read('README.md').matchAll(/^- \[.*?\]\(([a-z-]+\.md)\)/gm),m=>m[1]);
    assert.deepEqual([...files].sort(),readdirSync(folder).filter(f=>f.endsWith('.md')&&f!=='README.md').sort());
    const steps=files.flatMap(file=>{
        const names=Array.from(read(file).matchAll(/^- `([a-z-]+)`/gm),m=>m[1]);
        assert(names.length,file);
        return names;
    });
    assert.equal(new Set(steps).size,steps.length);
    const trace=readFileSync(join(proof,'trace.jsonl'),'utf8').trim().split('\n').map(line=>JSON.parse(line));
    assert.deepEqual(trace.flatMap(e=>e.observed?[e.observed]:[]),['ready',...steps]);
}
record({passed:journey});
console.log('PASS',journey);
