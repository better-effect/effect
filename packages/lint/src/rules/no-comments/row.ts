import type { CatalogueRow } from '../../catalogue/row-types.ts';
import { defineRow } from '../../internal/define-row.ts';

export const row: CatalogueRow = Object.freeze(
  defineRow({
    id: 'no-comments',
    kind: 'enforce',
    goal: 'Our own code carries no comments except workaround links, tool directives with a reason and DL-217 doc blocks on public exports (DL-216, DL-217)',
    severity: 'error',
    needs: 'syntax',
    fix: 'fix',
    engine: 'L1',
    presets: [],
    host: ['oxlint'],
    messages: {
      comment: {
        what: 'This comment is not a workaround link or a tool directive, and our code carries no other comments',
        fix: 'Delete the comment and put what it says into a name, as in `const retryDelay = 100`',
      },
      workaroundTarget: {
        what: 'This workaround comment is not exactly "workaround: <https URL or #issue>"',
        fix: 'Write `// workaround: #<issue>` and nothing else on the line',
      },
      directiveReason: {
        what: 'This tool directive gives no reason',
        fix: 'Add `-- <why the directive applies here>` after it',
      },
      docNotPublic: {
        what: 'This doc comment is not on an exported declaration of the public entry',
        fix: 'Delete the `/** */` block; internal code, members and bodies carry no doc comments (DL-217)',
      },
      docShape: {
        what: 'This doc comment of a public export is not one summary sentence, optional @deprecated or @internal, and one @see link: {{problem}}',
        fix: 'Write one summary sentence and `@see <https link to the doc page>`; move examples and other prose to the doc page',
      },
    },
    status: 'built',
    docRow: 'D1 DL-216 and DL-217',
  }),
);
