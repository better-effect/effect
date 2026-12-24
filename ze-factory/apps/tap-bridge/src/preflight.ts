import { allOk, FIXES, reportOf } from './model/guide.ts';
import type { Check } from './model/guide.ts';
import { done, failed } from './model/types.ts';
import type { Outcome } from './model/types.ts';

export interface PreflightInput {
  readonly print: (line: string) => void;
  readonly works: (command: string, args: readonly string[]) => Promise<boolean>;
  readonly hostWorks: () => Promise<boolean>;
  readonly hostFix: readonly string[];
}

export async function checksOf(input: PreflightInput): Promise<readonly Check[]> {
  const hasTracker = await input.works('gh', ['--version']);
  const signed = hasTracker && (await input.works('gh', ['api', 'user', '--jq', '.login']));
  const hasClaude = await input.works('claude', ['--version']);
  const hasHost = await input.hostWorks();
  return [
    { name: 'the GitHub command (gh) is installed', ok: hasTracker, fix: FIXES['gh'] ?? [] },
    {
      name: 'gh is signed in to GitHub',
      ok: signed,
      fix: hasTracker ? (FIXES['login'] ?? []) : ['Do the steps of CHECK 1 first.'],
    },
    { name: 'Claude Code (claude) is installed', ok: hasClaude, fix: FIXES['claude'] ?? [] },
    { name: 'herdr-core (hc) is running', ok: hasHost, fix: input.hostFix },
  ];
}

export async function preflight(input: PreflightInput): Promise<Outcome<void>> {
  const checks = await checksOf(input);
  for (const line of reportOf(checks)) input.print(line);
  return allOk(checks) ? done(undefined) : failed('the machine is not ready: do the steps above');
}
