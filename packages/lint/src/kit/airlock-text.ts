/** Options of `airlockCall`. */
export interface AirlockCallOptions {
  /** Add an empty `transient: []` entry (core wave B only). */
  readonly withTransient?: boolean;
  /** Indentation of the line the call starts on; continuation lines of both texts are prefixed with it. */
  readonly indent?: string;
}

/** Text of an inline `airlock({ classify: ... })(...)` call for a classify function text and a call function text. */
export function airlockCall(
  classifyText: string,
  callText: string,
  options?: AirlockCallOptions,
): string {
  throw new Error(
    `not implemented: airlockCall(${classifyText}, ${callText}, ${options?.indent ?? ''})`,
  );
}
