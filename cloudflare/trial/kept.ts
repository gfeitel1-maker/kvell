// Stands in for c/kvellKept in the trial site's build (rollup.config.mjs beside this): the trial keeps
// nothing in the browser (CLOUD-581), so nothing is read back and nothing is kept; the rail opens as it
// always does and folds or widens for the page's life only.
export function recall() {
    return null;
}

export function keep() {}
