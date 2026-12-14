import type { CatalogueRow } from '../../../catalogue.ts';
import { migrate } from '../factory.ts';

const SEE_RULE = 'see `#rule-migrate-cli`';

export const CLI_ROWS: readonly CatalogueRow[] = Object.freeze([
  Object.freeze(
    migrate('migrate-cli', 'Effect command trees become citty commands', 'fix', {
      autoCliTree: [
        'This command tree has a citty form',
        `Write each command as a function of its deps that returns \`defineCommand({ … })\`, and call \`await runCli(app(deps))\` at the entry; ${SEE_RULE}`,
      ],
      fallbackCliTree: [
        '`{{use}}` has no automatic citty rewrite yet, so this file keeps its command tree',
        `Rewrite each command by hand as \`defineCommand({ … })\` from citty; ${SEE_RULE}`,
      ],
    }),
  ),
]);
