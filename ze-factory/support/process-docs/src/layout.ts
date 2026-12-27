import { notImplemented } from '@better-effect/kernel';
import type { ProcessLayout } from './model.ts';

export interface ProcessConfig {
  readonly processFolder: string;
  readonly processEntry: string;
  readonly jobsFolder?: string;
}
export type JobPageKind = 'task' | 'responsibility' | 'knowledge' | 'loose';

export const processLayoutOf: (config: ProcessConfig) => ProcessLayout = notImplemented;
export const jobPageKind: (file: string, layout: ProcessLayout) => JobPageKind | undefined =
  notImplemented;
export const isProcessPath: (file: string, layout: ProcessLayout) => boolean = notImplemented;
export const isTaskPage: (file: string, layout: ProcessLayout) => boolean = notImplemented;
export const processRoots: (layout: ProcessLayout) => readonly string[] = notImplemented;
