// The shared shapes and the one table of expected results of the schema conformance suite.
// Test code only; frozen once committed.
import type { StandardSchema } from '../../src/index.ts';

export type Family = 'zod' | 'zod-mini';
export type ChildFamily = Family | 'codegen-fixture';

/** What the child reports for one case. Plain JSON data. */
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

/** The shortest password the K04 schema accepts. */
export const PASSWORD_MIN_LENGTH = 8;

export type Refinement = () => boolean | Promise<boolean>;

/** The schemas the table needs, written once per family in that family's own API. */
export interface FamilySchemas {
  /** Whether zod's non-generating mode is on. */
  readonly jitless: () => boolean;
  /** `{ name: string, age: number }` (K01, K03, K09). */
  readonly user: () => StandardSchema;
  /** `user` with a refinement (K07, K13). */
  readonly refinedUser: (check: Refinement) => StandardSchema;
  /** A string piped into `Number` (K02). */
  readonly numberFromString: () => StandardSchema;
  /** `{ password: string of PASSWORD_MIN_LENGTH or more }` (K04). */
  readonly password: () => StandardSchema;
  /** A string with a refinement (K05, K06, K17). */
  readonly refinedString: (check: Refinement) => StandardSchema;
  /** Accepts anything (K08, K18). */
  readonly anything: () => StandardSchema;
  /** A set of `{ value: string }` (K10, K11). */
  readonly objectSet: () => StandardSchema;
  /** `{ value: optional string }` (K12). */
  readonly optionalValue: () => StandardSchema;
  /** A codec between an ISO date-time string and a `Date` (K14). */
  readonly isoDate: () => StandardSchema;
  /** `{ at: isoDate }` (K15). */
  readonly datedObject: () => StandardSchema;
  /** A codec whose encode function throws `error` (K16). */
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
