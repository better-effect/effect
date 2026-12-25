import { spawnSync } from 'node:child_process';
import type { SpawnSyncReturns } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execPath } from 'node:process';
import { airlockSync, err, ok } from '@better-effect/core';
import type { SyncResult } from '@better-effect/core';
import { SweepError, sweepFailureOf } from '../sweep-error.ts';

export const OXLINT_CONFIG_FILE = '.oxlintrc.json';
export const OXLINT_CONFIG_FLAG = '--config';
export const OXLINT_ISOLATE_FLAG = '--disable-nested-config';
export const OXLINT_FIX_FLAG = '--fix-suggestions';
export const OXLINT_PRINT_FLAG = '--print-config';
export const OXLINT_EXIT_CLEAN = 0;
export const OXLINT_EXIT_FINDINGS = 1;
export const OXLINT_OUTPUT_LIMIT = 67_108_864;
export const OXLINT_SCRATCH_PREFIX = 'oxlint-sweep-';

function runOxlint(
  folder: string,
  args: readonly string[],
): SyncResult<SpawnSyncReturns<string>, SweepError> {
  return airlockSync(
    () =>
      spawnSync(
        execPath,
        [
          path.join(
            path.dirname(createRequire(import.meta.url).resolve('oxlint/package.json')),
            'bin/oxlint',
          ),
          OXLINT_CONFIG_FLAG,
          OXLINT_CONFIG_FILE,
          ...args,
        ],
        { cwd: folder, encoding: 'utf8', maxBuffer: OXLINT_OUTPUT_LIMIT },
      ),
    sweepFailureOf,
  );
}

export function printedConfig(root: string): SyncResult<unknown, SweepError> {
  const printed = runOxlint(root, [OXLINT_PRINT_FLAG]);
  if (printed.kind !== 'ok') return printed;
  if (printed.value.status !== OXLINT_EXIT_CLEAN) {
    return err(
      new SweepError({
        message: `oxlint cannot read ${OXLINT_CONFIG_FILE}: ${printed.value.stdout}${printed.value.stderr}`,
      }),
    );
  }
  return airlockSync((): unknown => JSON.parse(printed.value.stdout), sweepFailureOf);
}

export function fixedText(
  file: string,
  config: object,
  text: string,
): SyncResult<string, SweepError> {
  const prepared = airlockSync(() => {
    const scratch = realpathSync(mkdtempSync(path.join(tmpdir(), OXLINT_SCRATCH_PREFIX)));
    const target = path.resolve(scratch, file);
    if (!target.startsWith(`${scratch}${path.sep}`)) {
      rmSync(scratch, { recursive: true, force: true });
      return undefined;
    }
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, text);
    writeFileSync(path.join(scratch, OXLINT_CONFIG_FILE), JSON.stringify(config));
    return { scratch, target };
  }, sweepFailureOf);
  if (prepared.kind !== 'ok') return prepared;
  if (prepared.value === undefined) {
    return err(new SweepError({ message: `${file} is outside the repository` }));
  }
  const { scratch, target } = prepared.value;
  const ran = runOxlint(scratch, [
    OXLINT_ISOLATE_FLAG,
    OXLINT_FIX_FLAG,
    path.relative(scratch, target),
  ]);
  let replayed: SyncResult<string, SweepError> = ran.kind === 'ok' ? ok('') : ran;
  if (ran.kind === 'ok') {
    const clean =
      ran.value.status === OXLINT_EXIT_CLEAN || ran.value.status === OXLINT_EXIT_FINDINGS;
    replayed = clean
      ? airlockSync(() => readFileSync(target, 'utf8'), sweepFailureOf)
      : err(new SweepError({ message: `oxlint cannot replay ${file}: ${ran.value.stderr}` }));
  }
  airlockSync(() => {
    rmSync(scratch, { recursive: true, force: true });
  }, sweepFailureOf);
  return replayed.kind === 'ok' ? ok(replayed.value) : replayed;
}
