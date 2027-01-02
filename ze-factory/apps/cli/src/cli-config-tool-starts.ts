import { isArray, isBoolean, isRecord, isString } from '@better-effect/kernel/guards';
import { DEFAULT_TOOL_WORKER } from '@better-effect/zf-model';
import type { ToolStartsConfig, ToolWorkerConfig } from '@better-effect/zf-model';
import { sectionRecordIn } from './cli-config-section.ts';
import { wholeIn } from './cli-config-tuning.ts';

const KEY = 'toolStarts';
const SWITCHES = Object.freeze(['directNx', 'directTargets'] as const);

function isName(value: unknown): value is string {
  return isString(value) && value !== '';
}

function workerIn(
  section: Record<string, unknown>,
  problems: string[],
): Pick<ToolStartsConfig, 'worker'> {
  if (!Object.hasOwn(section, 'worker')) return {};
  const found = section['worker'];
  if (!isRecord(found)) {
    problems.push(`${KEY}.worker`);
    return {};
  }
  const whole = (key: keyof ToolWorkerConfig): number => {
    const value = wholeIn(found, key, DEFAULT_TOOL_WORKER[key], 1);
    if (value === undefined) problems.push(`${KEY}.worker.${key}`);
    return value ?? DEFAULT_TOOL_WORKER[key];
  };
  return {
    worker: {
      most: whole('most'),
      idleSeconds: whole('idleSeconds'),
      maxJobs: whole('maxJobs'),
      maxMemoryMb: whole('maxMemoryMb'),
    },
  };
}

function filesIn(
  section: Record<string, unknown>,
  problems: string[],
): Pick<ToolStartsConfig, 'installFiles' | 'nxFile'> {
  const { installFiles, nxFile } = section;
  const named = isArray(installFiles) && installFiles.every(isName) ? installFiles : undefined;
  if (installFiles !== undefined && named === undefined) problems.push(`${KEY}.installFiles`);
  if (nxFile !== undefined && !isName(nxFile)) problems.push(`${KEY}.nxFile`);
  return {
    ...(named === undefined ? {} : { installFiles: named }),
    ...(isName(nxFile) ? { nxFile } : {}),
  };
}

export function toolStartsIn(
  root: unknown,
  problems: string[],
): { readonly toolStarts?: ToolStartsConfig } {
  const section = sectionRecordIn(root, KEY, problems);
  if (section === undefined) return {};
  const switches: Partial<Record<(typeof SWITCHES)[number], boolean>> = {};
  for (const key of SWITCHES.filter((each) => Object.hasOwn(section, each))) {
    const value = section[key];
    if (isBoolean(value)) switches[key] = value;
    else problems.push(`${KEY}.${key}`);
  }
  return {
    toolStarts: { ...switches, ...filesIn(section, problems), ...workerIn(section, problems) },
  };
}
