/**
 * Kvell on the center's own Cloudflare account (D142): several admins share one Kvell. Kvell's own
 * screens run in each admin's browser, unchanged; each call they make to Salesforce's Apex comes here.
 * The Worker is the front (front.js: sign-in, the screens); the place (place.js) is one Durable Object
 * that keeps the center and answers every call. This file only hands them to Cloudflare.
 */
import { DurableObject } from 'cloudflare:workers';
import { front } from './front.js';
import { Place } from './place.js';
// The record keeper in Rust, compiled: Wrangler hands a .wasm import over as a WebAssembly.Module (CLOUD-7).
import kvellDoor from '../core/door/kvellDoor.wasm';

export class KvellPlace extends DurableObject {
    constructor(ctx, env) {
        super(ctx, env);
        this.place = new Place(ctx, env, { wasm: kvellDoor });
    }

    fetch(request) {
        return this.place.fetch(request);
    }
}

export default { fetch: (request, env, ctx) => front.fetch(request, env, ctx) };
