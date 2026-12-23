/**
 * The form's one call (KvellTimeOffForm.send, CLOUD-550), sent to the form's own address and /send
 * (`/form/<key>/send`, CLOUD-551) as JSON, with no sign-in
 * and no cookie: its answer is { outcome, errors, message }, as Salesforce's. Anything else throws, and
 * the form says it didn't send (FORM-12).
 */
export async function call(name: string, params?: unknown): Promise<unknown> {
    if (name !== 'KvellTimeOffForm.send') throw new Error('Not here.');
    const response = await fetch(`${window.location.pathname.replace(/\/+$/, '')}/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params ?? {}),
        credentials: 'omit'
    });
    if (!response.ok) throw new Error('Not sent.');
    return response.json();
}
