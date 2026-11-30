import { join } from 'node:path';
import { parseTscOutput, tscCommand } from '../repair.ts';
import type { Ports } from '../ports.ts';
import type { CheckFinding, ProjectInfo } from '../types.ts';

/** Suffix of the temporary probe file written beside an airlock for CK-06 (`airlocks/x.ts` gives `airlocks/x.be-probe.ts`). */
export const PROBE_SUFFIX = '.be-probe.ts';

/** Folder of generated airlocks, relative to the project root. */
export const AIRLOCK_DIR = 'airlocks';

const EXPORTED_TYPE = /^export\s+(?:type|interface)\s+(\w+)/gm;
const EXPORTS_CLASSIFY = /^export\s+(?:const|function|async\s+function)\s+classify\b/m;

/** Exported type that is the error union by convention: its name ends in `Error` or `Errors`. */
function unionName(source: string): string | undefined {
  for (const match of source.matchAll(EXPORTED_TYPE)) {
    const name = match[1] ?? '';
    if (/Errors?$/.test(name)) return name;
  }
  return undefined;
}

/** Probe source: fails to type-check unless `classify` returns exactly the exported union. */
function probeSource(base: string, union: string, extension: string): string {
  return [
    `import { classify } from './${base}${extension}';`,
    `import type { ${union} } from './${base}${extension}';`,
    'type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;',
    `export const sameUnion: Same<ReturnType<typeof classify>, ${union}> = true;`,
    '',
  ].join('\n');
}

interface Probe {
  readonly airlock: string;
  readonly probe: string;
}

/** CK-06: every airlock that exports `classify` also exports an explicit error union equal to its return type. */
export async function checkAirlocks(
  project: ProjectInfo,
  ports: Ports,
): Promise<readonly CheckFinding[]> {
  const dir = join(project.cwd, AIRLOCK_DIR);
  if (!(await ports.fs.exists(dir))) return [];
  const names = [...(await ports.fs.list(dir))]
    .filter(
      (name) => name.endsWith('.ts') && !name.endsWith('.d.ts') && !name.endsWith(PROBE_SUFFIX),
    )
    .sort();
  const findings: CheckFinding[] = [];
  const probes: Probe[] = [];
  try {
    for (const name of names) {
      const airlock = `${AIRLOCK_DIR}/${name}`;
      const source = await ports.fs.readText(join(project.cwd, airlock));
      if (!EXPORTS_CLASSIFY.test(source)) continue;
      const union = unionName(source);
      if (union === undefined) {
        findings.push({
          rule: 'CK-06',
          file: airlock,
          message:
            'Exports `classify` but no explicit error union; export a type whose name ends in `Error` that lists every failure `classify` returns.',
        });
        continue;
      }
      const base = name.slice(0, -'.ts'.length);
      const probe = `${AIRLOCK_DIR}/${base}${PROBE_SUFFIX}`;
      await ports.fs.writeText(
        join(project.cwd, probe),
        probeSource(base, union, project.extension),
      );
      probes.push({ airlock, probe });
    }
    if (probes.length === 0) return findings;
    const { command, args } = tscCommand(project.cwd);
    const result = await ports.exec.run(
      command,
      [...args, '--noEmit', '--pretty', 'false', '-p', project.tsconfig],
      project.cwd,
    );
    const diagnostics = parseTscOutput(`${result.stdout}\n${result.stderr}`);
    for (const { airlock, probe } of probes) {
      const failing = diagnostics.find((diagnostic) => diagnostic.file === probe);
      if (failing === undefined) continue;
      findings.push({
        rule: 'CK-06',
        file: airlock,
        message: `The exported error union does not match what \`classify\` returns (${failing.message}); make the union list exactly the failures \`classify\` can return.`,
      });
    }
  } finally {
    for (const { probe } of probes) {
      await ports.fs.remove(join(project.cwd, probe)).catch(() => undefined);
    }
  }
  return findings;
}
