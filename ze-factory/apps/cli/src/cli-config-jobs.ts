import { isBoolean, isRecord, isString } from '@better-effect/kernel/guards';
import { DEFAULT_JOBS } from '@better-effect/zf-model';
import type { JobsConfig } from '@better-effect/zf-model';
import { sectionRecordIn } from './cli-config-section.ts';

const FOLDER = Object.freeze(/^(?!-)[\w-]+(?:\/[\w-]+)*$/u);

function jobsPartIn(root: unknown, problems: string[]): { readonly jobs?: JobsConfig } {
  const section = sectionRecordIn(root, 'jobs', problems);
  if (section === undefined) return {};
  if (!Object.hasOwn(section, 'fromAnswer')) return { jobs: DEFAULT_JOBS };
  const { fromAnswer } = section;
  if (isBoolean(fromAnswer)) return { jobs: { fromAnswer } };
  problems.push('jobs.fromAnswer');
  return {};
}

function jobsFolderIn(root: unknown, problems: string[]): { readonly jobsFolder?: string } {
  if (!isRecord(root) || !Object.hasOwn(root, 'jobsFolder')) return {};
  const { jobsFolder } = root;
  if (isString(jobsFolder) && FOLDER.test(jobsFolder)) return { jobsFolder };
  problems.push('jobsFolder');
  return {};
}

export function jobsConfigIn(
  root: unknown,
  problems: string[],
): { readonly jobs?: JobsConfig; readonly jobsFolder?: string } {
  return { ...jobsPartIn(root, problems), ...jobsFolderIn(root, problems) };
}
