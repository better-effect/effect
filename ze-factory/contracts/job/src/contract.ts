import type { JobName } from '@better-effect/zf-model';

export interface JobModelPart {
  readonly phrase: string;
}

export interface JobPlugin {
  readonly name: JobName;
  readonly fallbackMinutes: number;
  readonly otherVendorThan?: JobName;
  readonly model?: JobModelPart;
}
