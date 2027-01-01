import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  choose,
  WORK_STATES,
  sameModelOrFamily,
  sameVendorReviewersOf,
  topModelsOf,
  topFamilyOf,
  vendorOf,
  vendorRulesOf,
} from '@better-effect/tools-pick';
import type { Worker, ModelsSetup } from '@better-effect/tools-pick';
import type { JobPass, JobPassPorts } from '@better-effect/zf-job-contract';
import { HOUR_MS, attempt, isoOf, vendorScopeOf } from '@better-effect/zf-model';
import type { TrackerComment } from '@better-effect/zf-model';
import type { BoardRead } from '@better-effect/zf-ports';
import { parseMarker } from '@better-effect/zf-process-rules';
import type { StartLineFields, StartSlot } from '@better-effect/zf-process-rules';
import { minuteOf } from './queue-body.ts';
import type { QueueNotice } from './queue-body.ts';

const WINDOW = 3 * HOUR_MS;
const LIMIT = 10;
const HEADING = 'A runner takes little work';

export function recentClaims(
  comments: readonly TrackerComment[],
  machine: string,
  now: number,
): readonly number[] {
  const times = new Map<number, number>();
  for (const comment of comments) {
    const created = Date.parse(comment.createdAt);
    if (!(created >= now - WINDOW && created <= now)) continue;
    const marker = parseMarker(comment);
    if (marker?.kind === 'claim' && marker.worker.startsWith(`${machine}/`))
      times.set(comment.id, created);
  }
  return [...times.values()].toSorted((a, b) => a - b);
}
function profile(top: boolean, text = ''): ModelsSetup {
  const topModels = top ? topModelsOf(text) : [];
  return {
    vendors: vendorRulesOf(text),
    reviewers: sameVendorReviewersOf(text),
    ...(topModels.length === 0 ? {} : { topModels }),
  };
}
interface Selection {
  readonly board: BoardRead;
  readonly pass: JobPass;
  readonly rules: ModelsSetup;
  readonly excluded: readonly string[];
}
function allowed(start: StartLineFields, slot: StartSlot): readonly string[] | undefined {
  const key = `${slot.slot}:`;
  const list = start.notes?.find((n) => n.startsWith('allowed='))?.slice('allowed='.length);
  return list
    ?.split(',')
    .find((n) => n.startsWith(key))
    ?.slice(key.length)
    .split('|');
}
function workerOf(start: StartLineFields, slot: StartSlot, input: Selection): Worker {
  const { rules, excluded } = input;
  const { model } = slot;
  const vendor = vendorOf(model, rules.vendors);
  const { topModels } = rules;
  const barred =
    excluded.some((name) => sameModelOrFamily(name, model)) ||
    (topModels !== undefined && topFamilyOf(model, topModels) === undefined);
  const own = barred ? WORK_STATES : [...WORK_STATES, 'decide'];
  const limits = allowed(start, slot);
  return {
    id: `${start.login}/${start.machine}/${slot.slot}`,
    model,
    vendor,
    states: limits === undefined ? own : own.filter((s) => limits.includes(s)),
    vendorRules: rules.vendors,
    sameVendorReviewer: rules.reviewers.includes(vendor),
    ...(topModels === undefined ? {} : { topModels }),
  };
}
function held(start: StartLineFields, scope: string): boolean {
  return start.notes?.some((note) => note.startsWith(`held=${scope}:`)) === true;
}
function active(start: StartLineFields, slot: StartSlot): boolean {
  if (slot.suffix !== '' || held(start, 'runner') || held(start, `slot:${slot.slot}`)) return false;
  const available = start.notes?.find((n) => n.startsWith('available='));
  if (
    available !== undefined &&
    !available.slice('available='.length).split(',').includes(slot.slot)
  )
    return false;
  if (start.slotLines === undefined) return true;
  return start.slotLines.some((line) => line.slot === slot.slot && line.state === 'idle');
}
function eligible(input: Selection, start: StartLineFields): Op<number | undefined> {
  return op('questions-eligible')(async (ctx) => {
    const { board, details } = input.board;
    for (const slot of start.slots) {
      if (!input.pass.mayGoOn()) break;
      if (!active(start, slot)) continue;
      const worker = workerOf(start, slot, input);
      if (held(start, vendorScopeOf(worker.vendor)) || held(start, vendorScopeOf(slot.harness)))
        continue;
      const [first] = await ctx.use(choose(board, worker, details, 1));
      if (first) return first.number;
    }
    return undefined;
  });
}
function lineOf(
  name: string,
  start: StartLineFields,
  claims: readonly number[],
  issue: number,
): string {
  const last = claims.at(-1);
  const time =
    last === undefined
      ? `started on ${minuteOf(Date.parse(start.at))}`
      : `last claim on ${minuteOf(last)}`;
  const unit = claims.length === 1 ? 'claim' : 'claims';
  return `- The runner on \`${name.replaceAll('`', '')}\` took ${String(claims.length)} ${unit} in the last 3 hours (${time}). It can take #${String(issue)}.`;
}
export function activityNotice(
  ports: JobPassPorts,
  pass: JobPass,
  board: BoardRead,
  starts: ReadonlyMap<string, StartLineFields>,
): Op<QueueNotice> {
  return op('questions-activity')(async (ctx) => {
    const lines: string[] = [];
    const notice = { heading: HEADING, lines };
    const now = ports.clock.now();
    const seen = [...starts].filter(
      ([, s]) => now - Date.parse(s.at) >= WINDOW && s.slots.some((slot) => active(s, slot)),
    );
    if (board.board.issues.length === 0 || seen.length === 0 || !pass.mayGoOn()) return notice;
    const result = await ctx.use(attempt(ports.tracker.changedComments(isoOf(now - WINDOW))));
    if (result.kind !== 'ok')
      return { heading: HEADING, lines: ['Not read in this pass: claims.'] };
    const slow = seen
      .map(([name, start]) => ({ name, start, claims: recentClaims(result.value, name, now) }))
      .filter((r) => r.claims.length < LIMIT);
    if (slow.length === 0 || !pass.mayGoOn()) return notice;
    const { config } = ports.setup;
    const models = await ctx.use(
      attempt(ports.git.showFile(ports.state().baseRef, config.modelsFile)),
    );
    if (models.kind !== 'ok')
      return { heading: HEADING, lines: ['Not read in this pass: model rules.'] };
    const input = {
      board,
      pass,
      rules: profile(config.decide.quorum === 'top-models', models.value),
      excluded: config.decide.excludedModels,
    };
    for (const { name, start, claims } of slow) {
      const issue = await ctx.use(eligible(input, start));
      if (issue !== undefined) lines.push(lineOf(name, start, claims, issue));
    }
    return notice;
  });
}
