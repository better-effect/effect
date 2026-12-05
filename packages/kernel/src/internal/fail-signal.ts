// Internal sentinel carrying a typed failure out of a body. Deliberately not an Error: no stack is captured.

export class FailSignal {
  readonly error: unknown;

  constructor(error: unknown) {
    this.error = error;
  }
}

export function isFailSignal(value: unknown): value is FailSignal {
  return value instanceof FailSignal;
}
