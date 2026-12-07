import { notImplemented } from '@better-effect/kernel';
import type { Page, PageSet, PageSpec } from './doc-pages-model.ts';

export const buildPages: (specs: readonly PageSpec[]) => PageSet = notImplemented;

export const renderPage: (page: Page) => string = notImplemented;

export const namesOnPage: (text: string) => readonly string[] = notImplemented;

export const generatedPartOf: (text: string) => string | undefined = notImplemented;

export const examplesOf: (text: string) => string | undefined = notImplemented;

export const titleOf: (text: string) => string = notImplemented;

export const isPlaceholderExamples: (examples: string) => boolean = notImplemented;

export const firstSentence: (text: string) => string = notImplemented;

export const isSupportedPageName: (name: string) => boolean = notImplemented;

export const pageFileName: (name: string) => string | undefined = notImplemented;

export const pageFileNameFor: (pages: readonly Page[], exportName: string) => string | undefined =
  notImplemented;

export const isInsideFolder: (folder: string, destination: string) => boolean = notImplemented;

export const pageUrlPath: (packageName: string, name: string) => string = notImplemented;
