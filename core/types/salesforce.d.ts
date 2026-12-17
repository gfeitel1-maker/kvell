/**
 * What Salesforce gives a screen that imports a static resource: its address in a browser. In Node
 * (Jest and the connector) the rules' resource is the WebAssembly already compiled
 * (core/engine/wasm/compiled.js, jest.config.js), so the doorway takes either.
 */
declare module '@salesforce/resourceUrl/*' {
    const resource: string | WebAssembly.Module;
    export default resource;
}

/** An Apex method a screen calls: given its parameters, it answers what the method returns. */
declare module '@salesforce/apex/*' {
    const call: (params?: object) => Promise<unknown>;
    export default call;
}

/** The signed-in user's id, as Salesforce gives a screen that imports it. */
declare module '@salesforce/user/Id' {
    const id: string;
    export default id;
}
