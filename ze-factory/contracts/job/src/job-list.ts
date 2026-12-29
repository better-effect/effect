import type { JobName } from '@better-effect/zf-model';
import type { JobPlugin } from './contract.ts';

export const DEFAULT_JOB_MINUTES = 60;

export interface VendorPair {
  readonly job: JobName;
  readonly other: JobName;
}

export function jobOf(plugins: readonly JobPlugin[], name: string): JobPlugin | undefined {
  return plugins.find((plugin) => plugin.name === name);
}

export function vendorPairsOf(plugins: readonly JobPlugin[]): readonly VendorPair[] {
  return plugins.flatMap(({ name, otherVendorThan }) =>
    otherVendorThan === undefined ? [] : [{ job: name, other: otherVendorThan }],
  );
}

export function vendorPairOf(plugins: readonly JobPlugin[], name: string): VendorPair | undefined {
  return vendorPairsOf(plugins).find(({ job, other }) => job === name || other === name);
}

export function partnerIn(pair: VendorPair, name: string): JobName {
  return pair.job === name ? pair.other : pair.job;
}

export function vendorLineOf({ job, other }: VendorPair): string {
  return `the ${job} runs on a model of another vendor than the ${other}`;
}

export function isCodeOnly(plugins: readonly JobPlugin[], name: JobName): boolean {
  const found = jobOf(plugins, name);
  return found !== undefined && found.model === undefined;
}
