import { notImplemented } from '@better-effect/kernel';

export const EVAL_FLAG = /^(?:-[ep]{1,2}|--(?:eval|print)(?:=.*)?)$/su;

export const STDIN_ENTRY = '-';

export const isEntryPoint: (
  file: string,
  entry: string | undefined,
  execArgv: readonly string[],
) => boolean = notImplemented;
