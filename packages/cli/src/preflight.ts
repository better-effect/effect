import { join } from 'node:path';
import type { Ports } from './ports.ts';
import type { ProjectInfo } from './types.ts';

/** Lockfile names preflight accepts as proof of a reproducible install. */
export const LOCKFILE_NAMES: readonly string[] = Object.freeze([
  'pnpm-lock.yaml',
  'package-lock.json',
  'yarn.lock',
  'bun.lock',
  'bun.lockb',
]);

/** Inputs of the preflight that tests and flags override. */
export interface PreflightOptions {
  /** Record a Node/engines mismatch instead of refusing (`--allow-node-mismatch`). */
  readonly allowNodeMismatch?: boolean;
  /** The running Node version (`process.version` when absent). */
  readonly nodeVersion?: string;
}

/** What the preflight found; `exitCode` is 6 (NOT_REPRODUCIBLE) when `ok` is false. */
export interface PreflightResult {
  readonly ok: boolean;
  /** One plain sentence per refusal reason; empty when `ok`. */
  readonly problems: readonly string[];
  /** Git SHA of HEAD (empty when the tree could not be read). */
  readonly gitSha: string;
  /** Running Node version and the `engines.node` range of the project (`undefined` when none). */
  readonly node: {
    readonly version: string;
    readonly engines: string | undefined;
    /** True when the version does not satisfy the range. */
    readonly mismatch: boolean;
    /** True when the mismatch was accepted through `allowNodeMismatch`. */
    readonly allowed: boolean;
  };
  readonly exitCode: 0 | 6;
}

type Triple = readonly [number, number, number];

/** Compares two versions: negative when `a` is lower. */
function compareTriples(a: Triple, b: Triple): number {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

function parseTriple(text: string): Triple | undefined {
  const match = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?/.exec(text.trim());
  if (match === null) return undefined;
  return [Number(match[1]), Number(match[2] ?? 0), Number(match[3] ?? 0)];
}

/** A comparator is a half-open or closed bound on a version. */
interface Bound {
  readonly op: '>=' | '>' | '<' | '<=';
  readonly version: Triple;
}

/** A range token cut into its operator and the (possibly partial) version it names. */
interface RangeParts {
  readonly op: string;
  readonly major: number | undefined;
  readonly minor: number | undefined;
  readonly patch: number | undefined;
}

/** A partial version with a known major, plus the versions derived from it. */
interface Partial3 {
  readonly major: number;
  readonly minor: number | undefined;
  readonly patch: number | undefined;
  readonly low: Triple;
  /** The first version after everything the partial version names. */
  readonly after: Triple;
  readonly nextMajor: Triple;
  readonly nextMinor: Triple;
}

const RANGE_TOKEN = Object.freeze(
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
  const after: Triple =
    minor === undefined ? nextMajor : patch === undefined ? nextMinor : [major, minor, patch + 1];
  return { major, minor, patch, low: [major, minor ?? 0, patch ?? 0], after, nextMajor, nextMinor };
}

/** Exclusive upper bound of a caret range: the leftmost non-zero part is the one that may not change. */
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

/** Bounds of one range token (`^20.1`, `~20`, `>=20`, `20.x`, `*`); `undefined` when the token is not understood. */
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

/** True when `version` satisfies the `engines` style range; a range that cannot be read is treated as satisfied. */
export function satisfiesRange(version: string, range: string): boolean {
  const parsed = parseTriple(version);
  if (parsed === undefined) return true;
  const normalised = range
    .replace(/(\S+)\s+-\s+(\S+)/g, '>=$1 <=$2')
    .replace(/(\^|~|>=|<=|>|<|=)\s+/g, '$1');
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

function enginesNode(packageJson: Readonly<Record<string, unknown>>): string | undefined {
  const engines = packageJson['engines'];
  if (typeof engines !== 'object' || engines === null) return undefined;
  const node: unknown = Reflect.get(engines, 'node');
  return typeof node === 'string' ? node : undefined;
}

async function gitState(
  project: ProjectInfo,
  ports: Ports,
): Promise<{ readonly clean: boolean; readonly gitSha: string }> {
  let clean = false;
  try {
    clean = await ports.git.isClean(project.cwd);
  } catch {
    clean = false;
  }
  let gitSha = '';
  try {
    gitSha = await ports.git.headSha(project.cwd);
  } catch {
    gitSha = '';
  }
  return { clean, gitSha };
}

async function findLockfile(project: ProjectInfo, ports: Ports): Promise<boolean> {
  let found = false;
  for (const name of LOCKFILE_NAMES) {
    if (await ports.fs.exists(join(project.cwd, name))) found = true;
  }
  return found;
}

function nodeProblem(version: string, engines: string): string {
  return `Node ${version.replace(/^v/, '')} does not satisfy engines.node "${engines}"; use a matching Node or pass --allow-node-mismatch.`;
}

function nodeStatus(
  project: ProjectInfo,
  version: string,
  options: PreflightOptions | undefined,
): PreflightResult['node'] & { readonly problem: string | undefined } {
  const engines = enginesNode(project.packageJson);
  const mismatch = engines !== undefined && !satisfiesRange(version, engines);
  const allowed = mismatch && options?.allowNodeMismatch === true;
  const problem =
    engines !== undefined && mismatch && !allowed ? nodeProblem(version, engines) : undefined;
  return { version, engines, mismatch, allowed, problem };
}

/** Checks the git tree is clean, a lockfile exists and the running Node satisfies `engines.node`; nothing is written. */
export async function preflight(
  project: ProjectInfo,
  ports: Ports,
  options?: PreflightOptions,
): Promise<PreflightResult> {
  const problems: string[] = [];
  const version = options?.nodeVersion ?? process.version;

  const { clean, gitSha } = await gitState(project, ports);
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
}
