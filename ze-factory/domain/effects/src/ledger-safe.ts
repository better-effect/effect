import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { StateError } from '@better-effect/zf-model';
import { LEDGER_FILE, ledgerOf } from '@better-effect/zf-state';
import type { LedgerEntry } from '@better-effect/zf-state';
import type { RunFolderPort } from '@better-effect/zf-ports';
import { RUNNER_FILE_MAX, refusalText } from '@better-effect/zf-work-order';

function textOf(files: RunFolderPort, runDir: string): Op<string | undefined, StateError> {
  return op<{ errors: StateError }>('read-ledger-text')(async (ctx) => {
    const read = await ctx.use(files.readSafe(runDir, LEDGER_FILE, RUNNER_FILE_MAX));
    if (read.kind === 'text') return read.text;
    if (read.kind === 'missing') return undefined;
    const message = refusalText(LEDGER_FILE, read.why, RUNNER_FILE_MAX);
    return ctx.fail(
      new StateError({ message, file: `${runDir}/${LEDGER_FILE}`, problems: [message] }),
    );
  });
}

export function readLedger(
  files: RunFolderPort,
  runDir: string,
): Op<readonly LedgerEntry[], StateError> {
  return op<{ errors: StateError }>('read-ledger-safe')(async (ctx) =>
    ledgerOf(await ctx.use(textOf(files, runDir))),
  );
}

function joined(before: string, entry: LedgerEntry): string {
  const line = JSON.stringify(entry);
  return before === '' || before.endsWith('\n') ? `${before}${line}\n` : `${before}\n${line}\n`;
}

export function appendLedger(
  files: RunFolderPort,
  runDir: string,
  entry: LedgerEntry,
): Op<void, StateError> {
  return op<{ errors: StateError }>('append-ledger-safe')(async (ctx) => {
    const before = await ctx.use(textOf(files, runDir));
    await ctx.use(files.write(runDir, LEDGER_FILE, joined(before ?? '', entry)));
  });
}

export function dropIntent(
  files: RunFolderPort,
  runDir: string,
  index: number,
  which: 'all' | 'newest',
): Op<void, StateError> {
  return op<{ errors: StateError }>('drop-ledger-intent')(async (ctx) => {
    const entries = ledgerOf(await ctx.use(textOf(files, runDir)));
    const isIntent = (entry: LedgerEntry): boolean =>
      entry.index === index && entry.phase === 'intent';
    const newest = entries.findLastIndex(isIntent);
    const kept = entries.filter((entry, at) =>
      which === 'all' ? !isIntent(entry) : at !== newest,
    );
    await ctx.use(
      files.write(runDir, LEDGER_FILE, kept.map((entry) => `${JSON.stringify(entry)}\n`).join('')),
    );
  });
}
