import type { CatalogueRow } from '../../catalogue/row-types.ts';
import { defineRow } from '../../internal/define-row.ts';

export const row: CatalogueRow = Object.freeze(
  defineRow({
    id: 'core-mcwa-only',
    kind: 'enforce',
    goal: 'Core uses only the WinterTC Minimum Common Web API (C-03, DL-36)',
    severity: 'error',
    needs: 'syntax',
    fix: 'none',
    engine: 'L1',
    presets: [],
    host: ['oxlint'],
    messages: {
      nonMcwaGlobal: {
        what: '`{{name}}` is a global that is not in the WinterTC Minimum Common Web API, so core would fail on runtimes that lack it',
        fix: 'replace `{{name}}` with the listed web API',
      },
      nonMcwaImport: {
        what: '`{{source}}` is a Node module, which core must not import',
        fix: 'replace `{{source}}` with a web API',
      },
    },
    status: 'built',
    docRow: 'lint-and-tooling-plan §3.2a #54',
  }),
);
