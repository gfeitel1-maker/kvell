/**
 * Kvell on the center's own Cloudflare account (D142): several admins share one Kvell. Kvell's own
 * screens run in each admin's browser, unchanged; each call they make to Salesforce's Apex comes here.
 * The Worker is the front (front.ts: sign-in, the screens); the place (place.ts) is one Durable Object
 * that keeps the center and answers every call. This file only hands them to Cloudflare.
 */
import { DurableObject } from 'cloudflare:workers';
import type { DurableObjectState, Env } from 'kvell/cloudflare';
import { front } from './front.ts';
import { Place } from './place.ts';
// The record keeper in Rust, compiled: Wrangler hands a .wasm import over as a WebAssembly.Module (CLOUD-7).
import kvellDoor from '../core/door/kvellDoor.wasm';

export class KvellPlace extends DurableObject {
    declare place: Place; // set by the constructor (`declare` is erased, so nothing is made before it runs)

    constructor(ctx: DurableObjectState, env: Env) {
        super(ctx, env);
        this.place = new Place(ctx, env, { wasm: kvellDoor });
    }

    fetch(request: Request): Promise<Response> {
        return this.place.fetch(request);
    }
}

export default { fetch: (request: Request, env: Env, ctx: unknown) => front.fetch(request, env, ctx) };
