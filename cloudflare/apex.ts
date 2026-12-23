/**
 * The screens' calls to Salesforce's Apex, made to Kvell on Cloudflare instead (cloudflare/worker.ts): the
 * same names and parameters, the same answers, and a refusal thrown as Apex throws one
 * ({ body: { message } }), so kvellSalesforceApp runs here unchanged. Cloudflare Access signs the admin
 * in; the X-Kvell header marks the call as Kvell's own page's (CLOUD-1).
 */
/** The Worker's answer to a call (cloudflare/front.ts, cloudflare/place.ts). */
interface Answer {
    ok: boolean;
    value?: unknown;
    error: { message: string };
}

const SIGNED_OUT = 'Your sign-in has ended. Reload the page to sign in again.';

export async function call(name: string, params?: unknown): Promise<unknown> {
    let response: Response;
    try {
        response = await fetch(`/apex/${name}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Kvell': '1' },
            body: JSON.stringify(params ?? {}),
            redirect: 'manual' // a sign-in that ended sends the call to Access's sign-in page
        });
    } catch {
        throw Object.assign(new Error('offline'), { body: { message: "Kvell didn't answer. Check the internet connection, then reload the page." } });
    }
    if (response.status === 401 || response.status === 403 || response.type === 'opaqueredirect') throw Object.assign(new Error('closed'), { body: { message: SIGNED_OUT } });
    let answer: Answer;
    try {
        answer = (await response.json()) as Answer; // the Worker's own answer: not checked here, as it never was
    } catch {
        throw Object.assign(new Error('unreadable'), { body: { message: 'Something went wrong. Please reload the page and try again.' } });
    }
    if (answer.ok) return answer.value;
    throw Object.assign(new Error(answer.error.message), { body: { message: answer.error.message } });
}
