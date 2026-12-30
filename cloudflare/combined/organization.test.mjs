import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {organizationRequest,sqliteOrganization,departmentAccess} from './organization.ts';

test('owner access changes are scoped, revisioned and independent of positions',async t=>{
    const db=new DatabaseSync(':memory:');
    t.after(()=>db.close());
    const store=sqliteOrganization(db);
    const directory={departments:['camp','fitness'],people:[{id:'p1',name:'Sam'},{id:'p2',name:'Sam'}]};
    const owner={...directory,actor:'owner',store};
    const origin='https://example.invalid';
    const call=(body,grant=owner,from=origin)=>organizationRequest(new Request(origin+'/api/kvell/v1/organization',
        body?{method:'PUT',headers:{Origin:from,'Content-Type':'application/json'},body:JSON.stringify(body)}:{}),async()=>grant);
    assert.equal((await call(null,null)).status,403);
    const assignment={person:'p1',department:'camp',positions:['Director','Instructor'],access:'edit'};
    const change={revision:0,person:'p1',entries:[assignment,{...assignment,department:'fitness',access:'view'}]};
    assert.equal((await call(change,null)).status,403);
    assert.equal((await call(change,owner,'https://else.invalid')).status,403);
    for(const edit of [{access:'owner'},{person:'p2'},{department:'security'},{positions:['']},{positions:['A\nB']},{positions:[' Director']},{extra:true}]){
        assert.equal((await call({...change,entries:[{...assignment,...edit}]})).status,400);
    }
    assert.equal((await call({...change,entries:[assignment,assignment]})).status,400);
    assert.deepEqual((await Promise.all([call(change),call(change)])).map(r=>r.status).sort(),[200,409]);
    const saved=await (await call()).json();
    assert.equal(saved.revision,1);
    assert.deepEqual(saved.entries,change.entries);
    assert.equal((await store.load()).actor,'owner');
    const access=(person,id)=>departmentAccess(directory,sqliteOrganization(db),person,id);
    assert.equal(await access('p1','camp'),'edit');
    assert.equal(await access('p1','fitness'),'view');
    assert.equal(await access('p2','camp'),'none');
    assert.equal(await departmentAccess({...directory,people:[]},store,'p1','camp'),'none');
    assert.equal((await call({...change,revision:1,entries:[{...assignment,access:'none'}]})).status,200);
    assert.equal(await access('p1','camp'),'none');
    assert.equal(await access('p1','fitness'),'none');
});

test('organization access cannot upgrade a delegated command or a view into full department access',async()=>{
    const {organizationAuthorization}=await import('./organization.ts');
    let access='assign';
    const directory={departments:['camp'],people:[{id:'a',name:'A'}]};
    const store={load:async()=>({entries:[{person:'a',department:'camp',positions:[],access}]})};
    let grant={kind:'assign-group'};
    const check=organizationAuthorization(directory,store,'a',async()=>grant);
    assert.equal(await check('camp',false),null);
    assert.equal(await check('camp',true),grant);
    grant={load:async()=>null,commit:async()=>true};
    assert.equal(await check('camp',true),null);
    access='view';
    assert.equal(await check('camp',false),null);
    access='edit';
    assert.equal(await check('camp',true),grant);
    access='none';
    assert.equal(await check('camp',true),null);
});

test('owner form keeps unsaved access on one person and stops stale saves',async t=>{
    const {JSDOM}=await import('jsdom');
    const {editOrganization}=await import('./organizationEditor.ts');
    const {window}=new JSDOM('<body></body>');
    const original=globalThis.fetch;
    t.after(()=>{globalThis.fetch=original;delete globalThis.document;delete globalThis.Option;window.close();});
    globalThis.document=window.document;
    globalThis.Option=window.Option;
    const writes=[];
    globalThis.fetch=async(url,options)=>{
        if(!options.body)return Response.json({revision:3,people:[{id:'first',name:'Jo'},{id:'other',name:'Jo'}],departments:['camp'],entries:[{department:'camp',person:'first',access:'none',positions:['Lead, Camp','Instructor']}]});
        writes.push(JSON.parse(options.body));
        return new Response(null,{status:409});
    };
    await editOrganization();
    const form=document.querySelector('form');
    const access=form.querySelector('select');
    const person=document.querySelector('select');
    document.querySelector('[role=status]').scrollIntoView=()=>{};
    access.value='view';
    access.dispatchEvent(new window.Event('input',{bubbles:true}));
    assert.equal(person.disabled,true);
    await form.onsubmit({preventDefault(){}});
    assert.deepEqual(writes,[{revision:3,person:'first',entries:[{person:'first',department:'camp',positions:['Lead, Camp','Instructor'],access:'view'}]}]);
    assert.match(document.body.textContent,/changed elsewhere/);
    assert.equal(form.inert,true);
});

test('preview access is isolated, rejects invalid jobs and stale saves, and resets on reload',async()=>{
    const {previewDirectory}=await import('./previewDirectory.ts');
    const tab=previewDirectory();
    const original=await (await tab()).json();
    const person=original.people[0].id;
    const put=(entries,revision=0)=>tab(JSON.stringify({person,entries,revision}));
    const entry={person,department:'camp',access:'edit',positions:['Coach','Coach']};
    assert.equal((await put([entry])).status,400);
    assert.equal((await put([])).status,200);
    assert.equal((await put([])).status,409);
    assert.deepEqual((await (await tab()).json()).entries,original.entries.filter(e=>e.person!==person));
    assert.deepEqual(await (await previewDirectory()()).json(),original);
});

test('a concurrent booking during access rotation preserves the same room for retry and revocation',async t=>{
    const {JSDOM}=await import('jsdom');
    const {previewSchedule}=await import('./previewSchedule.ts');
    const {window}=new JSDOM('<select><option value="p">Robin</option></select><form></form>');
    const original=globalThis.fetch;
    t.after(()=>{globalThis.fetch=original;delete globalThis.document;delete globalThis.Option;window.close();});
    globalThis.document=window.document;
    globalThis.Option=window.Option;
    let creates=0,rotations=0;
    const rooms=[];
    globalThis.fetch=async(_,options)=>{
        const {room,command,create}=JSON.parse(options.body);
        if(create)return Response.json({codes:['owner'+ ++creates]});
        if(command){
            rooms.push(room);
            if(++rotations===2)return Response.json(null,{status:409});
            return Response.json({invite:'invite'});
        }
        return Response.json({codes:['owner1'],revision:rotations,monday:'2026-12-28',scope:['none'],rows:[]});
    };
    const shared=previewSchedule({entries:[]},document.querySelector('select'),document.querySelector('form'));
    const open=shared.panel.querySelector('button');
    await open.onclick();
    await open.onclick();
    assert.match(shared.panel.textContent,/Schedule changed/);
    await open.onclick();
    await shared.revoke();
    assert.deepEqual(rooms,['owner1','owner1','owner1','owner1']);
    assert.equal(creates,1);
});
