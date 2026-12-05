# Kvell

Teacher coverage for early childhood admin teams. Salesforce unmanaged package first, then a
Windows program with the center's own backend.

The product decisions and the builders' spec live in the project wiki
(`../wiki/decisions.md`, `../wiki/product/spec.md`). This repository holds the code.

## Trying it without Salesforce

`preview/syntheticCenter.js` is a made-up center: 30 rooms, three teachers per room (one lead),
5 floats, and a demo Monday with absences, covers and a room closing early. Build the preview with
`npm run preview:build`, then serve the `preview` folder (the project's `kvell-preview` launch
setting does this on port 5310). Every name in it is invented.
