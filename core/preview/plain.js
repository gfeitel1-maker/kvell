/**
 * An example center as the trial site shows it (CLOUD-582): every text in it without " (synthetic)", so
 * its name, its messages' sign-off and its printouts read as a center's would. Nothing else changes.
 */
export function withoutSynthetic(value) {
    if (typeof value === 'string') return value.replaceAll(' (synthetic)', '');
    if (Array.isArray(value)) return value.map(withoutSynthetic);
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, withoutSynthetic(v)]));
    return value;
}
