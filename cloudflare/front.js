/**
 * The front of Kvell on Cloudflare (CLOUD-1): it answers the browser. It lets in only someone Cloudflare
 * Access signed in (signin.js), gives them Kvell's screens, and passes each call their screens make to
 * the place (place.js), with who is asking. Two addresses alone are answered before that, to anyone: the
 * teacher's time-off form (`/form/<key>`) and its one call (`/form/<key>/send`), which read no sign-in and
 * reach no admin's data (CLOUD-550). The key is the center's secret KVELL_FORM_KEY (D241, CLOUD-551):
 * without it the form's addresses are answered as any other unknown address. `/robots.txt` asks search
 * engines to list nothing.
 */
import { whoIs } from './signin.js';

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
async function cspReport(request) {
    const text = await bodyUpTo(request, REPORT_LIMIT);
    let directive = 'unknown';
    try {
        const sent = JSON.parse(text ?? '');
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
export function logRefusal(reason, pathname) {
    const path = /form/i.test(pathname) ? '/form/…' : pathname;
    console.warn(`Kvell refused (403): ${reason} at ${path}`);
}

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

/** CLOUD-550: the most a form request may be (a note of 1000 characters, each escaped, is under 7 KB). */
export const FORM_LIMIT = 16 * 1024;
/** What the form sends, as KvellTimeOffForm.send takes it: nothing else reaches the place. */
const FORM_FIELDS = ['email', 'kind', 'firstDay', 'lastDay', 'wholeDay', 'startTime', 'endTime', 'note', 'extra', 'elapsedMs', 'location'];
const OUTCOMES = new Set(['sent', 'check', 'tooMany', 'full', 'closed', 'refused']);
const ERROR_KEYS = ['email', 'kind', 'firstDay', 'lastDay', 'times', 'note'];

/** The body, or null when it is more than `limit` bytes (counted as it comes, whatever the request says). */
async function bodyUpTo(request, limit) {
    if (Number(request.headers.get('Content-Length') ?? 0) > limit) return null;
    if (!request.body) return '';
    const reader = request.body.getReader();
    const parts = [];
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

/** CLOUD-551: the shortest a form key may be, and the shape it must have, or there is no form. */
export const FORM_KEY_MIN = 32;
const FORM_KEY = /^[A-Za-z0-9_-]+$/;

async function digestOf(text) {
    return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}

/**
 * CLOUD-551 (D241): whether the key in the address is the center's, compared in constant time (both
 * hashed first, so neither its length nor where it first differs shows in the time taken). With no
 * key set, or one too short, nothing matches, so there is no form at all.
 */
export async function formKeyMatches(given, env) {
    const key = String(env.KVELL_FORM_KEY ?? '');
    if (key.length < FORM_KEY_MIN || !FORM_KEY.test(key) || typeof given !== 'string') return false;
    const [a, b] = await Promise.all([digestOf(given), digestOf(key)]);
    let differ = 0;
    for (let i = 0; i < a.length; i++) differ |= a[i] ^ b[i];
    return differ === 0;
}

/** CLOUD-551: the form's address it is, 'page' or 'send', with its key checked; otherwise null. */
async function formAddress(pathname, env) {
    const m = /^\/form\/([^/]+)(\/send)?$/.exec(pathname);
    if (!m || !(await formKeyMatches(m[1], env))) return null;
    return m[2] ? 'send' : 'page';
}

const ROBOTS = 'User-agent: *\nDisallow: /\n';

let formMade = null; // the form's page and its policy, made once for each copy of the Worker

/** CLOUD-550, FORM-2: the page holding only the form, its script written into it and allowed by its hash alone. */
async function formPage(url, env) {
    formMade ??= await makeFormPage(url, env);
    if (!formMade) return reply(404, 'text/plain; charset=utf-8', 'Not here.');
    return new Response(formMade.html, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8', ...HEADERS, 'Content-Security-Policy': formMade.policy } });
}

async function makeFormPage(url, env) {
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
async function sendForm(request, env) {
    const type = (request.headers.get('Content-Type') ?? '').split(';')[0].trim().toLowerCase();
    if (type !== 'application/json') return reply(415, 'text/plain; charset=utf-8', 'Not here.');
    const text = await bodyUpTo(request, FORM_LIMIT);
    if (text === null) return reply(413, 'text/plain; charset=utf-8', 'Not here.');
    let sent;
    try {
        sent = JSON.parse(text);
    } catch {
        return reply(400, 'text/plain; charset=utf-8', 'Not here.');
    }
    if (!sent || typeof sent !== 'object' || Array.isArray(sent)) return reply(400, 'text/plain; charset=utf-8', 'Not here.');
    // FORM-7, FORM-8: a bot is thanked here, as the keeper would thank it, without asking the place, so a
    // flood of them never queues behind the admins' calls (the keeper drops them the same way too).
    const bot = (typeof sent.extra === 'string' && sent.extra !== '') || typeof sent.elapsedMs !== 'number' || !(sent.elapsedMs >= 3000);
    if (bot) return reply(200, 'application/json', JSON.stringify({ outcome: 'sent', errors: {}, message: null }));
    const fields = Object.fromEntries(FORM_FIELDS.map((f) => [f, Object.hasOwn(sent, f) ? sent[f] : null]));
    const place = env.KVELL.get(env.KVELL.idFromName('kvell'));
    let got;
    try {
        got = await (await place.fetch('https://kvell/form', { method: 'POST', body: JSON.stringify(fields) })).json();
    } catch {
        got = null;
    }
    const answer = got?.ok ? got.value : null;
    if (!answer || !OUTCOMES.has(answer.outcome)) return reply(503, 'text/plain; charset=utf-8', 'Not sent.');
    const errors = Object.fromEntries(ERROR_KEYS.filter((k) => typeof answer.errors?.[k] === 'string').map((k) => [k, answer.errors[k]]));
    const message = answer.outcome === 'refused' && typeof answer.message === 'string' ? answer.message : null;
    return reply(200, 'application/json', JSON.stringify({ outcome: answer.outcome, errors, message }));
}

export const front = {
    async fetch(request, env, ctx, options) {
        const answer = await answerOf(request, env, ctx, options);
        // CLOUD-10: the answer's own headers may be fixed (the place's), so it is copied before they are set.
        const sure = new Response(answer.body, answer);
        for (const [name, value] of Object.entries(ALWAYS)) sure.headers.set(name, value);
        return sure;
    }
};

async function answerOf(request, env, ctx, { signIn = whoIs } = {}) {
    const url = new URL(request.url);
    // CLOUD-551: search engines are asked to list nothing, by anyone who asks.
    if (url.pathname === '/robots.txt' && request.method === 'GET') return reply(200, 'text/plain; charset=utf-8', ROBOTS);
    // CLOUD-12: read before any sign-in, so reports come in wherever Access lets them through (an admin page's
    // with the Access cookie; the form page's only if the center made /csp-report a public path).
    if (url.pathname === '/csp-report' && request.method === 'POST') return cspReport(request);
    // CLOUD-550, CLOUD-551: the form's two addresses, with the center's key, before any sign-in, which they
    // never read. Without the key they are answered as any address that isn't Kvell's, below.
    const form = await formAddress(url.pathname, env);
    if (form === 'page') {
        return request.method === 'GET' ? formPage(url, env) : reply(405, 'text/plain; charset=utf-8', 'Not here.');
    }
    if (form === 'send') {
        return request.method === 'POST' ? sendForm(request, env) : reply(405, 'text/plain; charset=utf-8', 'Not here.');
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
    const icon = { '/kvell-mark.svg': ['/kvell-mark.svg', 'image/svg+xml'], '/favicon.ico': ['/kvell.ico', 'image/x-icon'] }[url.pathname];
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
    const place = env.KVELL.get(env.KVELL.idFromName('kvell'));
    return apexAnswer(await place.fetch(`https://kvell/${call[1]}`, { method: 'POST', headers: { 'X-Kvell-Person': encodeURIComponent(JSON.stringify(person)) }, body }));
}

/** CLOUD-11: an /apex answer with APEX's headers set, its body and status as they were. */
function apexAnswer(answer) {
    const sure = new Response(answer.body, answer);
    for (const [name, value] of Object.entries(APEX)) sure.headers.set(name, value);
    return sure;
}
