import { join } from 'node:path';
import { op } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { PROBE_SUFFIX } from './probe-suffix.ts';
import { airlockPlacementOf } from '../init/placement.ts';
import { removePath } from '../path-removal.ts';
import { runTsc } from '../repair.ts';
import { reachableText } from './unreadable-links.ts';
import type { Ports } from '../ports.ts';
import type { CheckFinding, ProjectInfo } from '../types.ts';

export { PROBE_SUFFIX };

export const AIRLOCK_DIR = 'airlocks';

const EXPORTS_CLASSIFY = Object.freeze(
  /^export\s+(?:const|function|async\s+function)\s+classify\b/m,
);

function unionName(source: string): string | undefined {
  for (const match of source.matchAll(/^export\s+(?:type|interface)\s+(\w+)/gm)) {
    const name = match[1] ?? '';
    if (/Errors?$/.test(name)) return name;
  }
  return undefined;
}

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
  readonly path: string;
}

export const checkAirlocks = (
  project: ProjectInfo,
  ports: Ports,
  checking = false,
): Op<readonly CheckFinding[]> =>
  op('checkAirlocks')(async (ctx): Promise<readonly CheckFinding[]> => {
    const placement = await ctx.use(airlockPlacementOf(project, ports));
    const dir = join(project.cwd, placement.moduleFolder);
    if (!(await ports.fs.exists(dir))) return [];
    const names = [...(await ports.fs.list(dir))]
      .filter(
        (name) => name.endsWith('.ts') && !name.endsWith('.d.ts') && !name.endsWith(PROBE_SUFFIX),
      )
      .toSorted();
    const findings: CheckFinding[] = [];
    const probes: Probe[] = [];
    try {
      for (const name of names) {
        const airlock = `${placement.moduleFolder}/${name}`;
        const source = await ctx.use(reachableText(ports, join(project.cwd, airlock)));
        if (source === undefined || !EXPORTS_CLASSIFY.test(source)) continue;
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
        const probe = `${placement.moduleFolder}/${base}${PROBE_SUFFIX}`;
        const path = join(project.cwd, probe);
        await ports.fs.writeText(path, probeSource(base, union, project.extension));
        probes.push({ airlock, probe, path });
      }
      if (probes.length === 0) return findings;
      const { diagnostics } = await runTsc(project, ports, checking);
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
      for (const { path } of probes) {
        await removePath(ports, path);
      }
    }
    return findings;
  });
