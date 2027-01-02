import { settleSync } from '@better-effect/kernel';
import { isArray, isBoolean, isNumber, isRecord, isString } from '@better-effect/kernel/guards';
import type { JobPlugin } from '@better-effect/zf-job-contract';
import { JOB_NAME_PATTERN, ownValue } from '@better-effect/zf-model';
import type { DirectorConfig, JSONValue } from '@better-effect/zf-model';
import { JOBS } from '@better-effect/zf-registry';
import { sectionRecordIn } from './cli-config-section.ts';

export const RIGHT_PATTERN = Object.freeze(/^[a-z][a-z0-9-]{0,39}$/u);

function isJSONValue(value: unknown): value is JSONValue {
  if (value === null || isString(value) || isBoolean(value) || isNumber(value)) return true;
  if (isArray(value)) return value.every(isJSONValue);
  return isRecord(value) && Object.values(value).every(isJSONValue);
}

function isRightList(value: unknown): value is readonly string[] {
  return isArray(value) && value.every((word) => isString(word) && RIGHT_PATTERN.test(word));
}

export function jobRightsIn(root: unknown, problems: string[]): Pick<DirectorConfig, 'jobRights'> {
  const section = sectionRecordIn(root, 'jobRights', problems);
  if (section === undefined) return {};
  const rights = Object.entries(section).flatMap(([job, words]) => {
    if (JOB_NAME_PATTERN.test(job) && isRightList(words)) return [[job, words] as const];
    problems.push(`jobRights.${job}`);
    return [];
  });
  return { jobRights: Object.fromEntries(rights) };
}

function wrongKeysOf(
  { name, optionProblems }: Pick<JobPlugin, 'name' | 'optionProblems'>,
  block: JSONValue,
): readonly string[] {
  if (optionProblems === undefined) return [];
  const found = settleSync((): unknown => optionProblems(block));
  return found.kind === 'ok' && isArray(found.value) && found.value.every(isString)
    ? found.value.map((key) => `jobOptions.${name}.${key}`)
    : [`jobOptions.${name}`];
}

export function jobOptionsIn(
  root: unknown,
  problems: string[],
  plugins: readonly JobPlugin[] = JOBS,
): Pick<DirectorConfig, 'jobOptions'> {
  const section = sectionRecordIn(root, 'jobOptions', problems);
  if (section === undefined) return {};
  for (const job of Object.keys(section).filter((name) => !JOB_NAME_PATTERN.test(name))) {
    problems.push(`jobOptions.${job}`);
  }
  const options = plugins.flatMap((plugin) => {
    const { name } = plugin;
    const block = ownValue(section, name);
    if (block === undefined) return [];
    if (!isJSONValue(block)) {
      problems.push(`jobOptions.${name}`);
      return [];
    }
    problems.push(...wrongKeysOf(plugin, block));
    return [[name, block] as const];
  });
  return { jobOptions: Object.fromEntries(options) };
}

export function jobBlocksIn(
  root: unknown,
  problems: string[],
): Pick<DirectorConfig, 'jobRights' | 'jobOptions'> {
  return { ...jobRightsIn(root, problems), ...jobOptionsIn(root, problems) };
}
