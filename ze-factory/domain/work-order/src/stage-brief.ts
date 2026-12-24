import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model';
import type { StateError, WorkOrder } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import { allowedMarkersOf } from '@better-effect/zf-process-rules';
import type { RunFiles } from '@better-effect/zf-state';

export const BRIEF_FILE = 'brief.md';
export const BRIEF_MAX = 28_000;
export const BRIEF_MARKERS_FILE = 'common-knowledge/tracker/markers.md';
export const BRIEF_ORDER_FILE = 'common-knowledge/team-tools/work-order.md';

const PLAN_PARTS: readonly string[] = Object.freeze([
  'routes/in-plan-by-kind-of-issue.md',
  'responsibilities/plan/write-a-plan.md',
  'responsibilities/plan/list-the-files.md',
  'repository/steps/plan.md',
  'repository/responsibilities/plan/plan-the-migration.md',
  'responsibilities/plan/check-the-size.md',
  'responsibilities/plan/hand-off-a-plan.md',
  'common-knowledge/planning/plan-sections.md',
  'common-knowledge/pipeline/5w1h.md',
]);
const VERDICT_PARTS: readonly string[] = Object.freeze([
  'routes/after-a-verdict.md',
  'responsibilities/any-stage/request-changes.md',
  'common-knowledge/review/reviews-and-verdicts.md',
  'common-knowledge/review/critical-and-non-critical-findings.md',
]);
const PLAN_REVIEW_PARTS: readonly string[] = Object.freeze([
  'responsibilities/plan-review/review-a-plan.md',
  'responsibilities/plan-review/check-the-spec-match.md',
  'responsibilities/plan-review/check-the-criteria.md',
  'responsibilities/plan-review/check-the-file-list.md',
  'responsibilities/plan-review/check-the-standards.md',
  'responsibilities/plan-review/check-the-shape.md',
  'responsibilities/plan-review/write-the-plan-verdict.md',
  ...VERDICT_PARTS,
  'common-knowledge/review/findings.md',
  'responsibilities/plan-review/approve-a-not-needed-plan.md',
]);

export const BRIEF_PARTS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  'routes/in-plan.md': PLAN_PARTS,
  'routes/in-plan-review-by-conclusion.md': PLAN_REVIEW_PARTS,
  'responsibilities/plan-review/confirm-a-verification.md': VERDICT_PARTS,
  'responsibilities/plan-review/write-the-plan-verdict.md': Object.freeze([
    'common-knowledge/review/reviews-and-verdicts.md',
  ]),
});

export interface Brief {
  readonly path: string;
  readonly holds: readonly string[];
  readonly left: readonly string[];
  readonly text: string;
}

export interface BriefDoc {
  readonly path: string;
  readonly text: string | undefined;
}

export interface BriefSources {
  readonly docs: readonly BriefDoc[];
  readonly markers: string | undefined;
}

function bytesOf(text: string): number {
  return Buffer.byteLength(text, 'utf8');
}

export function briefPathsOf(order: WorkOrder, folder: string): readonly string[] | undefined {
  const prefix = `${folder}/`;
  if (!order.entry.path.startsWith(prefix)) return undefined;
  const entry = order.entry.path.slice(prefix.length);
  const parts = BRIEF_PARTS[entry];
  return parts === undefined
    ? undefined
    : [entry, ...parts.filter((part) => part !== entry)].map((part) => `${prefix}${part}`);
}

export function markerLinesOf(order: WorkOrder, markers: string | undefined): readonly string[] {
  if (markers === undefined) return [];
  const lines = markers.split('\n');
  return allowedMarkersOf(order.state).flatMap((key) =>
    lines.filter((line) => line.startsWith(`- \`${key}\`:`)),
  );
}

function sectionOf(doc: { readonly path: string; readonly text: string }): string {
  return `\n===== \`${doc.path}\` =====\n\n${doc.text.trim()}\n`;
}

function listOf(paths: readonly string[]): readonly string[] {
  return paths.map((path) => `- \`${path}\``);
}

interface Parts {
  readonly order: WorkOrder;
  readonly folder: string;
  readonly held: readonly string[];
  readonly left: readonly string[];
  readonly markerLines: readonly string[];
}

function headOf(parts: Parts): string {
  const { order, folder, held, left, markerLines } = parts;
  const markersFile = `${folder}/${BRIEF_MARKERS_FILE}`;
  return [
    `# Brief of the work order ${order.runId}`,
    '',
    `The agent-director made this file when it wrote your order. It holds the entry file of your order and the process documents of the state \`${order.state}\` that most runs read. Each document below is the whole text of its file in the main clone \`${order.mainClone}\` at \`${order.mainSha}\`. Follow these documents as if you had opened them there. Start at the first one.`,
    '',
    'When a document names a file of the list "Documents in this brief", read it below. Do not open it. Open another process file in the main clone only when a step sends you to it and your case needs it.',
    `In \`trace.read\` of your result, list each document of this brief that you followed by its own path, for example \`${order.entry.path}\`, and each other process file that you opened. Do not list this brief.`,
    '',
    '## Documents in this brief',
    '',
    ...listOf(held),
    ...(left.length === 0
      ? []
      : [
          '',
          '## Documents of this state that this brief does not hold',
          '',
          'They did not fit, or the agent-director could not read them. Open one in the main clone when a step sends you to it.',
          '',
          ...listOf(left),
        ]),
    ...(markerLines.length === 0
      ? []
      : [
          '',
          '## The marker lines of this state',
          '',
          `These are the lines of \`${markersFile}\` for the marker keys that your order allows. Open that file only for a marker of another state, or for its rules of reading a marker.`,
          '',
          ...markerLines,
        ]),
    '',
    '## The result file',
    '',
    `The part "How you answer" of your work order holds the rules of the result file for this state. Open \`${folder}/${BRIEF_ORDER_FILE}\` only for an outcome, a blocked case or an effect that the order does not explain.`,
    '',
  ].join('\n');
}

export function briefTextOf(
  order: WorkOrder,
  folder: string,
  sources: BriefSources,
): Brief | undefined {
  const [entry, ...rest] = sources.docs;
  if (entry?.text === undefined || entry.path !== order.entry.path) return undefined;
  const markerLines = markerLinesOf(order, sources.markers);
  const all = sources.docs.map((doc) => doc.path);
  const widest = headOf({ order, folder, held: all, left: all, markerLines });
  const first = { path: entry.path, text: entry.text };
  const held = [first];
  const left: string[] = [];
  let size = bytesOf(widest) + bytesOf(sectionOf(first));
  if (size > BRIEF_MAX) return undefined;
  for (const doc of rest) {
    const { path, text } = doc;
    const cost = text === undefined ? 0 : bytesOf(sectionOf({ path, text }));
    if (text === undefined || size + cost > BRIEF_MAX) {
      left.push(path);
    } else {
      held.push({ path, text });
      size += cost;
    }
  }
  const holds = held.map((doc) => doc.path);
  const head = headOf({ order, folder, held: holds, left, markerLines });
  return {
    path: `${order.runDir}/${BRIEF_FILE}`,
    holds,
    left,
    text: `${head}${held.map(sectionOf).join('')}`,
  };
}

export type BriefGit = Pick<GitPort, 'showFile'>;

function textOf(git: BriefGit, order: WorkOrder, path: string): Op<string | undefined> {
  return op('brief-document')(async (ctx) => {
    const read = await ctx.use(attempt(git.showFile(order.mainSha, path)));
    return read.kind === 'ok' ? read.value : undefined;
  });
}

export function briefOf(git: BriefGit, order: WorkOrder, folder: string): Op<Brief | undefined> {
  return op('stage-brief')(async (ctx) => {
    const paths = briefPathsOf(order, folder);
    if (paths === undefined) return undefined;
    const docs: BriefDoc[] = [];
    for (const path of paths) {
      docs.push({ path, text: await ctx.use(textOf(git, order, path)) });
      if (docs[0]?.text === undefined) return undefined;
    }
    const markers = await ctx.use(textOf(git, order, `${folder}/${BRIEF_MARKERS_FILE}`));
    return briefTextOf(order, folder, { docs, markers });
  });
}

export function writeBrief(files: RunFiles, brief: Brief | undefined): Op<void, StateError> {
  return op<{ errors: StateError }>('write-brief')(async (ctx) => {
    if (brief !== undefined) await ctx.use(files.writeText(brief.path, brief.text));
  });
}
