import type { Door } from 'kvell/door';
import type { SchoolCover, StaffingCover } from 'kvell/types';
import { checkKeptTimes, isDate } from '../../core/screens/lwc/kvellDateTime/kvellDateTime.ts';
import { localProfile } from './department.ts';
import { postPresence } from './staffPlan.ts';
import type { StaffingState, trackEngine } from './staffingState.ts';
import type { DepartmentStore } from './storage.ts';

type GroupPlacement = Readonly<Pick<StaffingCover,'person'|'target'|'date'>>;
type PostPlacement = Readonly<Omit<StaffingCover,'kind'>>;
type Engine = Parameters<typeof trackEngine>[0] & {camp_read(key:number,i:number,d:number):number};
// A delegate cannot read or replace a document through HTTP.
type Delegate<Action> = {
    commit?:never;
    actor:string;
    allows(action:Action):Promise<boolean>;
};
type Grant<Action> = Delegate<Action> & {
    transact?:never;
    location?:never;
    load:DepartmentStore['load'];
    // Fresh Rust instance seeded with this installation's jobs, hours and clearances.
    seed():Engine;
    // Recheck authorization and cross-department availability in the same
    // transaction as the revision comparison. Refuse stale or unavailable data.
    commitIfAvailable(action:Action,expected:number,value:StaffingState):Promise<boolean>;
};

const postDepartments=['front-desk','security','fitness','facilities'] as const;
export type GroupGrant = Grant<GroupPlacement> & {kind:'assign-group';department?:never};
export type PostGrant = Grant<PostPlacement> & {kind:'assign-post'; department:typeof postDepartments[number]};
export type AssignmentGrant = GroupGrant | PostGrant;

type Cover = Readonly<SchoolCover>;
export type SchoolGrant = Delegate<Cover> & {
    kind:'assign-school-cover';
    department?:never;
    load?:never;
    seed?:never;
    commitIfAvailable?:never;
    location:string;
    // In one transaction verify actor, scope, availability and expected revision.
    // Apply once on an isolated Door with the read timestamp for that revision.
    // Persist the complete Door change and increment only on success, otherwise roll back.
    transact(action:Cover,expected:number,apply:(door:Pick<Door,'apply'>,seen:string)=>boolean):Promise<boolean>;
};
export type ActionGrant = AssignmentGrant | SchoolGrant;

export function matchesDepartment(grant:ActionGrant,id:string) {
    if ('commit' in grant || typeof grant.allows!=='function' || typeof grant.actor!=='string' || !grant.actor.trim()) return false;
    if (grant.kind==='assign-school-cover') return id==='eclc' &&
        !('department' in grant || 'load' in grant || 'seed' in grant || 'commitIfAvailable' in grant) &&
        typeof grant.transact==='function' &&
        typeof grant.location==='string' && Boolean(grant.location.trim());
    if ('transact' in grant || 'location' in grant) return false;
    if (typeof grant.load!=='function' || typeof grant.seed!=='function' || typeof grant.commitIfAvailable!=='function') return false;
    return grant.kind==='assign-group' ? id==='camp' && !('department' in grant) :
        grant.kind==='assign-post' && grant.department===id && postDepartments.includes(grant.department);
}

const time=(s:unknown):s is string=>typeof s==='string' && /^(?:[0-3]\d|4[0-7]):[0-5]\d$/.test(s);
const minutes=(s:string)=>Number(s.slice(0,2))*60+Number(s.slice(3));

function bind<K extends AssignmentGrant['kind'],T extends GroupPlacement>(grant:Grant<T> & {kind:K},action:T) {
    return {
        kind:grant.kind,action,
        allows:()=>grant.allows(action),
        commit:(expected:number,value:StaffingState)=>grant.commitIfAvailable(action,expected,value),
    };
}

export function assignmentFor(grant:AssignmentGrant,input:unknown) {
    if (!input || typeof input!=='object' || !('person' in input) || !('target' in input) || !('date' in input)) return;
    const {person,target,date}=input;
    if (typeof person!=='number' || !Number.isSafeInteger(person) || person<0 || person>=0xffffffff ||
        typeof target!=='number' || !Number.isSafeInteger(target) || target<1 || target>=0xffffffff ||
        typeof date!=='string' || !isDate(date)) return;
    if (grant.kind==='assign-group') {
        if (Object.keys(input).length!==3) return;
        return bind(grant,Object.freeze({person,target,date}));
    }
    if (Object.keys(input).length!==5 || !('start' in input) || !('end' in input)) return;
    const {start,end}=input;
    if (!time(start) || !time(end) || start>=end || minutes(end)-minutes(start)>=1440) return;
    return bind(grant,Object.freeze({person,target,date,start,end}));
}

export function placePost(engine:Engine,state:StaffingState,slot:number,action:PostPlacement) {
    const {person,target,start,end}=action;
    const {posts,overnight}=localProfile(state.department);
    if (!posts || !time(state.end) || (!overnight && state.end>'24:00') ||
        start<state.start || end>state.end) return 400;
    if (engine.camp_read(9,person,slot)!==0) return 409;
    if (posts.session && !state.fitness) return 409;
    const away=state.fitness ? state.fitness.training.filter(block=>block.days.includes(slot%5))
        .map(block=>({...block,label:'Training'})) : state.version===2 ? [] : [posts.away];
    if (postPresence(person,action,...away).note) return 409;
    return engine.desk_shift(person,slot,target,minutes(start),minutes(end),minutes(state.start),minutes(state.end))===0 ? 0 : 409;
}

const present=(id:unknown):id is string=>typeof id==='string' && Boolean(id.trim());

function schoolAction(input:unknown):Cover | undefined {
    if (!input || typeof input!=='object' || Object.keys(input).length!==5 ||
        !('teacherId' in input) || !('date' in input) || !('start' in input) || !('end' in input)) return;
    const {teacherId,date,start,end}=input;
    if (!present(teacherId) || typeof date!=='string' || !isDate(date) ||
        typeof start!=='string' || typeof end!=='string' || checkKeptTimes(start,end)) return;
    const span={teacherId,date,start,end};
    if ('roomId' in input && present(input.roomId)) return Object.freeze({...span,roomId:input.roomId});
    if ('programId' in input && present(input.programId)) return Object.freeze({...span,programId:input.programId});
}

export async function applySchoolCover(grant:SchoolGrant,input:unknown,expected:number) {
    const action=schoolAction(input);
    if (!action) return 400;
    const {actor,location}=grant;
    if (await grant.allows(action)!==true) return 403;
    let called=false,applied=false;
    const committed=await grant.transact(action,expected,(door,seen)=>{
        if (called) throw new Error('Only one cover can be applied.');
        called=true;
        if (typeof seen!=='string' || !Number.isFinite(Date.parse(seen))) return false;
        const result=door.apply({location,seen,label:'Cover added',area:'Coverage',action:'Changed',
            steps:[{op:'cover',ref:'cover',...action}]},{by:actor});
        applied=result!==null && typeof result==='object' && 'ok' in result && result.ok===true;
        return applied;
    });
    return committed===true && applied ? 200 : 409;
}
