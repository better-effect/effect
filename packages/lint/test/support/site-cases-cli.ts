import type { SiteCase } from './site-case.ts';

export const CLI_CASES: readonly SiteCase[] = [
  {
    rule: 'migrate-cli',
    messageId: 'autoCliTree',
    code: "import { Command, Flag } from 'effect/cli';\nconst app = Command.make('app', { verbose: Flag.Boolean('verbose') }, ({ verbose }) => { start(verbose); });",
  },
];
