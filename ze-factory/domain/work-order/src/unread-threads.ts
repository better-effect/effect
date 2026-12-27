import { isRecord, isString } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import type { WorkState } from '@better-effect/zf-model';
import type { InputFile } from './inputs.ts';
import { THREADS_FILE } from './thread-inputs.ts';

const LIMITED = 'rate-limited';

export interface UnreadThreads {
  readonly cause: string;
  readonly detail: string;
}

export function unreadThreadsOf(
  state: WorkState,
  list: readonly InputFile[],
): UnreadThreads | undefined {
  if (state !== 'merge') return undefined;
  const text = list.find((file) => file.name === THREADS_FILE)?.text;
  const parsed = text === undefined ? undefined : parseJson(text);
  if (parsed?.kind !== 'ok' || !isRecord(parsed.value)) return undefined;
  const { error } = parsed.value;
  if (!isString(error)) return undefined;
  const cause = error.startsWith(`${LIMITED}: `) ? LIMITED : 'snapshot-unreadable';
  return { cause, detail: `${THREADS_FILE}: ${error}` };
}
