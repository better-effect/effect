// The shared base of the CI API check (G8 §1, `lint:api/<rule>`): a reader of the public call signatures of
// every published package, and a runner that hands them to the registered rules.
import type ts from 'typescript';

/** One shipped code export of a published package. */
export interface ApiEntry {
  readonly packageName: string;
  readonly subpath: string;
  /** Absolute path of the source file behind the export. */
  readonly file: string;
}

/** One parameter, as the emitted declaration shows it. */
export interface PublicParameter {
  readonly name: string;
  readonly typeText: string;
  readonly optional: boolean;
  readonly rest: boolean;
}

export type SignatureKind = 'function' | 'method' | 'constructor';

/** One public call signature. */
export interface PublicSignature {
  readonly packageName: string;
  /** Export name, or `<Type>.<member>`. */
  readonly name: string;
  readonly kind: SignatureKind;
  /** Path of the declaring file, relative to the root, with `/` separators. */
  readonly file: string;
  /** 1-based line of the declaration. */
  readonly line: number;
  readonly parameters: readonly PublicParameter[];
}

/** What every rule reads. */
export interface PublicApi {
  readonly root: string;
  readonly program: ts.Program;
  readonly entries: readonly ApiEntry[];
  readonly signatures: readonly PublicSignature[];
}

/** One broken rule at one declaration. */
export interface ApiFinding {
  readonly rule: string;
  readonly file: string;
  readonly line: number;
  readonly name: string;
  /** What is wrong and how to fix it. */
  readonly message: string;
}

/** One `lint:api` rule. */
export interface ApiRule {
  readonly id: string;
  readonly check: (api: PublicApi) => readonly ApiFinding[];
}

/** The result of one run of the check. */
export interface ApiCheckReport {
  readonly entries: readonly ApiEntry[];
  readonly signatures: readonly PublicSignature[];
  readonly findings: readonly ApiFinding[];
}

/** The shipped code entries of every published package under `<root>/packages`. */
export const publicEntries: (root: string) => readonly ApiEntry[] = () => {
  throw new Error('not implemented');
};

/** One program over the entries and the public signatures they export. */
export const readPublicApi: (root: string, entries: readonly ApiEntry[]) => PublicApi = () => {
  throw new Error('not implemented');
};

/** Reads the public API of the repository and runs the rules over it. */
export const checkRepository: (root: string, rules?: readonly ApiRule[]) => ApiCheckReport = () => {
  throw new Error('not implemented');
};

/** One finding as a line of output. */
export const formatFinding: (finding: ApiFinding) => string = () => {
  throw new Error('not implemented');
};
