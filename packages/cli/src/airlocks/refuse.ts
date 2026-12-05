export function refuse(failure: Error): never {
  throw new TypeError(`not implemented: ${failure.message}`);
}
