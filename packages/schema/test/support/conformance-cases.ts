import { ok } from 'node:assert/strict';
import type { StandardSchema } from '../../src/index.ts';

export type Family = 'zod' | 'zod-mini' | 'valibot';
export type ChildFamily = Family | 'codegen-fixture';

export interface CaseSummary {
  readonly id: string;
  readonly kind: 'ok' | 'failure' | 'defect' | 'aborted';
  readonly value?: unknown;
  readonly errorName?: string;
  readonly issuePaths?: readonly (readonly (string | number)[])[];
  readonly checks?: Readonly<Record<string, boolean>>;
}

export interface ChildReport {
  readonly codegen: 'allowed' | 'blocked';
  readonly jitless: boolean;
  readonly summaries: readonly CaseSummary[];
}

export interface Manifest {
  readonly devDependencies: { readonly zod: string };
}

export const VALIBOT_VERSION = '1.5.0';

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function readSection(text: string, name: string): Readonly<Record<string, unknown>> {
  const parsed: unknown = JSON.parse(text);
  if (!isRecord(parsed)) return {};
  const section = parsed[name];
  return isRecord(section) ? section : {};
}

const KINDS: readonly unknown[] = ['ok', 'failure', 'defect', 'aborted'];

function isSummary(value: unknown): value is CaseSummary {
  return (
    typeof value === 'object' &&
    value !== null &&
    'id' in value &&
    typeof value.id === 'string' &&
    'kind' in value &&
    KINDS.includes(value.kind)
  );
}

export function isChildReport(value: unknown): value is ChildReport {
  return (
    typeof value === 'object' &&
    value !== null &&
    'codegen' in value &&
    (value.codegen === 'allowed' || value.codegen === 'blocked') &&
    'jitless' in value &&
    typeof value.jitless === 'boolean' &&
    'summaries' in value &&
    Array.isArray(value.summaries) &&
    value.summaries.every(isSummary)
  );
}

export function readReport(text: string): ChildReport {
  const report: unknown = JSON.parse(text);
  ok(isChildReport(report), `not a child report: ${text}`);
  return report;
}

function isManifest(value: unknown): value is Manifest {
  return (
    typeof value === 'object' &&
    value !== null &&
    'devDependencies' in value &&
    typeof value.devDependencies === 'object' &&
    value.devDependencies !== null &&
    'zod' in value.devDependencies &&
    typeof value.devDependencies.zod === 'string'
  );
}

export function readManifest(text: string): Manifest {
  const manifest: unknown = JSON.parse(text);
  ok(isManifest(manifest), 'package.json lists no zod devDependency');
  return manifest;
}

export const PASSWORD_MIN_LENGTH = 8;

export type Refinement = () => boolean | Promise<boolean>;

export interface FamilySchemas {
  readonly jitless: () => boolean;
  readonly user: () => StandardSchema;
  readonly refinedUser: (check: Refinement) => StandardSchema;
  readonly numberFromString: () => StandardSchema;
  readonly password: () => StandardSchema;
  readonly refinedString: (check: Refinement) => StandardSchema;
  readonly anything: () => StandardSchema;
  readonly objectSet: () => StandardSchema;
  readonly optionalValue: () => StandardSchema;
  readonly isoDate: () => StandardSchema;
  readonly datedObject: () => StandardSchema;
  readonly throwingCodec: (error: Error) => StandardSchema;
}

export const SUITE_FAMILIES: readonly Family[] = ['zod', 'zod-mini'];

const USER_PATHS = [['name'], ['age']] as const;

export const EXPECTED: readonly CaseSummary[] = [
  { id: 'K01', kind: 'ok', value: { name: 'Ada', age: 36 }, checks: { namedDecode: true } },
  { id: 'K02', kind: 'ok', value: 42 },
  { id: 'K03', kind: 'failure', errorName: 'ParseError', issuePaths: USER_PATHS },
  {
    id: 'K04',
    kind: 'failure',
    errorName: 'ParseError',
    issuePaths: [['password']],
    checks: { inputAbsent: true },
  },
  { id: 'K05', kind: 'defect', checks: { sameThrown: true } },
  { id: 'K06', kind: 'ok', value: 'a' },
  {
    id: 'K07',
    kind: 'ok',
    checks: { coldBeforeRun: true, validatedTwice: true, distinctResults: true },
  },
  {
    id: 'K08',
    kind: 'ok',
    checks: {
      sameReferences: true,
      settledReferences: true,
      functionNotCalled: true,
      nestedThenNotCalled: true,
      primitivesKept: true,
    },
  },
  {
    id: 'K09',
    kind: 'failure',
    errorName: 'ParseError',
    issuePaths: USER_PATHS,
    checks: { settleAgrees: true },
  },
  { id: 'K10', kind: 'ok', value: [{ value: 'a' }], checks: { newSet: true } },
  { id: 'K11', kind: 'failure', errorName: 'ParseError' },
  { id: 'K12', kind: 'ok', value: {}, checks: { keyAbsent: true, keyKept: true } },
  { id: 'K13', kind: 'aborted', checks: { validateNotCalled: true } },
  { id: 'K14', kind: 'ok', value: '1970-01-01T00:00:00.000Z', checks: { roundTrip: true } },
  { id: 'K15', kind: 'failure', errorName: 'ParseError' },
  { id: 'K16', kind: 'defect', checks: { sameThrown: true } },
  { id: 'K17', kind: 'aborted', checks: { exitBeforeRelease: true, reasonKept: true } },
  {
    id: 'K18',
    kind: 'ok',
    checks: { runKeepsThenable: true, settledKeepsThenable: true, thenNotCalled: true },
  },
];

export const VALIBOT_OVERRIDES: readonly CaseSummary[] = [
  { id: 'K15', kind: 'defect', errorName: 'TypeError' },
];

export const VALIBOT_V01: CaseSummary = {
  id: 'V01',
  kind: 'failure',
  errorName: 'ParseError',
  issuePaths: [['value']],
};

export const VALIBOT_EXPECTED: readonly CaseSummary[] = [
  ...EXPECTED.map((entry) => VALIBOT_OVERRIDES.find((over) => over.id === entry.id) ?? entry),
  VALIBOT_V01,
];
