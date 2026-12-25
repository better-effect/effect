import { join } from 'node:path';
import { all, op } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import type { Ports } from '../ports.ts';
import { readManifest } from '../project.ts';
import { attempt } from '../airlocks/attempt.ts';
import { ROOT_AIRLOCKS, airlocksLine, readAirlockPlacement } from './placement.ts';
import { KIT_PACKAGE } from '../templates/imports.ts';
import {
  AKAMAI_FILE,
  FASTLY_FILE,
  MONOREPO_FILES,
  NOT_DETECTED,
  dependencyNames,
  detectLayout,
  detectPlatform,
  detectReact,
} from './detect.ts';
import type { Detection, ProjectSnapshot } from './detect.ts';
import { overridePath, readInitOverrides } from './overrides.ts';

export const SNAPSHOT_FILES: readonly string[] = Object.freeze([
  ...MONOREPO_FILES,
  FASTLY_FILE,
  AKAMAI_FILE,
  'package.json',
]);

export interface InitResult {
  readonly detections: readonly Detection[];
  readonly lines: readonly string[];
}

const fileExists = (path: string, ports: Ports): Op<boolean> =>
  op('fileExists')(async (): Promise<boolean> => ports.fs.exists(path));

const snapshotOf = (cwd: string, ports: Ports): Op<ProjectSnapshot> =>
  op('snapshotOf')(async (ctx): Promise<ProjectSnapshot> => {
    const present = await ctx.use(
      all(SNAPSHOT_FILES.map((name) => fileExists(join(cwd, name), ports))),
    );
    return {
      files: SNAPSHOT_FILES.filter((_, index) => present[index] === true),
      manifest: await ctx.use(readManifest(cwd, ports)),
    };
  });

function applied(found: Detection, override: string | undefined): Detection {
  if (override === undefined) return found;
  const value = override === 'none' ? NOT_DETECTED : override;
  return { ...found, value, source: 'override' };
}

function overrideLine(found: Detection, used: Detection): string {
  const detected =
    found.value === NOT_DETECTED
      ? 'nothing detected'
      : `detected ${found.value} from ${found.evidence}`;
  return `init: ${used.id} = ${used.value} (override from package.json ${overridePath(used.id)}; ${detected})`;
}

function detectedLine(found: Detection): string {
  const hint =
    found.value === NOT_DETECTED
      ? `to set it use ${overridePath(found.id)}`
      : `to change it set ${overridePath(found.id)} in package.json`;
  return `init: ${found.id} = ${found.value} (evidence: ${found.evidence}; ${hint})`;
}

function kitLine(manifest: ProjectSnapshot['manifest']): string {
  return dependencyNames(manifest).includes(KIT_PACKAGE)
    ? 'init: kit = in package.json'
    : `init: kit = ${KIT_PACKAGE} not in package.json (the dependency stage adds it)`;
}

export const runInit = (cwd: string, ports: Ports): Op<InitResult> =>
  op('runInit')(async (ctx): Promise<InitResult> => {
    const snapshot = await ctx.use(snapshotOf(cwd, ports));
    const placementResult = await attempt(async () =>
      ctx.use(readAirlockPlacement(cwd, snapshot.manifest, ports)),
    );
    const placement = placementResult.kind === 'ok' ? placementResult.value : ROOT_AIRLOCKS;
    const { overrides, problems } = readInitOverrides(snapshot.manifest);
    const results = [detectLayout, detectPlatform, detectReact].map((detect) => {
      const found = detect(snapshot);
      const used = applied(found, overrides[found.id]);
      const line = used.source === 'override' ? overrideLine(found, used) : detectedLine(found);
      return { used, line };
    });
    return {
      detections: results.map((result) => result.used),
      lines: [
        ...results.map((result) => result.line),
        airlocksLine(placement),
        kitLine(snapshot.manifest),
        ...problems.map((problem) => `init: ${problem}`),
      ],
    };
  });
