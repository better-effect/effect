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
  readonly pull?: number;
  readonly head?: string;
  readonly key?: string;
}
export interface LedgerEntry {
  readonly index: number;
  readonly phase: 'intent' | 'filed' | 'done';
  readonly kind: string;
  readonly at: string;
  readonly receipt: Receipt;
  readonly sig?: string;
  readonly bodySig?: string;
}

export const LEDGER_FILE = 'effects.jsonl';
const PHASES: readonly LedgerEntry['phase'][] = Object.freeze(['intent', 'filed', 'done']);

function receiptOf(raw: unknown): Receipt {
  if (!isRecord(raw)) return {};
  const { comment, url, issue, pull, head, key } = raw;
  return {
    ...(typeof comment === 'number' ? { comment } : {}),
    ...(typeof url === 'string' ? { url } : {}),
    ...(typeof issue === 'number' ? { issue } : {}),
    ...(typeof pull === 'number' ? { pull } : {}),
    ...(typeof head === 'string' ? { head } : {}),
    ...(typeof key === 'string' ? { key } : {}),
  };
}

function phaseOf(row: Readonly<Record<string, unknown>>): LedgerEntry['phase'] | undefined {
  return PHASES.find((name) => name === row['phase']);
}

function entryOf(line: string): LedgerEntry | undefined {
  const parsed = parseJson(line);
  if (parsed.kind !== 'ok' || !isRecord(parsed.value)) return undefined;
  const { index, kind, at, sig, bodySig } = parsed.value;
  const phase = phaseOf(parsed.value);
  if (typeof index !== 'number' || typeof kind !== 'string' || typeof at !== 'string') {
    return undefined;
  }
  if (phase === undefined) return undefined;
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
