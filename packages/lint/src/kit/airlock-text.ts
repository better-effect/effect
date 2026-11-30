/** `--semantics airlockTransient=...`: `preserve` writes `retry: false` (Effect never retried), `enable` leaves it out. */
export type AirlockTransientSemantics = 'preserve' | 'enable';

/** Options of `airlockCall`. */
export interface AirlockCallOptions {
  /** Add an empty `transient: []` entry (core wave B only). */
  readonly withTransient?: boolean;
  /** Whether `retry: false` is written; `preserve` when absent. */
  readonly airlockTransient?: AirlockTransientSemantics;
  /** Indentation of the line the call starts on; continuation lines of both texts are prefixed with it. */
  readonly indent?: string;
  /** Spelling of `airlock` in the file (see `emittedName`); `airlock` when absent. */
  readonly name?: string;
}

function indentContinuation(text: string, indent: string): string {
  return text.split('\n').join(`\n${indent}`);
}

/** Text of an inline `airlock({ classify: ... })(...)` call for a classify function text and a call function text. */
export function airlockCall(
  classifyText: string,
  callText: string,
  options?: AirlockCallOptions,
): string {
  const indent = options?.indent ?? '';
  const classify = indentContinuation(classifyText, indent);
  const call = indentContinuation(callText, indent);
  const transient = options?.withTransient === true ? ', transient: []' : '';
  // `retry: false` or no key at all: `retry: undefined` fails under exactOptionalPropertyTypes.
  const retry = options?.airlockTransient === 'enable' ? '' : ', retry: false';
  return `${options?.name ?? 'airlock'}({ classify: ${classify}${transient}${retry} })(${call})`;
}
