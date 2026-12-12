/**
 * Who is asking (CLOUD-1). Kvell on Cloudflare signs nobody in itself: Cloudflare Access stands in front
 * of it, lets in only the people the center allows, and hands each request a signed note of who it is
 * (the Cf-Access-Jwt-Assertion header). That note is checked here against the center's own Access
 * (ACCESS_TEAM_DOMAIN, ACCESS_AUD): signed by its key, meant for this Kvell, not expired. Without a
 * good note, nobody is answered. On the Mac, under `wrangler dev` only, KVELL_LOCAL_PERSON (kept in
 * .dev.vars, which is never sent to Cloudflare) names the one person, for requests to this computer.
 *
 * whoIs(request, env, { fetch, now }) -> { email } or null
 */
const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);
let certs = { from: null, at: 0, keys: [], next: 0 }; // the team's keys, kept an hour

const fromBase64url = (text) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(text.length / 4) * 4, '=')), (c) => c.charCodeAt(0));
const json = (text) => JSON.parse(new TextDecoder().decode(fromBase64url(text)));

async function keysOf(team, fetchFn, now, fresh) {
    const stale = fresh || certs.from !== team || now - certs.at > 3600000;
    // Asked at most every 5 minutes, so notes naming made-up keys, or Access being down, can't send
    // Kvell to Access on every request.
    if (stale && now >= certs.next) {
        certs.next = now + 300000;
        const answer = await fetchFn(`${team}/cdn-cgi/access/certs`);
        if (answer.ok) certs = { from: team, at: now, keys: (await answer.json()).keys ?? [], next: now + 300000 };
    }
    return certs.from === team ? certs.keys : [];
}

export async function whoIs(request, env, { fetch: fetchFn = fetch, now = Date.now() } = {}) {
    const local = env.KVELL_LOCAL_PERSON;
    if (local && LOCAL.has(new URL(request.url).hostname)) return { email: String(local).toLowerCase() };

    const team = String(env.ACCESS_TEAM_DOMAIN ?? '').replace(/\/+$/, '');
    const aud = env.ACCESS_AUD;
    const token = request.headers.get('Cf-Access-Jwt-Assertion');
    if (!/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(team) || !aud || !token) return null;
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    try {
        const head = json(parts[0]);
        const body = json(parts[1]);
        if (head.alg !== 'RS256') return null;
        let jwk = (await keysOf(team, fetchFn, now, false)).find((k) => k.kid === head.kid);
        if (!jwk) jwk = (await keysOf(team, fetchFn, now, true)).find((k) => k.kid === head.kid); // the team changed its key
        if (!jwk) return null;
        const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
        const signed = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
        if (!(await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, fromBase64url(parts[2]), signed))) return null;
        const seconds = now / 1000;
        const auds = Array.isArray(body.aud) ? body.aud : [body.aud];
        if (body.iss !== team || !auds.includes(aud) || !(body.exp > seconds) || (body.nbf && body.nbf > seconds + 60)) return null;
        if (typeof body.email !== 'string' || !body.email.includes('@')) return null;
        return { email: body.email.toLowerCase() };
    } catch {
        return null;
    }
}

/** Forgets the team's keys, for the tests. */
export function forgetKeys() {
    certs = { from: null, at: 0, keys: [], next: 0 };
}
