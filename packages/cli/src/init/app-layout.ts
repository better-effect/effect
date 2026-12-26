import type { Op } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import type { Ports } from '../ports.ts';
import type { ImportStyle } from '../types.ts';

export interface AppLayoutOptions {
  readonly cwd: string;
  readonly layout: string | undefined;
  readonly importStyle: ImportStyle;
  readonly only?: string;
}

export interface AppLayoutResult {
  readonly written: readonly string[];
  readonly lines: readonly string[];
}

export const generateAppLayout: (options: AppLayoutOptions, ports: Ports) => Op<AppLayoutResult> =
  notImplemented;
