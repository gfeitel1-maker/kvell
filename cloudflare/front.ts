/**
 * The front of Kvell on Cloudflare (CLOUD-1): it answers the browser. It lets in only someone Cloudflare
 * Access signed in (signin.ts), gives them Kvell's screens, and passes each call their screens make to
 * the place (place.ts), with who is asking. Two addresses alone are answered before that, to anyone: the
 * teacher's time-off form (`/form/<key>`) and its one call (`/form/<key>/send`), which read no sign-in and
 * reach no admin's data (CLOUD-550). The key is a location's own, made and kept by Kvell (D241, D269,
 * CLOUD-551, CLOUD-552), and the place alone says whether it opens a form: without one that does, the
 * form's addresses are answered as any other unknown address. `/robots.txt` asks search engines to list nothing.
 */
import type { Env, Person } from 'kvell/cloudflare';
import { whoIs } from './signin.ts';
import { keyShaped } from './place.ts';

const LIMIT = 10 * 1024 * 1024; // a Kvell file's largest part comes in one call; the place has 128 MB to read it in
const HEADERS = {
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    // CLOUD-12: every page reports what its policy blocked to the Worker's own report address.
    'Content-Security-Policy': "frame-ancestors 'none'; report-uri /csp-report; report-to csp",
    'Reporting-Endpoints': 'csp="/csp-report"',
    // CLOUD-12: no other site's window keeps a hold on a Kvell page it opened, or that opened it.
    'Cross-Origin-Opener-Policy': 'same-origin',
    // CLOUD-551 (D241): no page of Kvell's, the form's least of all, is for search engines.
    'X-Robots-Tag': 'noindex, nofollow'
};

/** CLOUD-10: set on every answer the Worker gives, whoever made it (the front, the form or the place). */
export const ALWAYS = {
    'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
    'X-Content-Type-Options': 'nosniff'
};

/**
 * CLOUD-11: set on every /apex answer, the place's included, over its body and status unchanged. Center
 * records are never kept by a browser or cache, sniffed, sent on as a referrer, or shown in a frame.
 */
export const APEX = {
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'"
};

/**
 * CLOUD-12: the most a policy-violation report may be. The address reads no sign-in itself, but reports reach
 * it only where Access lets them through: an admin page's carry the Access cookie, and the form page's are
 * stopped by Access unless the center adds /csp-report as a public path.
 */
const REPORT_LIMIT = 8 * 1024;

/**
 * CLOUD-12: a browser's report that a page's policy blocked something. One line is logged naming only the
 * directive broken (from a fixed shape, at most 40 characters): never the page, the blocked address, a
 * sample of the script or who sent it. The answer is empty, whatever came.
 */
/** What a browser reports of a policy violation: one report in a list, or one by itself (the two ways browsers send it). */
interface Violation {
    effectiveDirective?: unknown;
    'effective-directive'?: unknown;
    'violated-directive'?: unknown;
}
type Report = { body?: Violation }[] | { 'csp-report'?: Violation } | null | undefined;

async function cspReport(request: Request): Promise<Response> {
    const text = await bodyUpTo(request, REPORT_LIMIT);
    let directive = 'unknown';
    try {
        const sent = JSON.parse(text ?? '') as Report; // anything: each part is read with ?. and checked below
        const one = Array.isArray(sent) ? sent[0]?.body : sent?.['csp-report'];
        const named = one?.effectiveDirective ?? one?.['effective-directive'] ?? one?.['violated-directive'];
        if (typeof named === 'string' && /^[a-z-]{1,40}$/.test(named.split(' ')[0])) directive = named.split(' ')[0];
    } catch {
        // an unreadable report is logged as unknown
    }
    console.warn(`Kvell page policy blocked: ${directive}`);
    return new Response(null, { status: 204, headers: HEADERS });
}

/**
 * CLOUD-9: one line in the Worker's log for each refusal, with only the reason and the path: never an
 * email, an address, a token or a query. Any path holding "form", in any case or shape (/Form/<key>,
 * //form/<key>, /forms/<key>), is logged as /form/…, so no key, right or guessed, is kept.
 */
export function logRefusal(reason: string, pathname: string): void {
    const path = /form/i.test(pathname) ? '/form/…' : pathname;
    console.warn(`Kvell refused (403): ${reason} at ${path}`);
}

const SIGN_IN = 'Sign in to Kvell to go on. If you did, ask whoever looks after your Kvell to let you in.';

function reply(status: number, type: string, body: BodyInit | null): Response {
    return new Response(body, { status, headers: { 'Content-Type': type, ...HEADERS } });
}

/** An admin as Kvell knows them: an id made from their email that never changes, and a first name. */
export async function personOf(email: string): Promise<Person> {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(email)));
    const id = `cf-${[...digest.slice(0, 10)].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
    const first = email.split('@')[0].split(/[._+-]/)[0].replace(/[^\p{L}\p{N}]/gu, '');
    return { id, email, name: first ? first.charAt(0).toUpperCase() + first.slice(1) : 'Admin' };
}

/** CLOUD-550: the most a form request may be (a note of 1000 characters, each escaped, is under 7 KB). */
export const FORM_LIMIT = 16 * 1024;
/** What the form sends, as KvellTimeOffForm.send takes it: nothing else reaches the place. */
// The location is never one of them: the place finds it from the key in the address (CLOUD-551).
const FORM_FIELDS = ['email', 'kind', 'firstDay', 'lastDay', 'wholeDay', 'startTime', 'endTime', 'note', 'extra', 'elapsedMs'];
const OUTCOMES = new Set(['sent', 'check', 'tooMany', 'full', 'closed', 'refused']);
const ERROR_KEYS = ['email', 'kind', 'firstDay', 'lastDay', 'times', 'note'];

/** The body, or null when it is more than `limit` bytes (counted as it comes, whatever the request says). */
async function bodyUpTo(request: Request, limit: number): Promise<string | null> {
    if (Number(request.headers.get('Content-Length') ?? 0) > limit) return null;
    if (!request.body) return '';
    const reader = request.body.getReader();
    const parts: Uint8Array[] = [];
    let size = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > limit) {
            await reader.cancel();
            return null;
        }
        parts.push(value);
    }
    const all = new Uint8Array(size);
    let at = 0;
    for (const p of parts) {
        all.set(p, at);
        at += p.byteLength;
    }
    return new TextDecoder().decode(all);
}

const placeOf = (env: Env) => env.KVELL.get(env.KVELL.idFromName('kvell'));

/**
 * CLOUD-551: the form's address it is, { kind: 'page' or 'send', key }, when its key opens a location's form
 * (the place compares it, CLOUD-552); otherwise null. A path not shaped as a key never reaches the place.
 */
async function formAddress(pathname: string, env: Env): Promise<{ kind: 'page' | 'send'; key: string } | null> {
    const m = /^\/form\/([^/]+)(\/send)?$/.exec(pathname);
    if (!m || !keyShaped(m[1])) return null;
    let got: { ok?: boolean; value?: unknown } | undefined;
    try {
        got = (await (await placeOf(env).fetch('https://kvell/formKey', { method: 'POST', body: JSON.stringify({ key: m[1] }) })).json()) as typeof got; // the place's own answer (cloudflare/place.ts)
    } catch {
        return null;
    }
    return got?.ok && got.value === true ? { kind: m[2] ? 'send' : 'page', key: m[1] } : null;
}

const ROBOTS = 'User-agent: *\nDisallow: /\n';

let formMade: { html: string; policy: string } | null = null; // the form's page and its policy, made once for each copy of the Worker

/** CLOUD-550, FORM-2: the page holding only the form, its script written into it and allowed by its hash alone. */
async function formPage(url: URL, env: Env): Promise<Response> {
    formMade ??= await makeFormPage(url, env);
    if (!formMade) return reply(404, 'text/plain; charset=utf-8', 'Not here.');
    return new Response(formMade.html, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8', ...HEADERS, 'Content-Security-Policy': formMade.policy } });
}

async function makeFormPage(url: URL, env: Env): Promise<{ html: string; policy: string } | null> {
    const [page, script] = await Promise.all(['/form.html', '/form.js'].map((f) => env.ASSETS.fetch(new Request(new URL(f, url)))));
    if (!page.ok || !script.ok) return null;
    // A script can't end its own tag early: "</script" inside it is written "<\/script", which reads the same.
    // Line ends are written as the page's reader takes them (a lone CR, or CR LF, is LF), so its hash matches.
    // "<!--" is written "\x3C!--" for the same reason (a module script holds it only in text or a comment).
    const code = (await script.text()).replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '\\x3C!--').replace(/\r\n?/g, '\n');
    const hash = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code)))));
    const html = (await page.text()).replace('<!--FORM-->', () => `<script type="module">${code}</script>`);
    const policy = `default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; img-src data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; report-uri /csp-report; report-to csp`; // reports reach /csp-report only if Access lets them (CLOUD-12)
    return { html, policy };
}

/**
 * CLOUD-550: one request from the form, sent on to the place with only the form's fields, and answered
 * with only an outcome, the fields to fix, or a refusal's words. Only POST, only JSON, at most FORM_LIMIT.
 */
/** What the form sends: only the bot checks are read by name (FORM-7, FORM-8); the rest goes on by FORM_FIELDS. */
interface FormBody {
    extra?: unknown;
    elapsedMs?: unknown;
    [field: string]: unknown;
}

/** What the place answers a form's request with (CLOUD-550). */
interface FormAnswer {
    outcome?: string;
    errors?: Record<string, unknown>;
    message?: unknown;
}

async function sendForm(request: Request, env: Env, key: string): Promise<Response> {
    const type = (request.headers.get('Content-Type') ?? '').split(';')[0].trim().toLowerCase();
    if (type !== 'application/json') return reply(415, 'text/plain; charset=utf-8', 'Not here.');
    const text = await bodyUpTo(request, FORM_LIMIT);
    if (text === null) return reply(413, 'text/plain; charset=utf-8', 'Not here.');
    let sent: FormBody | null;
    try {
        sent = JSON.parse(text) as FormBody | null; // anything: checked for an object just below
    } catch {
        return reply(400, 'text/plain; charset=utf-8', 'Not here.');
    }
    if (!sent || typeof sent !== 'object' || Array.isArray(sent)) return reply(400, 'text/plain; charset=utf-8', 'Not here.');
    // FORM-7, FORM-8: a bot is thanked here, as the keeper would thank it, without asking the place, so a
    // flood of them never queues behind the admins' calls (the keeper drops them the same way too).
    const bot = (typeof sent.extra === 'string' && sent.extra !== '') || typeof sent.elapsedMs !== 'number' || !(sent.elapsedMs >= 3000);
    if (bot) return reply(200, 'application/json', JSON.stringify({ outcome: 'sent', errors: {}, message: null }));
    const fields = Object.fromEntries(FORM_FIELDS.map((f) => [f, Object.hasOwn(sent, f) ? sent[f] : null]));
    let got: { ok?: boolean; value?: FormAnswer } | null;
    try {
        got = (await (await placeOf(env).fetch('https://kvell/form', { method: 'POST', body: JSON.stringify({ key, fields }) })).json()) as typeof got; // the place's own answer (cloudflare/place.ts), its outcome checked below
    } catch {
        got = null;
    }
    const answer = got?.ok ? got.value : null;
    if (!answer || !OUTCOMES.has(answer.outcome as string)) return reply(503, 'text/plain; charset=utf-8', 'Not sent.');
    const errors = Object.fromEntries(ERROR_KEYS.filter((k) => typeof answer.errors?.[k] === 'string').map((k) => [k, (answer.errors as Record<string, unknown>)[k]])); // the keys whose value is text, by the filter just above
    const message = answer.outcome === 'refused' && typeof answer.message === 'string' ? answer.message : null;
    return reply(200, 'application/json', JSON.stringify({ outcome: answer.outcome, errors, message }));
}

export const front = {
    async fetch(request: Request, env: Env, ctx: unknown, options?: { signIn?: typeof whoIs }): Promise<Response> {
        const answer = await answerOf(request, env, ctx, options);
        // CLOUD-10: the answer's own headers may be fixed (the place's), so it is copied before they are set.
        const sure = new Response(answer.body, answer);
        for (const [name, value] of Object.entries(ALWAYS)) sure.headers.set(name, value);
        return sure;
    }
};

async function answerOf(request: Request, env: Env, ctx: unknown, { signIn = whoIs }: { signIn?: typeof whoIs } = {}): Promise<Response> {
    const url = new URL(request.url);
    // CLOUD-551: search engines are asked to list nothing, by anyone who asks.
    if (url.pathname === '/robots.txt' && request.method === 'GET') return reply(200, 'text/plain; charset=utf-8', ROBOTS);
    // CLOUD-12: read before any sign-in, so reports come in wherever Access lets them through (an admin page's
    // with the Access cookie; the form page's only if the center made /csp-report a public path).
    if (url.pathname === '/csp-report' && request.method === 'POST') return cspReport(request);
    // CLOUD-550, CLOUD-551: the form's two addresses, with a location's key, before any sign-in, which they
    // never read. Without a key that opens one they are answered as any address that isn't Kvell's, below.
    const form = await formAddress(url.pathname, env);
    if (form?.kind === 'page') {
        return request.method === 'GET' ? formPage(url, env) : reply(405, 'text/plain; charset=utf-8', 'Not here.');
    }
    if (form?.kind === 'send') {
        return request.method === 'POST' ? sendForm(request, env, form.key) : reply(405, 'text/plain; charset=utf-8', 'Not here.');
    }
    const signed = await signIn(request, env);
    if (!signed) {
        logRefusal('not signed in', url.pathname);
        return reply(403, 'text/plain; charset=utf-8', SIGN_IN);
    }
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
    const icon = ({ '/kvell-mark.svg': ['/kvell-mark.svg', 'image/svg+xml'], '/favicon.ico': ['/kvell.ico', 'image/x-icon'] } as Record<string, [string, string] | undefined>)[url.pathname];
    if (request.method === 'GET' && icon) {
        const file = await env.ASSETS.fetch(new Request(new URL(icon[0], url)));
        return reply(file.status, icon[1], file.body);
    }
    const call = /^\/apex\/([A-Za-z]+\.[A-Za-z]+)$/.exec(url.pathname);
    if (request.method !== 'POST' || !call) return reply(404, 'text/plain; charset=utf-8', 'Not here.');
    // CLOUD-1: only Kvell's own page calls: another site's page can't send this header to this address.
    if (request.headers.get('X-Kvell') !== '1' || (request.headers.get('Origin') && request.headers.get('Origin') !== url.origin)) {
        logRefusal('not from Kvell\'s own page', url.pathname);
        return reply(403, 'text/plain; charset=utf-8', SIGN_IN);
    }
    const body = await request.arrayBuffer();
    if (body.byteLength > LIMIT) return apexAnswer(reply(413, 'application/json', JSON.stringify({ ok: false, error: { message: 'That is more than Kvell can take in one go. Nothing was saved.' } })));
    // X-Kvell-Origin: this Kvell's own address, for the form's link Setup shows (CLOUD-552).
    return apexAnswer(await placeOf(env).fetch(`https://kvell/${call[1]}`, { method: 'POST', headers: { 'X-Kvell-Person': encodeURIComponent(JSON.stringify(person)), 'X-Kvell-Origin': url.origin }, body }));
}

/** CLOUD-11: an /apex answer with APEX's headers set, its body and status as they were. */
function apexAnswer(answer: Response): Response {
    const sure = new Response(answer.body, answer);
    for (const [name, value] of Object.entries(APEX)) sure.headers.set(name, value);
    return sure;
}
