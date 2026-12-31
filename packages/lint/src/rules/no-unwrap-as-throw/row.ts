import type { CatalogueRow } from '../../catalogue/row-types.ts';
import { defineRow } from '../../internal/define-row.ts';

export const row: CatalogueRow = Object.freeze(
  defineRow({
    id: 'no-unwrap-as-throw',
    kind: 'enforce',
    severity: 'error',
    needs: 'syntax',
    fix: 'fix',
    engine: 'l1',
    presets: [],
    host: ['oxlint'],
    status: 'built',
    goal: 'A throw is written as `panic`, never as `unwrap` of a failed `Result` built in place (#2593)',
    messages: {
      unwrapAsThrow: {
        what: '`unwrap` is called on a failed `Result` built in place, which is a throw that `no-raw-throw` cannot see',
        fix: 'call `panic(<error>)` with the value itself',
      },
      callPanic: {
        what: '`unwrap` wraps a failure that is not an `Error` in `UnwrapError`, and `panic` throws it as it is',
        fix: 'replace the call with `panic(<value>)`',
      },
    },
    docRow: '#2701',
  }),
);
