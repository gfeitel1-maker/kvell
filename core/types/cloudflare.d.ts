/**
 * What Cloudflare's Worker runtime gives Kvell on Cloudflare (cloudflare/), for the TypeScript checker only
 * (`npm run types`): the parts of Workers, Durable Objects and their SQLite that Kvell uses, written from
 * Cloudflare's documentation, so nothing from Cloudflare's own type packages is needed here. Wrangler
 * bundles the Worker itself, and the checker never reads its output.
 */

/** A SQLite row Cloudflare gives back: each column's value, which is text, a number, bytes or null. */
declare module 'kvell/cloudflare' {
    export interface SqlCursor {
        toArray(): Record<string, unknown>[];
    }

    /** A Durable Object's own storage (`ctx.storage`): its SQLite, and a transaction that is all or nothing. */
    export interface DurableObjectStorage {
        sql: { exec(query: string, ...values: unknown[]): SqlCursor };
        transactionSync<T>(fn: () => T): T;
    }

    export interface DurableObjectState {
        storage: DurableObjectStorage;
    }

    /** What the Worker is given by its settings (cloudflare/wrangler.jsonc, `wrangler secret`, .dev.vars). */
    export interface Env {
        /** Kvell's one place: the Durable Object every call goes to. */
        KVELL: {
            idFromName(name: string): unknown;
            get(id: unknown): { fetch(input: Request | string, init?: RequestInit): Promise<Response> };
        };
        /** The built screens (cloudflare/public). */
        ASSETS: { fetch(request: Request): Promise<Response> };
        ACCESS_TEAM_DOMAIN?: string;
        ACCESS_AUD?: string;
        KVELL_OVERSEERS?: string;
        /** A day and one email, which opens a center's move to People and access to them (docs/engineering/access-move.md). */
        KVELL_MOVE?: string;
        /** A day, one email, `lost` and every super admin's email: names a super admin when none can sign in (cloudflare/wayBack.ts). */
        KVELL_NEW_SUPER_ADMIN?: string;
        /** On the Mac under `wrangler dev` only (cloudflare/signin.ts). */
        KVELL_LOCAL_PERSON?: string;
    }

    /** An admin as Kvell knows them (cloudflare/front.ts `personOf`). */
    export interface Person {
        id: string;
        email: string;
        name: string;
    }
}

declare module 'cloudflare:workers' {
    import type { DurableObjectState, Env } from 'kvell/cloudflare';

    export class DurableObject {
        ctx: DurableObjectState;
        env: Env;
        constructor(ctx: DurableObjectState, env: Env);
    }
}

/** Wrangler hands a .wasm import over as a compiled module (CLOUD-7). */
declare module '*.wasm' {
    const compiled: WebAssembly.Module;
    export default compiled;
}
