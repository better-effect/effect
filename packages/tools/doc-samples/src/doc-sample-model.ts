import type { SampleRunSettings } from './settings.ts';

export type SampleMode = 'run' | 'fragment';

export type ProblemKind = 'type' | 'exit' | 'timeout' | 'network' | 'marker' | 'language' | 'setup';

export interface DocSample {
  readonly page: string;
  readonly line: number;
  readonly code: string;
  readonly mode: SampleMode;
  readonly expectedExit: number;
}

export interface SampleProblem {
  readonly file: string;
  readonly line: number;
  readonly column?: number;
  readonly kind: ProblemKind;
  readonly message: string;
}

export interface PageScan {
  readonly samples: readonly DocSample[];
  readonly problems: readonly SampleProblem[];
}

export interface SampleRun {
  readonly status: number | null;
  readonly stderr: string;
}

export interface DocSampleOptions {
  readonly pageRoot: string;
  readonly workspace: string;
  readonly settings: SampleRunSettings;
  readonly timeoutMs?: number;
}

export interface DocSampleReport {
  readonly pages: number;
  readonly samples: number;
  readonly problems: readonly SampleProblem[];
}
