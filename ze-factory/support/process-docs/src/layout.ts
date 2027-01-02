import { posix } from 'node:path';
export interface ProcessLayout {
  readonly folder: string;
  readonly entry: string;
  readonly jobs?: string;
}
export interface ProcessConfig {
  readonly processFolder: string;
  readonly processEntry: string;
  readonly jobsFolder?: string;
}
export type JobPageKind = 'task' | 'responsibility' | 'knowledge' | 'loose';

export const JOB_DOCS = 'docs';
const TASK_FILE = 'task.md';
const KNOWLEDGE_FOLDER = 'knowledge';

const regexSpecial = (): RegExp => /[.*+?^${}()|[\]\\]/gu;
export const escaped = (text: string): string =>
  text.replaceAll(regexSpecial(), (char) => `\\${char}`);

export function processLayoutOf(config: ProcessConfig): ProcessLayout {
  const { processFolder: folder, processEntry: entry, jobsFolder: jobs } = config;
  return jobs === undefined ? { folder, entry } : { folder, entry, jobs };
}

export function jobPageKind(file: string, layout: ProcessLayout): JobPageKind | undefined {
  const { jobs } = layout;
  if (jobs === undefined || !file.startsWith(`${jobs}/`)) return undefined;
  const [job = '', docs, ...rest] = file.slice(jobs.length + 1).split('/');
  if (job === '' || docs !== JOB_DOCS) return undefined;
  const [first] = rest;
  if (rest.length === 1) return first === TASK_FILE ? 'task' : 'responsibility';
  return rest.length === 2 && first === KNOWLEDGE_FOLDER ? 'knowledge' : 'loose';
}

const plainPath = (path: string): string =>
  posix.normalize(path.replaceAll('\\', '/')).toLowerCase();

function plainLayout({ folder, entry, jobs }: ProcessLayout): ProcessLayout {
  const own = { folder: plainPath(folder), entry: plainPath(entry) };
  return jobs === undefined ? own : { ...own, jobs: plainPath(jobs) };
}

function standsInProcess(file: string, layout: ProcessLayout): boolean {
  return (
    file === layout.entry ||
    file === layout.folder ||
    file.startsWith(`${layout.folder}/`) ||
    jobPageKind(file, layout) !== undefined
  );
}

export function isProcessPath(file: string, layout: ProcessLayout): boolean {
  return (
    file.startsWith('"') ||
    standsInProcess(file, layout) ||
    standsInProcess(plainPath(file), plainLayout(layout))
  );
}

export function isTaskPage(file: string, layout: ProcessLayout): boolean {
  return file.startsWith(`${layout.folder}/tasks/`) || jobPageKind(file, layout) === 'task';
}

export function processRoots({ entry, folder, jobs }: ProcessLayout): readonly string[] {
  return jobs === undefined ? [entry, folder] : [entry, folder, jobs];
}

export function pagePattern({ folder, jobs }: ProcessLayout, signs: string): string {
  const own = `${escaped(folder)}/${signs}`;
  return jobs === undefined ? own : `(?:${own}|${escaped(jobs)}/[\\w-]+/${JOB_DOCS}/${signs})`;
}
