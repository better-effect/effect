// The `dist-scan` target: scans the built files of one package, named by its folder below `packages/`.
import { existsSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { scanDist } from '../src/dist-scan.ts';
import type { DistFinding } from '../src/dist-scan.ts';
import { nodeDistFs } from '../src/node-ports.ts';

const PACKAGES_DIR = 'packages';
const MANIFEST_FILE = 'package.json';
const USAGE = 'usage: dist-scan-gate.ts <project>';
const EXIT_CLEAN = 0;
const EXIT_FINDINGS = 1;
const EXIT_NOT_SCANNED = 2;

/** The message of a failure and of each of its causes, outermost first. */
function messagesOf(failure: unknown): readonly string[] {
  if (!(failure instanceof Error)) return [String(failure)];
  const causes = failure.cause === undefined ? [] : messagesOf(failure.cause);
  return [failure.message, ...causes];
}

function lineOf(project: string, finding: DistFinding): string {
  const place = `${PACKAGES_DIR}/${project}/${finding.file}:${String(finding.line)}`;
  return `${place}: ${finding.id}: ${finding.message}`;
}

async function report(project: string, folder: string): Promise<number> {
  const findings = await scanDist(folder, nodeDistFs);
  for (const finding of findings) console.error(lineOf(project, finding));
  console.log(`dist scan ${project}: ${String(findings.length)} findings`);
  return findings.length === 0 ? EXIT_CLEAN : EXIT_FINDINGS;
}

/** Scans `packages/<project>` below `cwd`: 0 without a finding, 1 with findings, 2 when it could not scan. */
export async function main(args: readonly string[], cwd: string): Promise<number> {
  const [project, ...rest] = args;
  if (project === undefined || rest.length > 0) {
    console.error(USAGE);
    return EXIT_NOT_SCANNED;
  }
  const folder = join(cwd, PACKAGES_DIR, project);
  if (!existsSync(join(folder, MANIFEST_FILE))) {
    console.error(`${project}: no ${PACKAGES_DIR}/${project}/${MANIFEST_FILE}`);
    return EXIT_NOT_SCANNED;
  }
  try {
    return await report(project, folder);
  } catch (failure) {
    console.error(messagesOf(failure).join('\n'));
    return EXIT_NOT_SCANNED;
  }
}

/** True when `entry`, the script path Node was started with, leads to this file, through links or not. */
function startedAs(entry: string | undefined): boolean {
  // Node keeps a linked spelling in `argv`, but resolves `import.meta.filename`.
  return entry !== undefined && existsSync(entry) && realpathSync(entry) === import.meta.filename;
}

if (startedAs(process.argv[1])) {
  process.exitCode = await main(process.argv.slice(2), process.cwd());
}
