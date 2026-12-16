import { check, knownLists } from './check.ts';
import { USAGE, configOf } from './config.ts';

const EXIT_FINDINGS = 1;
const EXIT_USAGE = 2;

export function run(args: readonly string[], cwd: string): number {
  const config = configOf(args);
  if (config === undefined) {
    console.error(USAGE);
    return EXIT_USAGE;
  }
  const findings = check(cwd, config);
  if (findings.length === 0) {
    console.log(
      `exception-lists: ${String(knownLists(cwd, config).length)} known lists, no new list, no new script in ${config.scripts}`,
    );
    return 0;
  }
  for (const finding of findings) console.error(finding);
  console.error(`exception-lists: ${String(findings.length)} findings`);
  return EXIT_FINDINGS;
}
