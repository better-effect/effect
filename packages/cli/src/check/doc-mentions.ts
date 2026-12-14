import type { Ports } from '../ports.ts';
import type { CheckFinding } from '../types.ts';
import { notImplemented } from '@better-effect/kernel';

export const docMentions: (cwd: string, ports: Ports) => Promise<readonly CheckFinding[]> =
  notImplemented;
