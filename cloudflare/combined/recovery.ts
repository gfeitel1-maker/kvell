import { departmentRequest, type Database } from './storage.ts';

type Authority = Readonly<{ run:string; owner?:boolean; reviewer?:boolean }>;
type Review = { remaining:string; release:string|null };

export function recoveryHost(db:Database, run:string) {
    if (typeof run!=='string' || !run.trim()) throw new Error('Missing recovery scope');
    db.exec(`CREATE TABLE IF NOT EXISTS recovery (
        slot INTEGER PRIMARY KEY CHECK(slot=1), run TEXT NOT NULL,
        remaining TEXT NOT NULL, release TEXT, retired INTEGER NOT NULL DEFAULT 0)`);
    const current = () => db.prepare('SELECT remaining,release FROM recovery WHERE run=? AND retired=0').get(run) as Review|undefined;
    const allowed = (actor:Authority, role:'owner'|'reviewer') => actor?.run===run && actor[role]===true;
    const change = (sql:string,...values:string[]) => Number(db.prepare(sql).run(...values).changes)===1;
    let tail = Promise.resolve();
    function serialize<T>(operation:()=>T|Promise<T>) {
        const result=tail.then(operation);
        tail=result.then(()=>{},()=>{});
        return result;
    }
    return {
        active(actor:Authority) {
            return allowed(actor,'owner') ? current()?.release ?? null : null;
        },
        retire(actor:Authority) {
            const retired=allowed(actor,'owner') &&
                change('UPDATE recovery SET retired=1 WHERE run=? AND retired=0',run);
            return serialize(()=>retired);
        },
        start(actor:Authority, links:readonly string[]) {
            if (!allowed(actor,'owner') || !Array.isArray(links) ||
                new Set(links).size!==links.length || !Array.from(links).every(id=>typeof id==='string' && id.trim())) return false;
            return change('INSERT INTO recovery(slot,run,remaining) VALUES(1,?,?) ON CONFLICT(slot) DO NOTHING',
                run,links.length ? JSON.stringify(Array.from(links)) : 'null');
        },
        verifyEmpty(actor:Authority) {
            return allowed(actor,'reviewer') &&
                change("UPDATE recovery SET remaining='[]' WHERE run=? AND remaining='null' AND retired=0",run);
        },
        pending(actor:Authority):string[]|null {
            if (!allowed(actor,'reviewer')) return null;
            const row=current();
            return row && row.release===null ? JSON.parse(row.remaining) ?? [] : null;
        },
        confirm(actor:Authority, link:string) {
            if (!allowed(actor,'reviewer')) return false;
            const row=current();
            if (!row || row.release!==null) return false;
            const items:string[]=JSON.parse(row.remaining);
            if (!items?.includes(link)) return false;
            return change('UPDATE recovery SET remaining=? WHERE run=? AND remaining=? AND release IS NULL AND retired=0',
                JSON.stringify(items.filter(id=>id!==link)),run,row.remaining);
        },
        reopen(actor:Authority) {
            if (!allowed(actor,'owner')) return null;
            const release=crypto.randomUUID();
            return change("UPDATE recovery SET release=? WHERE run=? AND remaining='[]' AND release IS NULL AND retired=0",
                release,run) ? release : null;
        },
        async serve(request:Request, session:string, authorize:Parameters<typeof departmentRequest>[1]) {
            return serialize(()=>departmentRequest(request,async (id,write)=>{
                if (typeof session!=='string' || !session || current()?.release!==session) return null;
                const grant=await authorize(id,write);
                return current()?.release===session ? grant : null;
            }));
        }
    };
}
