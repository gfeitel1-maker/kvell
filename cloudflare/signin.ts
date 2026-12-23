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
import type { Env } from 'kvell/cloudflare';

/** One of the team's keys (a JSON Web Key), named by `kid`. */
type Key = JsonWebKey & { kid?: string };

/** The claims of a signed note, each read where it is checked below. */
interface Claims {
    alg?: unknown;
    kid?: unknown;
    iss?: unknown;
    aud?: unknown;
    exp?: unknown;
    nbf?: unknown;
    email?: unknown;
}

const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);
let certs: { from: string | null; at: number; keys: Key[]; next: number } = { from: null, at: 0, keys: [], next: 0 }; // the team's keys, kept an hour

const fromBase64url = (text: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(text.length / 4) * 4, '=')), (c) => c.charCodeAt(0));
const json = (text: string): Claims => JSON.parse(new TextDecoder().decode(fromBase64url(text))) as unknown as Claims; // a cast: anything; each claim is checked where it is read

async function keysOf(team: string, fetchFn: typeof fetch, now: number, fresh: boolean): Promise<Key[]> {
    const stale = fresh || certs.from !== team || now - certs.at > 3600000;
    // Asked at most every 5 minutes, so notes naming made-up keys, or Access being down, can't send
    // Kvell to Access on every request.
    if (stale && now >= certs.next) {
        certs.next = now + 300000;
        const answer = await fetchFn(`${team}/cdn-cgi/access/certs`);
        if (answer.ok) certs = { from: team, at: now, keys: ((await answer.json()) as { keys?: Key[] }).keys ?? [], next: now + 300000 };
    }
    return certs.from === team ? certs.keys : [];
}

export async function whoIs(request: Request, env: Env, { fetch: fetchFn = fetch, now = Date.now() }: { fetch?: typeof fetch; now?: number } = {}): Promise<{ email: string } | null> {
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
        // exp and nbf are numbers in a note Access signed. The casts are for the checker only, and the comparisons are as they were: a text that
        // reads as a number (such as "9999999999") is compared as that number and passes; any other text compares false, so as exp it
        // refuses the note, and as nbf it is not counted as a later start.
        const auds = Array.isArray(body.aud) ? body.aud : [body.aud];
        if (body.iss !== team || !auds.includes(aud) || !((body.exp as number) > seconds) || (body.nbf && (body.nbf as number) > seconds + 60)) return null;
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
