import { notImplemented } from '@better-effect/kernel';

export interface SampleCheckSettings {
  readonly pages: readonly string[];
  readonly sources: readonly string[];
}

export interface SampleRunSettings {
  readonly pages: readonly string[];
  readonly packagesFolder: string;
  readonly baseConfig: string;
}

export interface DocSampleSettings {
  readonly check: SampleCheckSettings;
  readonly run: SampleRunSettings;
}

export const docSampleSettingsOf: (
  file: string | undefined,
  cwd: string,
) => DocSampleSettings | undefined = notImplemented;
