// Kvell on Cloudflare (D142): the same frame as in Salesforce (kvellSalesforceApp), its Apex calls
// answered by the center's own Kvell (cloudflare/apex.js, cloudflare/worker.js).
import { createElement } from 'lwc';
import KvellSalesforceApp from 'c/kvellSalesforceApp';

document.getElementById('app').appendChild(createElement('c-kvell-salesforce-app', { is: KvellSalesforceApp }));
