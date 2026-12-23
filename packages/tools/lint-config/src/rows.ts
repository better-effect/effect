import type { InternalSetting, LintHost, Scope } from '@better-effect/lint/internal';
import { on } from './settings.ts';

export type PresetSource =
  | 'typescript-eslint/strict-type-checked'
  | 'typescript-eslint/eslint-recommended';

export interface BorrowedRow {
  readonly id: string;
  readonly host: readonly LintHost[];
  readonly internal: readonly InternalSetting[];
  readonly ids?: Readonly<Partial<Record<LintHost, string>>>;
  readonly enabledBy?: PresetSource;
}

const ESLINT: readonly LintHost[] = Object.freeze<LintHost[]>(['eslint']);

export function presetRow(
  id: string,
  enabledBy: PresetSource,
  host: readonly LintHost[],
): BorrowedRow {
  return { id, host, internal: [], enabledBy };
}

export interface RowScopes {
  readonly ts: Scope;
  readonly code: Scope;
  readonly lib: Scope;
  readonly specFiles: Scope;
}

export interface RowBuilders {
  readonly plain: (id: string, host: readonly LintHost[]) => BorrowedRow;
  readonly specRule: (id: string, options?: readonly unknown[]) => BorrowedRow;
  readonly limit: (id: string, everywhere: number, library?: number) => BorrowedRow;
}

export function rowBuilders({ ts, code, lib, specFiles }: RowScopes): RowBuilders {
  return Object.freeze({
    plain: (id: string, host: readonly LintHost[]): BorrowedRow => ({
      id,
      host,
      internal: [on(ts)],
    }),
    specRule: (id: string, options?: readonly unknown[]): BorrowedRow => ({
      id,
      host: ESLINT,
      internal: [on(specFiles, options)],
    }),
    limit: (id: string, everywhere: number, library?: number): BorrowedRow => {
      const narrower = library === undefined ? [] : [on(lib, [library])];
      return { id, host: ESLINT, internal: [on(code, [everywhere]), ...narrower] };
    },
  });
}
