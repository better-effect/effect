import { check } from './check.ts';
import { KNOWN_LISTS } from './known-lists.ts';

const USAGE = 'usage: node packages/tools/exception-lists/src/main.ts (no arguments)';
const EXIT_FINDINGS = 1;
const EXIT_USAGE = 2;

export function run(args: readonly string[], cwd: string): number {
  if (args.length > 0) {
    console.error(USAGE);
    return EXIT_USAGE;
  }
  const findings = check(cwd);
  if (findings.length === 0) {
    console.log(
      `exception-lists: ${String(KNOWN_LISTS.length)} known lists, no new list, no new script in tools/scripts`,
    );
    return 0;
  }
  for (const finding of findings) console.error(finding);
  console.error(`exception-lists: ${String(findings.length)} findings`);
  return EXIT_FINDINGS;
}
