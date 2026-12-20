import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  listFolder,
  makeFolder,
  readTextFile,
  removePathOf,
  writeAtomicFile,
} from './airlocks/files-io.ts';
import type { AttemptLedger } from '@better-effect/zf-ports/internal/attempts-port.ts';
import type { StateError } from '@better-effect/zf-model/internal/errors.ts';

export const LEDGER_FOLDER_MODE = 0o700;

export interface AttemptLedgerInput {
  readonly folder: string;
  readonly pid: number;
}

function fileOf(input: AttemptLedgerInput, issue: number, action: string): string {
  return path.join(input.folder, `${String(issue)}.${action}`);
}

function countOf(text: string | undefined): number {
  const count = Number.parseInt(text?.trim() ?? '', 10);
  return Number.isSafeInteger(count) && count > 0 ? count : 0;
}

export function attemptLedger(input: AttemptLedgerInput): AttemptLedger {
  const read = (issue: number, action: string): Op<number, StateError> =>
    op<{ errors: StateError }>('attempt-read')(async (ctx) =>
      countOf(await ctx.use(readTextFile(fileOf(input, issue, action)))),
    );
  return {
    read,
    count: (issue, action) =>
      op<{ errors: StateError }>('attempt-count')(async (ctx) => {
        const next = (await ctx.use(read(issue, action))) + 1;
        await ctx.use(makeFolder(input.folder, LEDGER_FOLDER_MODE));
        await ctx.use(
          writeAtomicFile(fileOf(input, issue, action), `${String(next)}\n`, input.pid),
        );
        return next;
      }),
    clear: (issue, action) =>
      op<{ errors: StateError }>('attempt-clear')(async (ctx) => {
        await ctx.use(removePathOf(fileOf(input, issue, action), false));
      }),
    clearItem: (issue) =>
      op<{ errors: StateError }>('attempt-clear-item')(async (ctx) => {
        const names = await ctx.use(listFolder(input.folder));
        for (const name of names.filter((each) => each.startsWith(`${String(issue)}.`))) {
          await ctx.use(removePathOf(path.join(input.folder, name), false));
        }
      }),
  };
}
