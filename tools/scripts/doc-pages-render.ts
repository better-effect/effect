import type { PageSpec } from './doc-pages-model.ts';

export const renderPage: (spec: PageSpec) => string = () => {
  throw new Error('not implemented');
};

export const generatedPartOf: (text: string) => string | undefined = () => {
  throw new Error('not implemented');
};

export const examplesOf: (text: string) => string | undefined = () => {
  throw new Error('not implemented');
};

export const titleOf: (text: string) => string = () => {
  throw new Error('not implemented');
};

export const isPlaceholderExamples: (examples: string) => boolean = () => {
  throw new Error('not implemented');
};

export const firstSentence: (text: string) => string = () => {
  throw new Error('not implemented');
};

export const isSupportedPageName: (name: string) => boolean = () => {
  throw new Error('not implemented');
};

export const pageFileName: (name: string) => string | undefined = () => {
  throw new Error('not implemented');
};

export const pageFileNameFor: (
  specs: readonly PageSpec[],
  exportName: string,
) => string | undefined = () => {
  throw new Error('not implemented');
};

export const isInsideFolder: (folder: string, destination: string) => boolean = () => {
  throw new Error('not implemented');
};

export const pageUrlPath: (packageName: string, name: string) => string = () => {
  throw new Error('not implemented');
};
