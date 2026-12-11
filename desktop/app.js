// Kvell on one computer (D141): the same frame as in Salesforce (kvellSalesforceApp), its Apex calls
// answered by Kvell here (desktop/apex.js, desktop/server.mjs).
import { createElement } from 'lwc';
import KvellSalesforceApp from 'c/kvellSalesforceApp';
import { key } from './apex';

const root = document.getElementById('app');
if (key()) {
    root.appendChild(createElement('c-kvell-salesforce-app', { is: KvellSalesforceApp }));
} else {
    const p = document.createElement('p');
    p.id = 'closed';
    p.textContent = 'This page has been closed. Open Kvell from its own icon to go on.';
    root.appendChild(p);
}
