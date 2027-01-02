import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import type { StateError } from '@better-effect/zf-model';
import type { RunFolderPort } from '@better-effect/zf-ports';

export interface Receipt {
  readonly comment?: number;
  readonly url?: string;
  readonly issue?: number;
  readonly parent?: number;
  readonly pull?: number;
  readonly head?: string;
  readonly key?: string;
}
export interface LedgerEntry {
  readonly index: number;
  readonly phase: 'intent' | 'done' | 'linked';
  readonly kind: string;
  readonly at: string;
  readonly receipt: Receipt;
  readonly sig?: string;
  readonly bodySig?: string;
}

export const LEDGER_FILE = 'effects.jsonl';

function receiptOf(raw: unknown): Receipt {
  if (!isRecord(raw)) return {};
  const { comment, url, issue, parent, pull, head, key } = raw;
  return {
    ...(typeof comment === 'number' ? { comment } : {}),
    ...(typeof url === 'string' ? { url } : {}),
    ...(typeof issue === 'number' ? { issue } : {}),
    ...(typeof parent === 'number' ? { parent } : {}),
    ...(typeof pull === 'number' ? { pull } : {}),
    ...(typeof head === 'string' ? { head } : {}),
    ...(typeof key === 'string' ? { key } : {}),
  };
}

function isPhase(phase: unknown): phase is LedgerEntry['phase'] {
  return phase === 'intent' || phase === 'done' || phase === 'linked';
}

function entryOf(line: string): LedgerEntry | undefined {
  const parsed = parseJson(line);
  if (parsed.kind !== 'ok' || !isRecord(parsed.value)) return undefined;
  const { index, phase, kind, at, sig, bodySig } = parsed.value;
  if (typeof index !== 'number' || typeof kind !== 'string' || typeof at !== 'string') {
    return undefined;
  }
  if (!isPhase(phase)) return undefined;
  return {
    index,
    phase,
    kind,
    at,
    receipt: receiptOf(parsed.value['receipt']),
    ...(typeof sig === 'string' ? { sig } : {}),
    ...(typeof bodySig === 'string' ? { bodySig } : {}),
  };
}

export function ledgerOf(text: string | undefined): readonly LedgerEntry[] {
  return (text ?? '')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .flatMap((line) => {
      const entry = entryOf(line);
      return entry === undefined ? [] : [entry];
    });
}

export function readLedger(
  files: RunFolderPort,
  runDir: string,
): Op<readonly LedgerEntry[], StateError> {
  return op<{ errors: StateError }>('read-ledger')(async (ctx) =>
    ledgerOf(await ctx.use(files.read(runDir, LEDGER_FILE))),
  );
}

export function appendLedger(
  files: RunFolderPort,
  runDir: string,
  entry: LedgerEntry,
): Op<void, StateError> {
  return op<{ errors: StateError }>('append-ledger')(async (ctx) => {
    const before = (await ctx.use(files.read(runDir, LEDGER_FILE))) ?? '';
    const separator = before === '' || before.endsWith('\n') ? '' : '\n';
    await ctx.use(
      files.write(runDir, LEDGER_FILE, `${before}${separator}${JSON.stringify(entry)}\n`),
    );
  });
}

export function entryFor(
  ledger: readonly LedgerEntry[],
  index: number,
): { readonly intent: boolean; readonly done: LedgerEntry | undefined } {
  const mine = ledger.filter((entry) => entry.index === index);
  return {
    intent: mine.some((entry) => entry.phase === 'intent'),
    done: mine.find((entry) => entry.phase === 'done'),
  };
}

export function unlinkedOf(ledger: readonly LedgerEntry[]): readonly LedgerEntry[] {
  const linked = new Set(
    ledger.filter((entry) => entry.phase === 'linked').map((entry) => entry.index),
  );
  return ledger.filter(
    (entry) =>
      entry.phase === 'done' && entry.receipt.parent !== undefined && !linked.has(entry.index),
  );
}
