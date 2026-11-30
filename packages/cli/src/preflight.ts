import { join } from 'node:path';
import type { Ports } from './ports.ts';
import type { ProjectInfo } from './types.ts';

/** Lockfile names preflight accepts as proof of a reproducible install. */
export const LOCKFILE_NAMES: readonly string[] = [
  'pnpm-lock.yaml',
  'package-lock.json',
  'yarn.lock',
  'bun.lock',
  'bun.lockb',
];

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

/** Bounds of one range token (`^20.1`, `~20`, `>=20`, `20.x`, `*`); `undefined` when the token is not understood. */
function boundsOf(token: string): readonly Bound[] | undefined {
  const match =
    /^(\^|~|>=|<=|>|<|=)?\s*v?([\dxX*]+)?(?:\.([\dxX*]+))?(?:\.([\dxX*]+))?(?:[-+].*)?$/.exec(
      token,
    );
  if (match === null) return undefined;
  const op = match[1] ?? '=';
  const part = (text: string | undefined): number | undefined =>
    text === undefined || /^[xX*]$/.test(text) ? undefined : Number(text);
  const major = part(match[2]);
  const minor = part(match[3]);
  const patch = part(match[4]);
  if (major === undefined) return op === '<' ? undefined : [];
  const low: Triple = [major, minor ?? 0, patch ?? 0];
  const nextMajor: Triple = [major + 1, 0, 0];
  const nextMinor: Triple = [major, (minor ?? 0) + 1, 0];
  /** The first version after everything the partial version names. */
  const after: Triple =
    minor === undefined ? nextMajor : patch === undefined ? nextMinor : [major, minor, patch + 1];
  switch (op) {
    case '>=':
      return [{ op: '>=', version: low }];
    case '>':
      return patch === undefined ? [{ op: '>=', version: after }] : [{ op: '>', version: low }];
    case '<':
      return [{ op: '<', version: low }];
    case '<=':
      return patch === undefined ? [{ op: '<', version: after }] : [{ op: '<=', version: low }];
    case '~':
      return [
        { op: '>=', version: low },
        { op: '<', version: minor === undefined ? nextMajor : nextMinor },
      ];
    case '^': {
      const upper: Triple =
        major > 0 || minor === undefined
          ? nextMajor
          : minor > 0 || patch === undefined
            ? nextMinor
            : [0, 0, patch + 1];
      return [
        { op: '>=', version: low },
        { op: '<', version: upper },
      ];
    }
    default:
      return [
        { op: '>=', version: low },
        { op: '<', version: after },
      ];
  }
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

/** Checks the git tree is clean, a lockfile exists and the running Node satisfies `engines.node`; nothing is written. */
export async function preflight(
  project: ProjectInfo,
  ports: Ports,
  options?: PreflightOptions,
): Promise<PreflightResult> {
  const problems: string[] = [];
  const version = options?.nodeVersion ?? process.version;

  let clean = false;
  try {
    clean = await ports.git.isClean(project.cwd);
  } catch {
    clean = false;
  }
  if (!clean)
    problems.push('The git working tree is not clean; commit or revert your changes first.');
  let gitSha = '';
  try {
    gitSha = await ports.git.headSha(project.cwd);
  } catch {
    gitSha = '';
  }

  if (!(await ports.fs.exists(join(project.cwd, 'package.json')))) {
    problems.push('package.json was not found in the project root.');
  }

  let hasLockfile = false;
  for (const name of LOCKFILE_NAMES) {
    if (await ports.fs.exists(join(project.cwd, name))) hasLockfile = true;
  }
  if (!hasLockfile) {
    problems.push(
      `No lockfile found (looked for ${LOCKFILE_NAMES.join(', ')}); a frozen install needs one.`,
    );
  }

  const engines = enginesNode(project.packageJson);
  const mismatch = engines !== undefined && !satisfiesRange(version, engines);
  const allowed = mismatch && options?.allowNodeMismatch === true;
  if (mismatch && !allowed) {
    problems.push(
      `Node ${version.replace(/^v/, '')} does not satisfy engines.node "${engines}"; use a matching Node or pass --allow-node-mismatch.`,
    );
  }

  const ok = problems.length === 0;
  return {
    ok,
    problems,
    gitSha,
    node: { version, engines, mismatch, allowed },
    exitCode: ok ? 0 : 6,
  };
}
