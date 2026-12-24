/** Who someone is on Cloudflare, from the email they sign in with alone: for the front, and for the place, which names people who haven't signed in yet. */
import type { Person } from 'kvell/cloudflare';

/** An admin as Kvell knows them: an id made from their email that never changes, and a first name. */
export async function personOf(email: string): Promise<Person> {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(email)));
    const id = `cf-${[...digest.slice(0, 10)].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
    const first = email.split('@')[0].split(/[._+-]/)[0].replace(/[^\p{L}\p{N}]/gu, '');
    return { id, email, name: first ? first.charAt(0).toUpperCase() + first.slice(1) : 'Admin' };
}
