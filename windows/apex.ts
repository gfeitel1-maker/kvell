/**
 * The screens' calls to Salesforce's Apex, made to Kvell on this computer instead (windows/server.ts):
 * the same names and parameters, the same answers, and a refusal thrown as Apex throws one
 * ({ body: { message } }), so kvellSalesforceApp runs here unchanged. The key that lets this page in
 * (DESK-1) comes in the address Kvell opened, and is kept for this tab only.
 */
const KEY = 'kvell-key';

export function key() {
    const given = new URLSearchParams(window.location.hash.slice(1)).get('key');
    if (given) {
        window.sessionStorage.setItem(KEY, given);
        window.history.replaceState(null, '', window.location.pathname);
    }
    return window.sessionStorage.getItem(KEY);
}

export async function call(name: string, params?: unknown) {
    const response = await fetch(`/apex/${name}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Kvell-Key': key() ?? '' },
        body: JSON.stringify(params ?? {})
    });
    if (response.status === 403) throw Object.assign(new Error('closed'), { body: { message: 'Open Kvell from its own icon to go on.' } });
    const answer = (await response.json()) as { ok?: boolean; value?: unknown; error: { message: string } }; // a cast: what windows/server.ts answers, as it writes it
    if (answer.ok) return answer.value;
    throw Object.assign(new Error(answer.error.message), { body: { message: answer.error.message } });
}
