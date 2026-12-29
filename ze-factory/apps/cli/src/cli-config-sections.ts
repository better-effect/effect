import {
  DEFAULT_CLEANUP,
  DEFAULT_DETACHED_JOBS,
  DEFAULT_EARLY_GATES,
  DEFAULT_GATE_JUDGE,
  DEFAULT_JOBS,
  DEFAULT_PR_LINES,
  DEFAULT_STAGE_VIEWS,
} from '@better-effect/zf-model';
import type { DirectorConfig } from '@better-effect/zf-model';
import { flag, optional, section, sectionRecordIn, whole } from './cli-config-section.ts';
import type { SectionTable } from './cli-config-section.ts';

function omitZero() {
  return optional(whole(0, { min: 0 }), 0);
}

export const QUEUE_LIMITS = Object.freeze(
  section({
    followWindowSeconds: omitZero(),
    prepareWidth: omitZero(),
  }),
);

export const QUEUE_AGE = Object.freeze(section({ backgroundAgeSeconds: optional(whole(0), 0) }));

export const ROOT_SECTIONS = Object.freeze({
  cleanup: Object.freeze(
    section({
      removeMerged: flag(DEFAULT_CLEANUP.removeMerged),
      passSeconds: omitZero(),
    }),
  ),
  detachedJobs: Object.freeze(section({ enabled: flag(DEFAULT_DETACHED_JOBS.enabled) })),
  earlyGates: Object.freeze(section({ enabled: flag(DEFAULT_EARLY_GATES.enabled) })),
  gateJudge: Object.freeze(section({ exact: flag(DEFAULT_GATE_JUDGE.exact) })),
  jobs: Object.freeze(section({ fromAnswer: flag(DEFAULT_JOBS.fromAnswer) })),
  prLines: Object.freeze(
    section({ everyMinutes: whole(DEFAULT_PR_LINES.everyMinutes, { min: 0 }) }),
  ),
  stageViews: Object.freeze(section({ perPass: whole(DEFAULT_STAGE_VIEWS.perPass, { min: 0 }) })),
}) satisfies {
  readonly [Key in keyof DirectorConfig]?: SectionTable<NonNullable<DirectorConfig[Key]>>;
};

type SectionKey = keyof typeof ROOT_SECTIONS;

export function readSection<Key extends SectionKey>(
  root: unknown,
  key: Key,
  problems: string[],
): Pick<DirectorConfig, Key>;
export function readSection(
  root: unknown,
  key: SectionKey,
  problems: string[],
): Partial<DirectorConfig> {
  const source = sectionRecordIn(root, key, problems);
  if (source === undefined) return {};
  const count = problems.length;
  const value = ROOT_SECTIONS[key].read(source, key, problems);
  const keep = key === 'earlyGates' || key === 'prLines' || key === 'stageViews';
  return keep || count === problems.length ? { [key]: value } : {};
}
