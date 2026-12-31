import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { Ran } from '@better-effect/zf-ports';

export const NX_GRAPH_ERRORS: readonly string[] = Object.freeze([
  'Failed to process the project graph',
  'Unable to create nodes',
]);
export const NX_LINE_ERRORS: readonly string[] = Object.freeze(["Cannot find project '"]);
export const PREPARE_WAITS_MS: readonly number[] = Object.freeze([5_000, 20_000]);
export const PAUSE_SLICE_MS = 1_000;
export const SIGNAL_EXIT_FLOOR = 128;
const NX_LINE_MARK = 'NX ';
const TIMEOUT_TEXT: Readonly<RegExp> = Object.freeze(/: no end after \d+ ms$/u);
const TRANSIENT_TEXT: Readonly<RegExp> = Object.freeze(
  /\b(?:ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|EBUSY|EMFILE|EAGAIN|ENOMEM|EPIPE)\b|socket hang up|ERR_PNPM_(?:META_)?FETCH|ERR_PNPM_TARBALL|cannot lock|unable to acquire lock|could not resolve host/iu,
);

function printedOf(ran: Ran): string {
  return ran.kind === 'ran' ? `${ran.output.stdout}${ran.output.stderr}` : '';
}

function nxLinesOf(ran: Ran): readonly string[] {
  if (ran.kind !== 'ran' || ran.output.code === 0) return [];
  return printedOf(ran)
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter((line) => line.startsWith(NX_LINE_MARK));
}

export function graphFailed(ran: Ran): boolean {
  if (ran.kind !== 'ran' || ran.output.code === 0) return false;
  const printed = printedOf(ran);
  if (NX_GRAPH_ERRORS.some((text) => printed.includes(text))) return true;
  return nxLinesOf(ran).some((line) => NX_LINE_ERRORS.some((text) => line.includes(text)));
}

export function projectAbsent(project: string | undefined, ran: Ran): boolean {
  if (project === undefined) return false;
  const text = `Cannot find project '${project}'`;
  return nxLinesOf(ran).some((line) => line.includes(text));
}

export function timedOut(ran: Ran): boolean {
  return ran.kind === 'error' && TIMEOUT_TEXT.test(ran.text);
}

export function passedRan(ran: Ran): boolean {
  return ran.kind === 'ran' && ran.output.code === 0;
}

export function retryable(ran: Ran): boolean {
  if (ran.kind === 'error') return true;
  if (ran.output.code >= SIGNAL_EXIT_FLOOR || ran.output.code < 0) return true;
  return TRANSIENT_TEXT.test(printedOf(ran)) || graphFailed(ran);
}

export function waitOf(waits: readonly number[], attempt: number): number {
  return waits[Math.min(attempt, waits.length) - 1] ?? 0;
}

export function pauseOf(signal: { readonly aborted: boolean }, ms: number): Op<void> {
  return op('prepare-pause')(async (ctx) => {
    for (let left = ms; left > 0 && !signal.aborted; left -= PAUSE_SLICE_MS) {
      await ctx.sleep(Math.min(left, PAUSE_SLICE_MS));
    }
  });
}
