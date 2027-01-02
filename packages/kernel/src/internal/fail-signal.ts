export class FailSignal<E = unknown> {
  readonly error: E;
  readonly opName: string;

  constructor(error: E, opName: string) {
    this.error = error;
    this.opName = opName;
  }
}

export function isFailSignal(value: unknown): value is FailSignal {
  return value instanceof FailSignal;
}
