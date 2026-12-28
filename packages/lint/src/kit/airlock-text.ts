export type AirlockTransientSemantics = 'preserve' | 'enable';

export interface AirlockCallOptions {
  readonly airlockTransient?: AirlockTransientSemantics;
  readonly indent?: string;
  readonly name?: string;
  readonly mark?: string;
}

function indentContinuation(text: string, indent: string): string {
  return text.split('\n').join(`\n${indent}`);
}

export function airlockCall(
  classifyText: string,
  callText: string,
  options?: AirlockCallOptions,
): string {
  const indent = options?.indent ?? '';
  const classify = indentContinuation(classifyText, indent);
  const call = indentContinuation(callText, indent);
  const retry = options?.airlockTransient === 'enable' ? '' : ', retryOnError: false';
  const mark = options?.mark === undefined ? '' : `, '${options.mark}': true`;
  return `${options?.name ?? 'airlock'}({ classify: ${classify}${retry}${mark} })(${call})`;
}
