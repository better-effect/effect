import { vendorNamed } from './vendors.ts';
import type { VendorRule } from './vendors.ts';

export const QUORUM_PICKS = 2;
export const DECIDE_QUORUMS = Object.freeze(['vendors', 'top-models'] as const);
export type DecideQuorum = (typeof DECIDE_QUORUMS)[number];

export type PickFields = ReadonlyMap<string, string>;

export type DecideRefusal =
  | 'not a top model'
  | 'asker unknown'
  | 'asker vendor, asker worker unknown'
  | 'worker asked the question'
  | 'worker picked already'
  | 'two picks stand';

export interface DecideQuestion {
  readonly body: string;
  readonly picks: readonly PickFields[] | undefined;
  readonly rules: readonly VendorRule[];
  readonly topModels: readonly string[];
}

export interface DecideWorker {
  readonly id: string;
  readonly model: string;
  readonly vendor: string;
}

export interface CountedPick {
  readonly worker: string | undefined;
  readonly family: string | undefined;
  readonly vendor: string | undefined;
}

const PICK_WORD = 'PICK ';
const FIELD: Readonly<RegExp> = Object.freeze(/^(\w[\w-]*)=(\S+)$/u);
const RUN_ID: Readonly<RegExp> = Object.freeze(/^(\S+)@\d{8}T\d{6}Z$/u);

export function sameWorkerID(left: string, right: string): boolean {
  return left === right || left.endsWith(`/${right}`) || right.endsWith(`/${left}`);
}

export function pickFieldsOf(body: string): PickFields | undefined {
  const line = body.split(/\r?\n/u, 1)[0] ?? '';
  if (!line.startsWith(PICK_WORD)) return undefined;
  const fields = new Map<string, string>();
  for (const word of line.slice(PICK_WORD.length).split(/\s+/u)) {
    const last = word.endsWith(':');
    const [, name, value] = FIELD.exec(last ? word.slice(0, -1) : word) ?? [];
    if (name !== undefined && value !== undefined && !fields.has(name)) fields.set(name, value);
    if (last) break;
  }
  return fields;
}

export function topFamilyOf(model: string, topModels: readonly string[]): string | undefined {
  const words = model
    .slice(model.lastIndexOf('/') + 1)
    .toLowerCase()
    .split('-');
  return topModels.find((family) => words.includes(family));
}

export function askerVendor(body: string, rules: readonly VendorRule[]): string | undefined {
  const named = new Set<string | undefined>();
  for (const found of body.matchAll(/^Asker-vendor:[ \t]*(\S.*?)[ \t]*\r?$/gmu))
    named.add(vendorNamed(found[1] ?? '', rules));
  const [only] = named;
  return named.size === 1 ? only : undefined;
}

export function askerWorkersOf(body: string): readonly string[] {
  const lines = [...body.matchAll(/^Asker-worker:[ \t]*(\S+)[ \t]*\r?$/gmu)].map(
    (found) => found[1],
  );
  const filed = [
    ...body.matchAll(/^Filed by the agent-director from the question of run (\S+?)\.?\r?$/gmu),
  ].map((found) => RUN_ID.exec(found[1] ?? '')?.[1]);
  return [...new Set([...lines, ...filed].filter((id) => id !== undefined))];
}

function vendorOfPick(fields: PickFields, rules: readonly VendorRule[]): string | undefined {
  return vendorNamed(fields.get('vendor') ?? '', rules);
}

interface Asker {
  readonly workers: readonly string[];
  readonly vendor: string | undefined;
}

function askerOf(q: DecideQuestion): Asker {
  return { workers: askerWorkersOf(q.body), vendor: askerVendor(q.body, q.rules) };
}

function otherVendor(asker: Asker, vendor: string | undefined): boolean {
  return asker.vendor !== undefined && vendor !== undefined && asker.vendor !== vendor;
}

function pickOf(fields: PickFields, q: DecideQuestion): CountedPick {
  return {
    worker: RUN_ID.exec(fields.get('run') ?? '')?.[1],
    family: topFamilyOf(fields.get('model') ?? '', q.topModels),
    vendor: vendorOfPick(fields, q.rules),
  };
}

function namesWorker(ids: readonly string[], worker: string | undefined): boolean {
  return worker !== undefined && ids.some((id) => sameWorkerID(id, worker));
}

function countsAsTop(pick: CountedPick, asker: Asker): boolean {
  if (pick.family === undefined || pick.worker === undefined) return false;
  return asker.workers.length > 0 || otherVendor(asker, pick.vendor);
}

export function countedPicks(q: DecideQuestion): readonly CountedPick[] {
  const asker = askerOf(q);
  const counted: CountedPick[] = [];
  const seen = new Set<string | undefined>();
  for (const pick of (q.picks ?? []).map((fields) => pickOf(fields, q))) {
    const barred = [...asker.workers, ...counted.flatMap((each) => each.worker ?? [])];
    const firstOfVendor = otherVendor(asker, pick.vendor) && !seen.has(pick.vendor);
    seen.add(pick.vendor);
    if (namesWorker(barred, pick.worker)) continue;
    if (countsAsTop(pick, asker) || firstOfVendor) counted.push(pick);
  }
  return counted.slice(0, QUORUM_PICKS);
}

function askerRefusal(q: DecideQuestion, worker: DecideWorker): DecideRefusal | undefined {
  const asker = askerOf(q);
  if (asker.workers.length > 0) {
    return namesWorker(asker.workers, worker.id) ? 'worker asked the question' : undefined;
  }
  if (asker.vendor === undefined) return 'asker unknown';
  return otherVendor(asker, worker.vendor) ? undefined : 'asker vendor, asker worker unknown';
}

export function decideRefusal(q: DecideQuestion, worker: DecideWorker): DecideRefusal | undefined {
  if (topFamilyOf(worker.model, q.topModels) === undefined) return 'not a top model';
  const asked = askerRefusal(q, worker);
  if (asked !== undefined) return asked;
  const pickers = (q.picks ?? []).flatMap((fields) => pickOf(fields, q).worker ?? []);
  if (namesWorker(pickers, worker.id)) return 'worker picked already';
  return countedPicks(q).length === QUORUM_PICKS ? 'two picks stand' : undefined;
}

export function decideRank(q: DecideQuestion, worker: DecideWorker): number {
  const family = topFamilyOf(worker.model, q.topModels);
  const sameFamily = countedPicks(q).some((pick) => pick.family === family);
  const sameVendor = !otherVendor(askerOf(q), worker.vendor);
  return Number(sameFamily) * 2 + Number(sameVendor);
}
