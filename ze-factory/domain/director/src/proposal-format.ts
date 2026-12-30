import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model';
import { ranOf } from '@better-effect/zf-ports';
import { prepareEnv } from '@better-effect/zf-worktrees';
import type { Held } from './finish-common.ts';
import type { ActInput } from './finish-stage.ts';
import { unsafePath } from './proposal-common.ts';
import { passed, printedLines } from './proposal-upkeep.ts';
import type { UpkeepInput } from './proposal-upkeep.ts';

export const FORMAT_BIN = 'node_modules/oxfmt/bin/oxfmt';
export const FORMAT_ARGS: readonly string[] = Object.freeze([
  '--config',
  '.oxfmtrc.json',
  '--disable-nested-config',
  '--no-error-on-unmatched-pattern',
]);
export const FORMAT_STEP_MS = 120_000;

export function formatChanged(a: ActInput, held: Held, input: UpkeepInput): Op<void> {
  return op('format-changed')(async (inner) => {
    if (input.files.length === 0) return;
    const { d } = a;
    const ran = await inner.use(
      ranOf(
        d.exec({
          command: 'node',
          args: [
            `${d.mainClone}/${FORMAT_BIN}`,
            ...FORMAT_ARGS,
            ...input.files.map((file) => `./${file}`),
          ],
          cwd: input.path,
          env: prepareEnv(d.mainClone, d.commands.cacheFolder),
          timeout: FORMAT_STEP_MS,
        }),
      ),
    );
    if (passed(ran)) return;
    d.log.event({
      slot: held.slot.slot,
      runId: held.run.runId,
      event: 'format-failed',
      detail: { files: input.files.length, why: printedLines(ran) },
    });
  });
}

const MAIN = 'origin/main';

export function namesOf(a: ActInput, cwd: string, to: string): Op<readonly string[] | undefined> {
  return op('format-names')(async (inner) => {
    const read = await inner.use(attempt(a.d.git.diff(cwd, `${MAIN}...${to}`, true)));
    if (read.kind !== 'ok') return undefined;
    return read.value.split('\n').filter((line) => line !== '');
  });
}

export function ownFiles(a: ActInput, cwd: string): Op<readonly string[]> {
  return op('format-own-files')(async (inner) => {
    const { frozenSha } = a.order.facts;
    const own = await inner.use(namesOf(a, cwd, 'HEAD'));
    const frozen = frozenSha === null ? [] : await inner.use(namesOf(a, cwd, frozenSha));
    if (own === undefined || frozen === undefined) {
      a.d.log.event({ slot: a.r.slot, event: 'format-own-unread' });
      return [];
    }
    return own.filter((file) => !frozen.includes(file) && !unsafePath(file));
  });
}

export function patchedPaths(patch: string): readonly string[] {
  return [...patch.matchAll(/^diff --git a\/(.+) b\/\1$/gmu)].flatMap((found) => found[1] ?? []);
}

export function formatOthers(
  a: ActInput,
  held: Held,
  input: { readonly path: string; readonly patched: readonly string[] },
): Op<readonly string[] | undefined> {
  return op('format-others')(async (inner) => {
    const own = await inner.use(ownFiles(a, input.path));
    const files = own.filter((file) => !input.patched.includes(file));
    if (files.length === 0) return files;
    await inner.use(formatChanged(a, held, { path: input.path, files }));
    const left = await inner.use(attempt(a.d.git.changedPaths(input.path)));
    if (left.kind !== 'ok') return undefined;
    const changed = new Set(left.value.map((each) => each.path));
    return files.filter((file) => changed.has(file));
  });
}
