import { isArray } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import type { Exec } from '@better-effect/zf-ports';
import { etagMemory, prepare, settleAnswer } from '@better-effect/zf-tracker-github';
import { GH_TIMEOUT_MS } from './config.ts';
import { done, failed } from './model/types.ts';
import type { Outcome } from './model/types.ts';

const ROUTES_KEPT = 4;

export type RepositoryRead = (route: string) => Promise<Outcome<readonly unknown[]>>;

export function repositoryReads(exec: Exec, conditional: boolean): RepositoryRead {
  const memory = conditional ? etagMemory(ROUTES_KEPT) : undefined;
  return async (route) => {
    const prepared = prepare(['api', route], { write: false }, memory);
    const read = await exec({ command: 'gh', args: prepared.args, timeout: GH_TIMEOUT_MS })({});
    if (read.kind !== 'ok') return read;
    const settled = settleAnswer(prepared, read.value, memory);
    if (settled.kind === 'answer' && settled.output.code !== 0) {
      return failed('gh could not read the changes of the repository');
    }
    const parsed = parseJson(settled.kind === 'hit' ? settled.body : settled.output.stdout);
    if (parsed.kind !== 'ok') return parsed;
    return isArray(parsed.value) ? done(parsed.value) : failed('gh gave no list');
  };
}
