import { notImplemented } from '@better-effect/kernel';
import type { JobName } from '@better-effect/zf-model';
import type { JobPlugin } from './contract.ts';

export interface VendorPair {
  readonly job: JobName;
  readonly other: JobName;
}

export const jobOf: (plugins: readonly JobPlugin[], name: string) => JobPlugin | undefined =
  notImplemented;

export const vendorPairsOf: (plugins: readonly JobPlugin[]) => readonly VendorPair[] =
  notImplemented;

export const vendorPairOf: (plugins: readonly JobPlugin[], name: string) => VendorPair | undefined =
  notImplemented;

export const partnerIn: (pair: VendorPair, name: string) => JobName = notImplemented;

export const vendorLineOf: (pair: VendorPair) => string = notImplemented;
