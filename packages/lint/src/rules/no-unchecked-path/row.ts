import type { CatalogueRow } from '../../catalogue/row-types.ts';
import { defineRow } from '../../internal/define-row.ts';

export const row: CatalogueRow = Object.freeze(
  defineRow({
    id: 'no-unchecked-path',
    kind: 'enforce',
    severity: 'error',
    needs: 'syntax',
    goal: 'A path that a user supplies goes through `resolveWithin` before it reaches `fs` (DL-247)',
    fix: 'none',
    engine: 'l1',
    presets: [],
    host: ['oxlint'],
    status: 'built',
    messages: {
      uncheckedPath: {
        what: '`{{call}}` gets its path from `{{source}}`, which a user supplies, so `..` and a link can reach a file outside the intended folder',
        // oxlint-disable-next-line @better-effect/no-repo-paths -- the docs site does not publish this page yet, so the public link points at the file on GitHub
        fix: 'Call `resolveWithin(root, input)` from `airlocks/fs.ts` on the value and pass the path it returns to `{{call}}`. Guide: https://github.com/better-effect/effect/blob/main/docs/migration/file-system-airlocks.md#resolvewithin',
      },
    },
    docRow: 'D1 DL-247 and #1402',
  }),
);
