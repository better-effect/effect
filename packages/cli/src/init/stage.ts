import { op } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import type { Ports } from '../ports.ts';
import type { GeneratedFile, ProjectInfo } from '../types.ts';
import { loadProject } from '../project.ts';
import { KIT_PACKAGE } from '../templates/imports.ts';
import {
  NOT_DETECTED,
  dependencyNames,
  detectLayout,
  detectPlatform,
  detectReact,
} from './detect.ts';
import type { Detection, ProjectSnapshot } from './detect.ts';
import { overridePath, readInitOverrides } from './overrides.ts';
import { snapshotOf } from './snapshot.ts';
import { airlocksLine, readAirlockPlacement } from './placement.ts';
import { writeRecipes } from './recipes.ts';
import { IGNORE_UNCHANGED, ignoreCheckReport } from './git-ignore.ts';
import { installAgentFiles } from './agent-files.ts';
import type { AgentFilesResult } from './agent-files.ts';

export type TemplateStyle = Pick<ProjectInfo, 'importStyle' | 'extension'>;

export interface InitResult {
  readonly detections: readonly Detection[];
  readonly policiesFile?: string;
  readonly airlocks: readonly GeneratedFile[];
  readonly changedFiles: readonly string[];
  readonly stopped?: { readonly cause: unknown };
  readonly lines: readonly string[];
}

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

export const runInit = (cwd: string, ports: Ports, style: TemplateStyle): Op<InitResult> =>
  op('runInit')(async (ctx): Promise<InitResult> => {
    const loaded = await ctx.use(loadProject(cwd, style.importStyle, ports));
    const project = { ...loaded, extension: style.extension };
    const manifest = project.packageJSON;
    const snapshot = await ctx.use(snapshotOf(cwd, manifest, ports));
    const workspaceProblems: string[] = [];
    const placement = await ctx.use(readAirlockPlacement(cwd, manifest, ports, workspaceProblems));
    const { overrides, problems } = readInitOverrides(snapshot.manifest);
    const results = [detectLayout, detectPlatform, detectReact].map((detect) => {
      const found = detect(snapshot);
      const used = applied(found, overrides[found.id]);
      const line = used.source === 'override' ? overrideLine(found, used) : detectedLine(found);
      return { used, line };
    });
    const recipes = await ctx.use(writeRecipes(project, placement, ports));
    const ignored =
      recipes.stopped === undefined
        ? await ctx.use(ignoreCheckReport(cwd, ports))
        : IGNORE_UNCHANGED;
    const agents: AgentFilesResult =
      recipes.stopped === undefined ? await ctx.use(installAgentFiles(cwd, ports)) : { lines: [] };
    const stopped = recipes.stopped ?? agents.stopped;
    return {
      detections: results.map((result) => result.used),
      policiesFile: placement.policiesFile,
      airlocks: recipes.airlocks,
      changedFiles: [...recipes.changedFiles, ...ignored.changedFiles],
      ...(stopped === undefined ? {} : { stopped }),
      lines: [
        ...results.map((result) => result.line),
        airlocksLine(placement),
        kitLine(snapshot.manifest),
        ...recipes.lines,
        ...ignored.lines,
        ...agents.lines,
        ...problems.map((problem) => `init: ${problem}`),
        ...workspaceProblems.map((problem) => `init: ${problem}`),
      ],
    };
  });
