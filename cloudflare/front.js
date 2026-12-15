/**
 * The front of Kvell on Cloudflare (CLOUD-1): it answers the browser. It lets in only someone Cloudflare
 * Access signed in (signin.js), gives them Kvell's screens, and passes each call their screens make to
 * the place (place.js), with who is asking.
 */
import { whoIs } from './signin.js';

const LIMIT = 10 * 1024 * 1024; // a Kvell file's largest part comes in one call; the place has 128 MB to read it in
const HEADERS = {
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "frame-ancestors 'none'"
};

const SIGN_IN = 'Sign in to Kvell to go on. If you did, ask whoever looks after your Kvell to let you in.';

function reply(status, type, body) {
    return new Response(body, { status, headers: { 'Content-Type': type, ...HEADERS } });
}

/** An admin as Kvell knows them: an id made from their email that never changes, and a first name. */
export async function personOf(email) {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(email)));
    const id = `cf-${[...digest.slice(0, 10)].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
    const first = email.split('@')[0].split(/[._+-]/)[0].replace(/[^\p{L}\p{N}]/gu, '');
    return { id, email, name: first ? first.charAt(0).toUpperCase() + first.slice(1) : 'Admin' };
}

export const front = {
    async fetch(request, env, ctx, { signIn = whoIs } = {}) {
        const url = new URL(request.url);
        const signed = await signIn(request, env);
        if (!signed) return reply(403, 'text/plain; charset=utf-8', SIGN_IN);
        const person = await personOf(signed.email);

        if (request.method === 'GET' && url.pathname === '/') {
            const page = await (await env.ASSETS.fetch(new Request(new URL('/index.html', url)))).text();
            return reply(200, 'text/html; charset=utf-8', page.replace('<!--KVELL-->', `<script>window.KVELL_ME = ${JSON.stringify(person.id)};</script>`));
        }
        if (request.method === 'GET' && url.pathname === '/app.js') {
            const app = await env.ASSETS.fetch(new Request(new URL('/app.js', url)));
            return reply(app.status, 'text/javascript; charset=utf-8', app.body);
        }
        if (request.method === 'GET' && url.pathname === '/kvellRules.wasm') {
            const rules = await env.ASSETS.fetch(new Request(new URL('/kvellRules.wasm', url)));
            return reply(rules.status, 'application/wasm', rules.body);
        }
        // The browser's tab shows Kvell's mark (D173).
        const icon = { '/kvell-mark.svg': ['/kvell-mark.svg', 'image/svg+xml'], '/favicon.ico': ['/kvell.ico', 'image/x-icon'] }[url.pathname];
        if (request.method === 'GET' && icon) {
            const file = await env.ASSETS.fetch(new Request(new URL(icon[0], url)));
            return reply(file.status, icon[1], file.body);
        }
        const call = /^\/apex\/([A-Za-z]+\.[A-Za-z]+)$/.exec(url.pathname);
        if (request.method !== 'POST' || !call) return reply(404, 'text/plain; charset=utf-8', 'Not here.');
        // CLOUD-1: only Kvell's own page calls: another site's page can't send this header to this address.
        if (request.headers.get('X-Kvell') !== '1' || (request.headers.get('Origin') && request.headers.get('Origin') !== url.origin)) {
            return reply(403, 'text/plain; charset=utf-8', SIGN_IN);
        }
        const body = await request.arrayBuffer();
        if (body.byteLength > LIMIT) return reply(413, 'application/json', JSON.stringify({ ok: false, error: { message: 'That is more than Kvell can take in one go. Nothing was saved.' } }));
        const place = env.KVELL.get(env.KVELL.idFromName('kvell'));
        return place.fetch(`https://kvell/${call[1]}`, { method: 'POST', headers: { 'X-Kvell-Person': encodeURIComponent(JSON.stringify(person)) }, body });
    }
};
