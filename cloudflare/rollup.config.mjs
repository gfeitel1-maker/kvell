// Builds Kvell on Cloudflare's screens (D142) into public/app.js, with Salesforce's Apex answered by
// cloudflare/apex.ts; and, on its own, the teacher's time-off form into public/form.js, with its one call
// answered by cloudflare/formSend.ts (CLOUD-550), so the form's page holds no admin screen.
import { screens } from '../core/build/screens.mjs';

export default [
    screens('cloudflare/app.ts', 'cloudflare/public/app.js', { apex: 'cloudflare/apex.ts', part: 'cloudflare/part.ts' }),
    screens('cloudflare/form.ts', 'cloudflare/public/form.js', { apex: 'cloudflare/formSend.ts', part: 'cloudflare/part.ts' })
];
