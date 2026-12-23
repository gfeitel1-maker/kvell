// Kvell on one computer (D141): the same frame as in Salesforce (kvellSalesforceApp), its Apex calls
// answered by Kvell here (windows/apex.ts, windows/server.ts).
import { createElement } from 'lwc';
import KvellSalesforceApp from 'c/kvellSalesforceApp';
import { key } from './apex.ts';

const root = document.getElementById('app')!; // the page (core/build/page.html) always holds it
if (key()) {
    // No Salesforce header over the page here, so nothing to keep clear of (SHOW-143): the frame's 138px
    // for that header would push the list of screens and the side column below the first cards.
    const frame = createElement('c-kvell-salesforce-app', { is: KvellSalesforceApp });
    frame.style.setProperty('--kv-host-top', '0px');
    root.appendChild(frame);
} else {
    const p = document.createElement('p');
    p.id = 'closed';
    p.className = 'page-note';
    p.textContent = 'This page has been closed. Open Kvell from its own icon to go on.';
    root.appendChild(p);
}
