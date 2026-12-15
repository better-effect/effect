import type { CatalogueRow } from '../../catalogue.ts';
import { defineRow } from '../../internal/define-row.ts';

export const row: CatalogueRow = Object.freeze(
  defineRow({
    id: 'no-repo-paths',
    kind: 'enforce',
    severity: 'error',
    needs: 'syntax',
    fix: 'none',
    engine: 'L1',
    presets: [],
    host: ['oxlint'],
    status: 'built',
    goal: 'A published package holds no path of the repository that builds it',
    messages: {
      repoPath: {
        what: '`{{path}}` names `{{folder}}`, a top-level folder of the repository, as a path segment, so the published package depends on the layout of the repository',
        fix: 'move `{{path}}` to the repository config and pass it in as an option',
      },
    },
    docRow: 'owner request of 15 Dec 2026 (path-free published packages)',
  }),
);
