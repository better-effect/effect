import path from 'node:path';
import { mapError } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { StateError, tried } from '@better-effect/zf-model';
import type { DirectorConfig, GitError, Knowledge } from '@better-effect/zf-model';
import { knowledgeOfPlan } from '@better-effect/zf-process-rules';
import type { KnowledgeFiles } from '@better-effect/zf-process-rules';
import type { WiringContext } from './loop-context.ts';
import { changedKeys, outOfPlaceKeysIn, startKeysIn } from './reload-kinds.ts';
import type { ReloadPort, RulesRead } from './reload-types.ts';
import type { Steps } from './steps.ts';

function filesAt(c: WiringContext, sha: string): KnowledgeFiles {
  return {
    readText: (file) =>
      mapError(
        c.git.showFile(sha, path.relative(c.plan.mainClone, file)),
        (error) =>
          new StateError({ message: error.message, file, problems: [`${sha} cannot be read`] }),
      ),
  };
}

function lostIn(was: Knowledge, next: Knowledge): readonly string[] {
  const limits = next.missing
    .filter((key) => !was.missing.includes(key))
    .map((key) => `the limit ${key} is missing or has a wrong value`);
  const markers = [...was.markerTexts.keys()]
    .filter((key) => !next.markerTexts.has(key))
    .map((key) => `the marker ${key} is missing`);
  return [...limits, ...markers];
}

interface ConfigRead {
  readonly config: DirectorConfig | undefined;
  readonly problem: string;
}

function configAt(
  c: WiringContext,
  reload: ReloadPort,
  input: { readonly sha: string; readonly paths: readonly string[] },
): Op<ConfigRead, GitError> {
  return op<{ errors: GitError }>('reload-config')(async (ctx) => {
    const { configPath } = reload;
    if (!input.paths.includes(configPath)) return { config: c.plan.config, problem: '' };
    const text = await ctx.use(c.git.showFile(input.sha, configPath));
    if (text === undefined) return { config: undefined, problem: `${configPath} is missing` };
    const decoded = reload.configOf(text);
    return decoded.kind === 'ok'
      ? { config: decoded.value, problem: '' }
      : { config: undefined, problem: decoded.error.message };
  });
}

function readRules(
  c: WiringContext,
  reload: ReloadPort,
  input: Parameters<NonNullable<Steps['readRules']>>[0],
): Op<RulesRead, GitError> {
  return op<{ errors: GitError }>('reload-read-rules')(async (ctx) => {
    const { config, problem } = await ctx.use(configAt(c, reload, input));
    if (config === undefined) return { kind: 'refused', problems: [problem] };
    const keys = changedKeys(c.plan.config, config);
    const atStart = input.inPlace === true ? outOfPlaceKeysIn(keys) : startKeysIn(keys);
    if (atStart.length > 0) return { kind: 'restart', keys: atStart };
    const known = await ctx.use(
      tried(knowledgeOfPlan(filesAt(c, input.sha), { mainClone: c.plan.mainClone, config })),
    );
    if (!known.ok) return { kind: 'refused', problems: [known.error.message] };
    const lost = lostIn(c.knowledge, known.value);
    if (lost.length > 0) return { kind: 'refused', problems: lost };
    return { kind: 'ready', rules: { config, knowledge: known.value, keys } };
  });
}

function moveClone(c: WiringContext, sha: string): Op<'moved' | 'dirty', GitError> {
  return op<{ errors: GitError }>('reload-move-clone')(async (ctx) => {
    const changed = await ctx.use(c.git.status(c.plan.mainClone));
    if (changed.length > 0) return 'dirty';
    await ctx.use(c.git.standOn(sha));
    return 'moved';
  });
}

export function rulesStepsOf(c: WiringContext): Pick<Steps, 'readRules' | 'moveClone'> {
  const { reload } = c.deps;
  if (reload === undefined) return {};
  return {
    readRules: (input) => readRules(c, reload, input),
    moveClone: (input) => c.lock.run(moveClone(c, input.sha)),
  };
}
