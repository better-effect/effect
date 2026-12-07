// unreachable: ends a branch that cannot happen; inside an op the throw is a defect (DL-122).
export function unreachable(message?: string): never {
  throw new Error(message === undefined ? 'unreachable' : `unreachable: ${message}`);
}
