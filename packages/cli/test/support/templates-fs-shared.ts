import { unreachable } from '@better-effect/core';
import { TEMPLATES } from '../../src/generate.ts';
import type { Template } from '../../src/generate.ts';
import { PIPELINE_TEST_TIMEOUT_MS } from './project.ts';

export const FS_ID = 'airlocks/fs.ts';
export const PACKAGES_STYLE = Object.freeze({ importStyle: 'packages', extension: '.ts' } as const);
export const TIMEOUT = Object.freeze({ timeout: PIPELINE_TEST_TIMEOUT_MS });

export function fsTemplate(): Template {
  const found = Object.entries(TEMPLATES).find(([id]) => id === FS_ID);
  return found === undefined ? unreachable(`no template for ${FS_ID}`) : found[1];
}
