import type { CatalogueRow } from '../../catalogue/row-types.ts';
import { defineRow } from '../../internal/define-row.ts';

export const row: CatalogueRow = Object.freeze(
  defineRow({
    id: 'no-repo-paths',
    kind: 'enforce',
    severity: 'error',
    needs: 'syntax',
    fix: 'none',
    engine: 'l1',
    presets: [],
    host: ['oxlint'],
    status: 'built',
    goal: 'A package holds no path of the repository that builds it',
    messages: {
      repoPath: {
        what: '`{{path}}` names `{{folder}}`, a top-level folder of the repository, as a path segment, so the package depends on the layout of the repository',
        fix: 'move `{{path}}` to the repository config and pass it in as an option',
      },
      repoFile: {
        what: '`{{path}}` names `{{file}}`, a file at the root of the repository, so the package depends on the layout of the repository',
        fix: 'pass the location of `{{file}}` in as an argument from the repository config',
      },
    },
    docRow: 'owner request of 15 Dec 2026 (path-free packages, published or private)',
  }),
);
