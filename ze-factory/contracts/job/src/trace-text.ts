import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model';
import type { TrackerComment } from '@better-effect/zf-model';
import type { JobPassPorts } from './contract.ts';

const WIP_START = 'wip: ';
const WIP_LINE: Readonly<RegExp> = Object.freeze(
  /^wip: branch=\S+ sha=([0-9a-f]{40}) folder=(\.wip\/[\w.-]+)$/u,
);
const WHOLE_START = 'wip file not kept: trace.md ';

export function traceText(
  ports: Pick<JobPassPorts, 'git'>,
  { body }: Pick<TrackerComment, 'body'>,
): Op<string | undefined> {
  return op('job-trace-text')(async (ctx) => {
    const lines = body.split(/\r?\n/u);
    const kept = lines.find((line) => line.startsWith(WIP_START));
    if (kept === undefined || lines.some((line) => line.startsWith(WHOLE_START))) return body;
    const [, sha, folder] = WIP_LINE.exec(kept) ?? [];
    if (sha === undefined || folder === undefined) return undefined;
    const read = await ctx.use(attempt(ports.git.showFile(sha, `${folder}/trace.md`)));
    return read.kind === 'ok' ? read.value : undefined;
  });
}
