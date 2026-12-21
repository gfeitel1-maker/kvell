// Builds Kvell on Cloudflare's screens (D142) into public/app.js, with Salesforce's Apex answered by
// cloudflare/apex.js; and, on its own, the teacher's time-off form into public/form.js, with its one call
// answered by cloudflare/formSend.js (CLOUD-550), so the form's page holds no admin screen.
import { screens } from '../core/build/screens.mjs';

export default [
    screens('cloudflare/app.js', 'cloudflare/public/app.js', { apex: 'cloudflare/apex.js', part: 'cloudflare/part.js' }),
    screens('cloudflare/form.js', 'cloudflare/public/form.js', { apex: 'cloudflare/formSend.js', part: 'cloudflare/part.js' })
];
