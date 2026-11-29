/** Placeholder body for kit functions that are specified by tests but not written yet. */
export function notImplemented(...inputs: readonly unknown[]): never {
  throw new Error(`not implemented (${String(inputs.length)} inputs)`);
}
