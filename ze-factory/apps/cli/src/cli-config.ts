import { err, ok } from '@better-effect/kernel';
import type { OpResult } from '@better-effect/kernel';
import { isArray, isNumber, isRecord, isString, propertyOf } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import { UsageError } from '@better-effect/zf-model/internal/errors.ts';
import { isHarnessID } from '@better-effect/zf-model/internal/model.ts';
import type { DirectorConfig } from '@better-effect/zf-model/internal/model.ts';

export function decodeConfig(text: string): OpResult<DirectorConfig, UsageError> {
  const parsed = parseJson(text);
  if (parsed.kind !== 'ok' || !isRecord(parsed.value)) {
    return err(new UsageError({ message: 'the config file is not a JSON object' }));
  }
  const root = parsed.value;
  const problems: string[] = [];
  const text1 = (source: unknown, key: string, label: string): string => {
    const found = propertyOf(source, key, isString);
    if ((found?.trim() ?? '') === '') problems.push(label);
    return found ?? '';
  };
  const list = (source: unknown, key: string): readonly string[] => {
    const found = propertyOf(source, key, isArray);
    const words = (found ?? []).filter(isString);
    if (words.length !== found?.length || words.length === 0) problems.push(key);
    return words;
  };
  const count = (source: unknown, key: string): number => {
    const found = propertyOf(source, key, isNumber);
    if (found === undefined || !Number.isInteger(found) || found < 1) problems.push(key);
    return found ?? 0;
  };
  const slugs = (source: unknown, key: string): readonly string[] | undefined => {
    if (!isRecord(source) || !Object.hasOwn(source, key)) return undefined;
    const found = propertyOf(source, key, isArray);
    const words = (found ?? []).filter(isString);
    const valid =
      words.length === found?.length &&
      words.length > 0 &&
      words.every(isHarnessID) &&
      new Set(words).size === words.length;
    if (!valid) problems.push(key);
    return valid ? words : undefined;
  };
  const jobs = root['jobTasks'];
  const config: DirectorConfig = {
    modelsFile: text1(root, 'modelsFile', 'modelsFile'),
    repositoryFile: text1(root, 'repositoryFile', 'repositoryFile'),
    workOrderTask: text1(root, 'workOrderTask', 'workOrderTask'),
    telemetryCheck: list(root, 'telemetryCheck'),
    telemetrySetup: list(root, 'telemetrySetup'),
    telemetryDoc: text1(root, 'telemetryDoc', 'telemetryDoc'),
    processFolder: text1(root, 'processFolder', 'processFolder'),
    processEntry: text1(root, 'processEntry', 'processEntry'),
    worktreesFolder: text1(root, 'worktreesFolder', 'worktreesFolder'),
    scratchFolder: text1(root, 'scratchFolder', 'scratchFolder'),
    nxCacheFolder: text1(root, 'nxCacheFolder', 'nxCacheFolder'),
    limitsFile: text1(root, 'limitsFile', 'limitsFile'),
    markersFile: text1(root, 'markersFile', 'markersFile'),
    transitionFiles: list(root, 'transitionFiles'),
    routeFiles: list(root, 'routeFiles'),
    inputsBeforeExecutionFile: text1(
      root,
      'inputsBeforeExecutionFile',
      'inputsBeforeExecutionFile',
    ),
    roundNumberFile: text1(root, 'roundNumberFile', 'roundNumberFile'),
    otelReport: list(root, 'otelReport'),
    workerReport: list(root, 'workerReport'),
    redScope: list(root, 'redScope'),
    cleanRoom: list(root, 'cleanRoom'),
    attemptsFolder: text1(root, 'attemptsFolder', 'attemptsFolder'),
    questionQueue: count(root, 'questionQueue'),
    jobTasks: {
      sweep: text1(jobs, 'sweep', 'jobTasks.sweep'),
      watch: text1(jobs, 'watch', 'jobTasks.watch'),
      polish: text1(jobs, 'polish', 'jobTasks.polish'),
      heal: text1(jobs, 'heal', 'jobTasks.heal'),
    },
    selfPaths: list(root, 'selfPaths'),
  };
  const harnesses = slugs(root, 'harnesses');
  return problems.length === 0
    ? ok(harnesses === undefined ? config : { ...config, harnesses })
    : err(new UsageError({ message: `the config file has no valid ${problems.join(', ')}` }));
}
