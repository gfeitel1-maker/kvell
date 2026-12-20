// The teacher's time-off form on Cloudflare (CLOUD-550, FORM-2): only the form, built on its own into
// public/form.js, which the front writes into the form's page. Its one call goes to /form/<key>/send
// (formSend.js), never to Kvell's admin calls.
import { createElement } from 'lwc';
import KvellTimeOffPage from 'c/kvellTimeOffPage';

const page = createElement('c-kvell-time-off-page', { is: KvellTimeOffPage });
// FORM-22: the location the link names, checked by the keeper.
page.location = new URLSearchParams(window.location.search).get('location') || undefined;
document.getElementById('form').appendChild(page);
