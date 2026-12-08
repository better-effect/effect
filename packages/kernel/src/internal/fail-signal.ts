export class FailSignal {
  readonly error: unknown;

  constructor(error: unknown) {
    this.error = error;
  }
}

export function isFailSignal(value: unknown): value is FailSignal {
  return value instanceof FailSignal;
}
