/** Options of `airlockCall`. */
export interface AirlockCallOptions {
  /** Add an empty `transient: []` entry (core wave B only). */
  readonly withTransient?: boolean;
  /** Indentation of the line the call starts on; continuation lines of both texts are prefixed with it. */
  readonly indent?: string;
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
  return `airlock({ classify: ${classify}${transient} })(${call})`;
}
