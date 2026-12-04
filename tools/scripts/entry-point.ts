export const EVAL_FLAG = /^(?:-[ep]{1,2}|--(?:eval|print)(?:=.*)?)$/su;

export const STDIN_ENTRY = '-';

export function isEntryPoint(
  file: string,
  entry: string | undefined,
  execArgv: readonly string[],
): boolean {
  throw new Error(`not implemented: ${file} ${String(entry)} ${String(execArgv.length)}`);
}
