import { causeOf, op, panic, settle } from '@better-effect/core';
import type { Op, Result } from '@better-effect/core';
import { errorMessage, isRecord } from '@better-effect/kernel/guards';
import { isEffectPackage } from './check/package-json.ts';
import { THIRD_PARTY_ADDITIONS } from './deps.ts';
import { satisfiesRange } from './preflight.ts';

export const PERMISSIVE_LICENCES: readonly string[] = Object.freeze([
  'MIT',
  'Apache-2.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'ISC',
]);

export const REGISTRY_CHECK_DEFAULTS = Object.freeze({ maintainedWithin: 31_536_000_000 });

export interface RegistryClient {
  readonly packument: (name: string) => Promise<unknown>;
}

export type RegistryRule =
  | 'licence'
  | 'deprecated'
  | 'effect-dependency'
  | 'maintained'
  | 'registry';

export interface RegistryFinding {
  readonly name: string;
  readonly version: string | undefined;
  readonly rule: RegistryRule;
  readonly message: string;
}

export interface RegistryCheckOptions {
  readonly now: number;
  readonly maintainedWithin?: number;
  readonly additions?: Readonly<Record<string, string>>;
}

const STABLE_VERSION = Object.freeze(
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/,
);
const MILLISECONDS_PER_DAY = 86_400_000;
const CHECKED_DEPENDENCY_FIELDS = Object.freeze(['dependencies', 'peerDependencies'] as const);

interface Packument {
  readonly versions: Readonly<Record<string, unknown>>;
  readonly time: Readonly<Record<string, unknown>>;
}

interface Resolved {
  readonly name: string;
  readonly version: string;
  readonly facts: Readonly<Record<string, unknown>>;
}

interface Maintenance {
  readonly now: number;
  readonly maintainedWithin: number;
}

interface Addition extends Maintenance {
  readonly name: string;
  readonly spec: string;
}

function registryFinding(name: string, message: string): RegistryFinding {
  return { name, version: undefined, rule: 'registry', message };
}

function resolvedFinding(
  resolved: Resolved,
  rule: RegistryRule,
  statement: string,
): RegistryFinding {
  const { name, version } = resolved;
  return { name, version, rule, message: `${name}@${version} ${statement}` };
}

function readPackument(
  name: string,
  answer: Result<unknown, unknown>,
): Packument | RegistryFinding {
  if (answer.kind !== 'ok') {
    const cause = errorMessage(causeOf(answer));
    return registryFinding(name, `could not read ${name} from the registry: ${cause}`);
  }
  const document = answer.value;
  if (isRecord(document)) {
    const { versions, time } = document;
    if (isRecord(versions) && isRecord(time)) return { versions, time };
  }
  return registryFinding(name, `the registry answer for ${name} has no versions or no time map`);
}

function releaseCore(version: string): string {
  return version.replace(/\+.*$/, '');
}

function resolveVersion(versions: readonly string[], spec: string): string | undefined {
  return versions
    .filter((version) => STABLE_VERSION.test(version) && satisfiesRange(version, spec))
    .toSorted((left, right) =>
      releaseCore(left).localeCompare(releaseCore(right), 'en', { numeric: true }),
    )
    .at(-1);
}

function licenceFinding(resolved: Resolved): readonly RegistryFinding[] {
  const { license } = resolved.facts;
  const allowed = `allowed: ${PERMISSIVE_LICENCES.join(', ')}`;
  if (typeof license !== 'string') {
    return [resolvedFinding(resolved, 'licence', `declares no licence; ${allowed}`)];
  }
  const permissive = license
    .split(/ (?:AND|OR|WITH) /)
    .every((part) => PERMISSIVE_LICENCES.includes(part.replaceAll(/[()]/g, '').trim()));
  return permissive
    ? []
    : [resolvedFinding(resolved, 'licence', `declares the licence ${license}; ${allowed}`)];
}

function deprecatedFinding(resolved: Resolved): readonly RegistryFinding[] {
  const { deprecated } = resolved.facts;
  return typeof deprecated === 'string'
    ? [resolvedFinding(resolved, 'deprecated', `is deprecated: ${deprecated}`)]
    : [];
}

function effectFindings(resolved: Resolved): readonly RegistryFinding[] {
  return CHECKED_DEPENDENCY_FIELDS.flatMap((field) => {
    const listed = resolved.facts[field];
    if (!isRecord(listed)) return [];
    return Object.keys(listed)
      .filter((dependency) => isEffectPackage(dependency))
      .map((dependency) =>
        resolvedFinding(resolved, 'effect-dependency', `lists ${dependency} in ${field}`),
      );
  });
}

function maintainedFinding(addition: Addition, packument: Packument): readonly RegistryFinding[] {
  const { name, now, maintainedWithin } = addition;
  let newest = Number.NEGATIVE_INFINITY;
  for (const version of Object.keys(packument.versions)) {
    const released = packument.time[version];
    const releasedAt = typeof released === 'string' ? Date.parse(released) : Number.NaN;
    if (Number.isNaN(releasedAt)) {
      const message = `the registry answer for ${name} has no readable release date for ${version}`;
      return [registryFinding(name, message)];
    }
    newest = Math.max(newest, releasedAt);
  }
  if (now - newest <= maintainedWithin) return [];
  const date = new Date(newest).toISOString().slice(0, 10);
  const days = Math.floor(maintainedWithin / MILLISECONDS_PER_DAY);
  const message = `${name} was last released on ${date}, more than ${String(days)} days before the check`;
  return [{ name, version: undefined, rule: 'maintained', message }];
}

function judgeAnswer(
  addition: Addition,
  answer: Result<unknown, unknown>,
): readonly RegistryFinding[] {
  const { name, spec } = addition;
  const packument = readPackument(name, answer);
  if ('rule' in packument) return [packument];
  const version = resolveVersion(Object.keys(packument.versions), spec);
  if (version === undefined) {
    return [registryFinding(name, `no published version of ${name} satisfies ${spec}`)];
  }
  const facts = packument.versions[version];
  const resolved: Resolved = { name, version, facts: isRecord(facts) ? facts : {} };
  return [
    ...licenceFinding(resolved),
    ...deprecatedFinding(resolved),
    ...effectFindings(resolved),
    ...maintainedFinding(addition, packument),
  ];
}

export const checkAddList = (
  client: RegistryClient,
  options: RegistryCheckOptions,
): Op<readonly RegistryFinding[]> =>
  op('checkAddList')(async (ctx): Promise<readonly RegistryFinding[]> => {
    const {
      now,
      additions = THIRD_PARTY_ADDITIONS,
      maintainedWithin = REGISTRY_CHECK_DEFAULTS.maintainedWithin,
    } = options;
    const ordered = Object.entries(additions).toSorted(([left], [right]) =>
      left.localeCompare(right),
    );
    const findings: RegistryFinding[] = [];
    for (const [name, spec] of ordered) {
      const answer = await ctx.use(settle(op('askRegistry')(async () => client.packument(name))));
      if (answer.kind === 'aborted') return panic(answer.reason);
      findings.push(...judgeAnswer({ name, spec, now, maintainedWithin }, answer));
    }
    return findings;
  });
