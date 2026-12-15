import type { CatalogueRow } from '../../catalogue.ts';
import { PUBLISHED_SRC } from '../../catalogue/scopes.ts';
import { defineRow } from '../../internal/define-row.ts';

const OPTIONS = Object.freeze([
  Object.freeze({
    folders: Object.freeze({ '@better-effect/scope': 'top-level-folders' } as const),
  }),
]);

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
    internal: [
      { gate: 'root', level: 'error', files: PUBLISHED_SRC, options: OPTIONS },
      { gate: 'changed', level: 'error', files: PUBLISHED_SRC, options: OPTIONS },
    ],
    status: 'built',
    goal: 'A published package holds no path of the repository that builds it',
    messages: {
      repoPath: {
        what: '`{{path}}` starts with `{{folder}}`, a top-level folder of the repository, so the published package depends on the layout of the repository',
        fix: 'move `{{path}}` to the repository config and pass it in as an option',
      },
    },
    docRow: 'owner request of 15 Dec 2026 (path-free published packages)',
  }),
);
