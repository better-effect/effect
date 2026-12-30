export class FailSignal<E = unknown> {
  readonly #brand = true;
  readonly error: E;
  readonly opName: string;

  constructor(error: E, opName: string) {
    this.error = error;
    this.opName = opName;
    Object.freeze(this);
  }

  static is(value: unknown): value is FailSignal {
    return typeof value === 'object' && value !== null && #brand in value;
  }
}

export function isFailSignal(value: unknown): value is FailSignal {
  return FailSignal.is(value);
}
