// Builds Kvell on Cloudflare's screens (D142) into public/app.js, with Salesforce's Apex answered by
// cloudflare/apex.js.
import { screens } from '../core/build/screens.mjs';

export default screens('cloudflare/app.js', 'cloudflare/public/app.js', { apex: 'cloudflare/apex.js' });
