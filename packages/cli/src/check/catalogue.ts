import type { CheckFinding, CheckResult } from '../types.ts';

export interface CatalogueFacts {
  readonly fix: string;
}

export type CatalogueLookup = (id: string) => CatalogueFacts | undefined;

export const catalogueMissingFindings: (
  findings: readonly CheckFinding[],
  lookup: CatalogueLookup,
) => readonly CheckFinding[] = () => {
  throw new Error('not implemented');
};

export const autofixableCount: (
  findings: readonly CheckFinding[],
  lookup: CatalogueLookup,
) => number = () => {
  throw new Error('not implemented');
};

export const withCatalogueCheck: (
  result: CheckResult,
  source: {
    readonly findings: readonly CheckFinding[];
    readonly warnings: readonly CheckFinding[];
  },
  lookup: CatalogueLookup,
) => CheckResult = () => {
  throw new Error('not implemented');
};
