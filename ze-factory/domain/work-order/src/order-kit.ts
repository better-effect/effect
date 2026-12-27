import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { Ran } from '@better-effect/zf-ports';
import type { BranchFacts } from './branch-inputs.ts';
import type { DiffRead } from './inputs.ts';
import type { LinkedBody } from './linked-bodies.ts';
import type { GroupFacts } from './queue-group.ts';

export interface LogFacts {
  readonly failedLogs: Map<number, string>;
  readonly group: GroupFacts | undefined;
}
export interface DiffAndBranch {
  readonly diff: DiffRead | undefined;
  readonly branch: BranchFacts | undefined;
}
export interface LinkedFacts {
  readonly text: string | undefined;
  readonly bodies: readonly LinkedBody[];
}

interface KitParts {
  readonly logs: LogFacts;
  readonly diff: DiffAndBranch;
  readonly linked: LinkedFacts;
  readonly history: string;
  readonly planChanges: string;
  readonly baseCheck: Ran;
}
export type KitPart = keyof KitParts;
interface Kept<A> {
  readonly print: string;
  readonly value: A;
  readonly at: number;
  readonly ms: number;
}
export type KitCells = { [Part in KitPart]?: Kept<KitParts[Part]> };
export interface KitUse {
  readonly part: KitPart;
  readonly kept: boolean;
  readonly ms: number;
}
export interface OrderKit {
  readonly cells: KitCells;
  readonly uses: KitUse[];
  readonly waited: { ms: number };
  readonly now: () => number;
  readonly maxAgeMs: number;
}

export function newKit(now: () => number, maxAgeMs: number, cells: KitCells = {}): OrderKit {
  return { cells, uses: [], waited: { ms: 0 }, now, maxAgeMs };
}

export interface KitAsk<Part extends KitPart> {
  readonly part: Part;
  readonly print: string | undefined;
  readonly good: (value: KitParts[Part]) => boolean;
  readonly make: Op<KitParts[Part]>;
}

export function fromKit<Part extends KitPart>(
  kit: OrderKit | undefined,
  ask: KitAsk<Part>,
): Op<KitParts[Part]> {
  const { part, print, good, make } = ask;
  if (kit === undefined || print === undefined) return make;
  return op('from-order-kit')(async (ctx) => {
    const { cells, uses, waited, maxAgeMs } = kit;
    const held: Kept<KitParts[Part]> | undefined = cells[part];
    const from = kit.now();
    if (held?.print === print && from - held.at < maxAgeMs) {
      uses.push({ part, kept: true, ms: held.ms });
      return held.value;
    }
    const waitedBefore = waited.ms;
    const value = await ctx.use(make);
    const ms = Math.max(0, kit.now() - from - (waited.ms - waitedBefore));
    uses.push({ part, kept: false, ms });
    const cell: Kept<KitParts[Part]> = { print, value, at: from, ms };
    if (good(value)) Object.assign(cells, { [part]: cell });
    return value;
  });
}

const AFTER_COLLECT: KitPart = 'baseCheck';

function longest(uses: readonly KitUse[]): number {
  return Math.max(0, ...uses.map((use) => use.ms));
}

export function savedMsOf(uses: readonly KitUse[]): number {
  const reads = uses.filter((use) => use.part !== AFTER_COLLECT);
  const made = longest(reads.filter((use) => !use.kept));
  const check = uses.filter((use) => use.part === AFTER_COLLECT && use.kept);
  return Math.max(0, longest(reads.filter((use) => use.kept)) - made) + longest(check);
}
