/** Observable log of the turn a failure into a value example, one line per step. */
export function scenario(): Promise<readonly string[]> {
  return Promise.reject(new Error('not implemented: cause-settle'));
}
