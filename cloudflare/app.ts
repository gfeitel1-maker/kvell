// Kvell on Cloudflare (D142): the same frame as in Salesforce (kvellSalesforceApp), its Apex calls
// answered by the center's own Kvell (cloudflare/apex.ts, cloudflare/worker.ts).
import { createElement } from 'lwc';
import KvellSalesforceApp from 'c/kvellSalesforceApp';

// No Salesforce header over the page here, so nothing to keep clear of (SHOW-143): the frame's 138px
// for that header would push the list of screens and the side column below the first cards.
const frame = createElement('c-kvell-salesforce-app', { is: KvellSalesforceApp });
frame.style.setProperty('--kv-host-top', '0px');
document.getElementById('app')!.appendChild(frame); // the page (core/build/page.html) always holds it
