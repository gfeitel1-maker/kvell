/**
 * Said in plain words, before Kvell's source is read, when this Node can't run its TypeScript files by itself
 * (T27). Kvell's source runs straight from its `.ts` files on Node 22.18 and later (the version in .nvmrc is
 * newer still); Node 22.13 to 22.17 builds it but can't run it; older Node does neither. `npm run windows`
 * runs this first. Exits with 1 and the sentence on stderr, or says nothing.
 */
if (!process.features.typescript) {
    process.stderr.write(
        `Kvell needs Node 22.18 or newer to run from its source, and this is Node ${process.versions.node}. ` +
            'Install a newer Node (https://nodejs.org), or run Kvell.exe, which carries its own, then try again.\n'
    );
    process.exit(1);
}
