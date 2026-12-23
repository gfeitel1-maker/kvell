// The teacher's time-off form on Cloudflare (CLOUD-550, FORM-2): only the form, built on its own into
// public/form.js, which the front writes into the form's page. Its one call goes to /form/<key>/send
// (formSend.ts), never to Kvell's admin calls. The key in the address names the location (CLOUD-551), so
// the page names none itself.
import { createElement } from 'lwc';
import KvellTimeOffPage from 'c/kvellTimeOffPage';

const page = createElement('c-kvell-time-off-page', { is: KvellTimeOffPage });
document.getElementById('form')!.appendChild(page); // the page (cloudflare/form.html) always holds it
