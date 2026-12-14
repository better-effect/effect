import type { CatalogueRow } from '../../catalogue/row-types.ts';
import { defineRow } from '../../internal/define-row.ts';

export const row: CatalogueRow = Object.freeze(
  defineRow({
    id: 'no-conflicting-dep-names',
    kind: 'enforce',
    goal: 'One dep name has one type in every op of a package (DL-47, whole-program)',
    severity: 'error',
    needs: 'types',
    fix: 'none',
    engine: 'L3',
    presets: [],
    host: [],
    internal: [],
    messages: {
      conflictingDepName: {
        what: 'The dep `{{name}}` is declared with different types in one package: {{places}}, so one `wire` map cannot serve all of them and a reader cannot trust the name',
        fix: 'rename one of the deps in its `deps` object so each name has one type',
      },
    },
    status: 'built',
    renamedFrom: 'consistent-dep-names',
    docRow: 'lint-and-tooling-plan §3.2c #56',
  }),
);
