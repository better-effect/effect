import { join } from 'node:path';
import { op, panic, settle } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { runtimeVersions } from './process-info.ts';
import type { Ports } from './ports.ts';
import type { ProjectInfo } from './types.ts';
import { isString, propertyOf } from '@better-effect/kernel/guards';

export const LOCKFILE_NAMES: readonly string[] = Object.freeze([
  'pnpm-lock.yaml',
  'package-lock.json',
  'yarn.lock',
  'bun.lock',
  'bun.lockb',
]);

export interface PreflightOptions {
  readonly allowNodeMismatch?: boolean;
  readonly nodeVersion?: string;
}

export interface PreflightResult {
  readonly ok: boolean;
  readonly problems: readonly string[];
  readonly gitSha: string;
  readonly node: {
    readonly version: string;
    readonly engines: string | undefined;
    readonly mismatch: boolean;
    readonly allowed: boolean;
  };
  readonly exitCode: 0 | 6;
}

type Triple = readonly [number, number, number];

function compareTriples(a: Triple, b: Triple): number {
  const leading = [a[0] - b[0], a[1] - b[1]];
  return leading.find((part) => part !== 0 && !Number.isNaN(part)) ?? a[2] - b[2];
}

function parseTriple(text: string): Triple | undefined {
  const match = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?/.exec(text.trim());
  if (match === null) return undefined;
  return [Number(match[1]), Number(match[2] ?? 0), Number(match[3] ?? 0)];
}

interface Bound {
  readonly op: '>=' | '>' | '<' | '<=';
  readonly version: Triple;
}

interface RangeParts {
  readonly op: string;
  readonly major: number | undefined;
  readonly minor: number | undefined;
  readonly patch: number | undefined;
}

interface Partial3 {
  readonly major: number;
  readonly minor: number | undefined;
  readonly patch: number | undefined;
  readonly low: Triple;
  readonly after: Triple;
  readonly nextMajor: Triple;
  readonly nextMinor: Triple;
}

const RANGE_TOKEN: Readonly<RegExp> = Object.freeze(
  /^(\^|~|>=|<=|>|<|=)?\s*v?([\dxX*]+)?(?:\.([\dxX*]+))?(?:\.([\dxX*]+))?(?:[-+].*)?$/,
);

function wildcardPart(text: string | undefined): number | undefined {
  return text === undefined || /^[xX*]$/.test(text) ? undefined : Number(text);
}

function rangePartsOf(token: string): RangeParts | undefined {
  const match = RANGE_TOKEN.exec(token);
  if (match === null) return undefined;
  return {
    op: match[1] ?? '=',
    major: wildcardPart(match[2]),
    minor: wildcardPart(match[3]),
    patch: wildcardPart(match[4]),
  };
}

function partialOf(major: number, minor: number | undefined, patch: number | undefined): Partial3 {
  const nextMajor: Triple = [major + 1, 0, 0];
  const nextMinor: Triple = [major, (minor ?? 0) + 1, 0];
  const nextPatch: Triple = patch === undefined ? nextMinor : [major, minor ?? 0, patch + 1];
  const after: Triple = minor === undefined ? nextMajor : nextPatch;
  return { major, minor, patch, low: [major, minor ?? 0, patch ?? 0], after, nextMajor, nextMinor };
}

function caretUpper(p: Partial3): Triple {
  if (p.major > 0 || p.minor === undefined) return p.nextMajor;
  if (p.minor > 0 || p.patch === undefined) return p.nextMinor;
  return [0, 0, p.patch + 1];
}

const between = (p: Partial3, upper: Triple): readonly Bound[] => [
  { op: '>=', version: p.low },
  { op: '<', version: upper },
];

type BoundsBuilder = (p: Partial3) => readonly Bound[];

const BOUNDS_BY_OP: ReadonlyMap<string, BoundsBuilder> = new Map<string, BoundsBuilder>([
  ['>=', (p) => [{ op: '>=', version: p.low }]],
  [
    '>',
    (p) =>
      p.patch === undefined ? [{ op: '>=', version: p.after }] : [{ op: '>', version: p.low }],
  ],
  ['<', (p) => [{ op: '<', version: p.low }]],
  [
    '<=',
    (p) =>
      p.patch === undefined ? [{ op: '<', version: p.after }] : [{ op: '<=', version: p.low }],
  ],
  ['~', (p) => between(p, p.minor === undefined ? p.nextMajor : p.nextMinor)],
  ['^', (p) => between(p, caretUpper(p))],
]);

function boundsOf(token: string): readonly Bound[] | undefined {
  const parts = rangePartsOf(token);
  if (parts === undefined) return undefined;
  if (parts.major === undefined) return parts.op === '<' ? undefined : [];
  const partial = partialOf(parts.major, parts.minor, parts.patch);
  const build = BOUNDS_BY_OP.get(parts.op) ?? ((p: Partial3) => between(p, p.after));
  return build(partial);
}

function holds(version: Triple, bound: Bound): boolean {
  const order = compareTriples(version, bound.version);
  switch (bound.op) {
    case '>=':
      return order >= 0;
    case '>':
      return order > 0;
    case '<':
      return order < 0;
    case '<=':
      return order <= 0;
  }
}

export function satisfiesRange(version: string, range: string): boolean {
  const parsed = parseTriple(version);
  if (parsed === undefined) return true;
  const normalised = range
    .replaceAll(/(\S+)\s+-\s+(\S+)/g, '>=$1 <=$2')
    .replaceAll(/(\^|~|>=|<=|>|<|=)\s+/g, '$1');
  for (const alternative of normalised.split('||')) {
    const tokens = alternative
      .trim()
      .split(/\s+/)
      .filter((token) => token !== '');
    const bounds = tokens.map(boundsOf);
    if (bounds.some((entry) => entry === undefined)) return true;
    if (bounds.every((entry) => (entry ?? []).every((bound) => holds(parsed, bound)))) return true;
  }
  return false;
}

function enginesNode(manifest: Readonly<Record<string, unknown>>): string | undefined {
  return propertyOf(manifest['engines'], 'node', isString);
}

const gitState = (project: ProjectInfo, ports: Ports) =>
  op('gitState')(async (ctx): Promise<{ readonly clean: boolean; readonly gitSha: string }> => {
    const tree = await ctx.use(
      settle(
        op('askTreeClean')(async (inner) =>
          ports.git.isClean(project.cwd, { signal: inner.signal }),
        ),
      ),
    );
    if (tree.kind === 'aborted') return panic(tree.reason);
    const head = await ctx.use(
      settle(
        op('readHeadSha')(async (inner) =>
          ports.git.headSha(project.cwd, { signal: inner.signal }),
        ),
      ),
    );
    if (head.kind === 'aborted') return panic(head.reason);
    return {
      clean: tree.kind === 'ok' && tree.value,
      gitSha: head.kind === 'ok' ? head.value : '',
    };
  });

async function findLockfile(project: ProjectInfo, ports: Ports): Promise<boolean> {
  let found = false;
  for (const name of LOCKFILE_NAMES) {
    if (await ports.fs.exists(join(project.cwd, name))) found = true;
  }
  return found;
}

function nodeProblem(version: string, engines: string): string {
  return `Node ${version.replace(/^v/, '')} does not satisfy engines.node "${engines}"; use a Node version that satisfies it.`;
}

function nodeStatus(
  project: ProjectInfo,
  version: string,
  options: PreflightOptions | undefined,
): PreflightResult['node'] & { readonly problem: string | undefined } {
  const engines = enginesNode(project.packageJSON);
  const mismatch = engines !== undefined && !satisfiesRange(version, engines);
  const allowed = mismatch && options?.allowNodeMismatch === true;
  const problem =
    engines !== undefined && mismatch && !allowed ? nodeProblem(version, engines) : undefined;
  return { version, engines, mismatch, allowed, problem };
}

export const preflight = (
  project: ProjectInfo,
  ports: Ports,
  options?: PreflightOptions,
): Op<PreflightResult> =>
  op('preflight')(async (ctx): Promise<PreflightResult> => {
    const problems: string[] = [];
    const version = options?.nodeVersion ?? runtimeVersions().node;

    const { clean, gitSha } = await ctx.use(gitState(project, ports));
    if (!clean)
      problems.push('The git working tree is not clean; commit or revert your changes first.');

    if (!(await ports.fs.exists(join(project.cwd, 'package.json')))) {
      problems.push('package.json was not found in the project root.');
    }

    if (!(await findLockfile(project, ports))) {
      problems.push(
        `No lockfile found (looked for ${LOCKFILE_NAMES.join(', ')}); a frozen install needs one.`,
      );
    }

    const { engines, mismatch, allowed, problem } = nodeStatus(project, version, options);
    if (problem !== undefined) problems.push(problem);

    const ok = problems.length === 0;
    return {
      ok,
      problems,
      gitSha,
      node: { version, engines, mismatch, allowed },
      exitCode: ok ? 0 : 6,
    };
  });
