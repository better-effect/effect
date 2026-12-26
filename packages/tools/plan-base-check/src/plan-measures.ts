import path from 'node:path';
import { causeOf, op, panic, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import { parsePlan, readersOfText } from '@better-effect/tools-plan-readers';
import type { Plan } from '@better-effect/tools-plan-readers';
import { measureLines, plannedIdsOf } from './measures.ts';
import type { MainFacts } from './measures.ts';
import { issueOf, lockedPackages, pointLines, redFilesOf } from './plan-points.ts';
import type { PointFacts } from './plan-points.ts';
import {
  filesWithIds,
  generatedAmong,
  packageNamesOnMain,
  textOnMain,
  trackedOnMain,
} from './repository.ts';

export const MEASURE_PREFIX = 'plan-measures:';
export const READER_LIMIT = 60;
const PROJECT_FILE = 'project.json';
const LOCK_FILE = 'pnpm-lock.yaml';
const ALLOW_KEY = 'commitAllow';
const BUILT_IN_TARGETS: readonly string[] = Object.freeze(['typecheck']);
const NX_COMMANDS: readonly string[] = Object.freeze(['sync:check']);
const READER_LINE = '  ';
const SPEC = '.spec.ts (';
const SCANS = '(holds the folder ';
const PAGE = '.md (';

export interface MeasureSite {
  readonly cwd: string;
  readonly guide: string;
  readonly decisions: string | undefined;
  readonly workspace: string | undefined;
  readonly allow: string | undefined;
  readonly issue: number | undefined;
}

function recordOf(value: unknown): Readonly<Record<string, unknown>> {
  return isRecord(value) ? value : {};
}

function jsonOnMain(cwd: string, file: string): Readonly<Record<string, unknown>> {
  const parsed = parseJson(textOnMain(cwd, file));
  return parsed.kind === 'ok' ? recordOf(parsed.value) : {};
}

function targetsOf(
  cwd: string,
  tracked: ReadonlySet<string>,
): ReadonlyMap<string, ReadonlySet<string>> {
  const projects = [...tracked].filter((file) => path.posix.basename(file) === PROJECT_FILE);
  return new Map(
    projects.flatMap((file) => {
      const { name, targets } = jsonOnMain(cwd, file);
      return typeof name === 'string'
        ? [[name, new Set(Object.keys(recordOf(targets)))] as const]
        : [];
    }),
  );
}

export function mainFactsOf(site: MeasureSite, text: string): MainFacts {
  const { cwd, decisions, workspace } = site;
  const tracked = trackedOnMain(cwd);
  return {
    tracked,
    targets: workspace === undefined ? new Map() : targetsOf(cwd, tracked),
    sharedTargets: new Set([
      ...BUILT_IN_TARGETS,
      ...Object.keys(
        workspace === undefined ? {} : recordOf(jsonOnMain(cwd, workspace)['targetDefaults']),
      ),
    ]),
    scripts: new Set([
      ...NX_COMMANDS,
      ...Object.keys(recordOf(jsonOnMain(cwd, 'package.json')['scripts'])),
    ]),
    testIds: filesWithIds(cwd, plannedIdsOf(text)),
    decisions: decisions === undefined ? '' : textOnMain(cwd, decisions),
  };
}

function allowedFor(cwd: string, file: string, issue: number): readonly string[] {
  const entries = jsonOnMain(cwd, file)[ALLOW_KEY];
  return (Array.isArray(entries) ? entries : [])
    .map((entry: unknown) => recordOf(entry))
    .flatMap((entry) =>
      entry['issue'] === issue && typeof entry['path'] === 'string' ? [entry['path']] : [],
    );
}

function pointFactsOf(site: MeasureSite, text: string, plan: Plan): PointFacts {
  const { cwd, allow } = site;
  const issue = site.issue ?? issueOf(text);
  return {
    generated: generatedAmong(cwd, redFilesOf(text, plan)),
    issue,
    allowed: allow === undefined || issue === undefined ? undefined : allowedFor(cwd, allow, issue),
    locked: lockedPackages(textOnMain(cwd, LOCK_FILE)),
    ownPackages: packageNamesOnMain(cwd),
  };
}

function rankOf(line: string): number {
  if (line.includes(PAGE)) return 3;
  if (line.includes(SCANS)) return 2;
  return line.includes(SPEC) ? 0 : 1;
}

export function shortReaders(lines: readonly string[]): readonly string[] {
  const readers = lines.filter((line) => line.startsWith(READER_LINE));
  const ranked = readers.toSorted((a, b) => rankOf(a) - rankOf(b));
  const left = ranked.length - READER_LIMIT;
  return [
    ...lines.filter((line) => line.startsWith('plan-readers:') || line.startsWith('unparsed')),
    ...ranked.slice(0, READER_LIMIT),
    ...(left > 0 ? [`${READER_LINE}and ${String(left)} more`] : []),
  ];
}

function readerLines(text: string, cwd: string, guide: string): Op<readonly string[]> {
  return op('reader-lines')(async (ctx) => {
    const read = await ctx.use(settle(readersOfText(text, { root: cwd, guide })));
    if (read.kind === 'ok') return shortReaders(read.value.lines);
    if (read.kind !== 'failure') return panic(causeOf(read));
    return [`plan-readers: not run: ${read.error.message}`];
  });
}

export function planMeasures(text: string, site: MeasureSite): Op<readonly string[]> {
  return op('plan-measures')(async (ctx) => {
    const facts = mainFactsOf(site, text);
    if (facts.tracked.size === 0) return [`${MEASURE_PREFIX} not run: origin/main cannot be read.`];
    const plan = parsePlan(text, facts.tracked);
    const points = [
      ...measureLines(text, plan, facts),
      ...pointLines(text, plan, pointFactsOf(site, text, plan)),
    ];
    const count = `${String(points.length)} ${points.length === 1 ? 'point' : 'points'}`;
    return [
      `${MEASURE_PREFIX} ${count} to look at. A point refuses nothing: check it, then correct the plan or leave it.`,
      ...points.map((point) => `- ${point}`),
      ...(await ctx.use(readerLines(text, site.cwd, site.guide))),
    ];
  });
}
