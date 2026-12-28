import type { DeniedVariables, Environment, ToolStartsConfig } from '@better-effect/zf-model';
import type { Exec, HeavyJobs } from '@better-effect/zf-ports';
import { HOST } from './airlocks/exec-call.ts';
import { TOOL_FILES } from './airlocks/tool-files.ts';
import { toolStartJobs, toolStarts } from './tool-starts.ts';
import { toolWorkers } from './tool-worker.ts';

export interface ToolingInput {
  readonly config: ToolStartsConfig | undefined;
  readonly exec: Exec;
  readonly jobs: HeavyJobs;
  readonly base: Environment;
  readonly denied?: DeniedVariables;
}

export interface Tooling {
  readonly exec: Exec;
  readonly jobs: HeavyJobs;
  readonly close: () => void;
}

export function toolingOf(input: ToolingInput): Tooling {
  const { config, exec, jobs, base, denied } = input;
  if (config === undefined) return { exec, jobs, close: () => undefined };
  const place = { config, files: TOOL_FILES };
  const workers =
    config.worker === undefined
      ? undefined
      : toolWorkers(config.worker, {
          host: HOST,
          base,
          ...(denied === undefined ? {} : { denied }),
        });
  return {
    exec: toolStarts(place, workers === undefined ? exec : workers.exec(exec)),
    jobs: toolStartJobs(place, jobs),
    close: () => {
      workers?.close();
    },
  };
}
