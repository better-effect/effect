import { descendantsOf, parseProcesses, verifiedTargets } from './process-tree.ts';
import { timeOf } from './exec-run.ts';
import type { ExecHost } from './exec-run.ts';

const FORCE_POLL_MS = 20;

function allGone(
  host: ExecHost,
  leaders: readonly number[],
  targets: readonly { readonly pid: number }[],
): boolean {
  return (
    leaders.every((leader) => host.signalGroup(leader, 0) === 'gone') &&
    targets.every((target) => host.signalPid(target.pid, 0) === 'gone')
  );
}

export function endLiveGroups(host: ExecHost, boundMs: number): number {
  const leaders = host.groups.list();
  if (leaders.length === 0) return 0;
  const start = timeOf(host);
  const all = parseProcesses(host.processesOf(boundMs));
  const targets = verifiedTargets({
    snapshot: leaders.flatMap((leader) => descendantsOf(all, leader)),
    fresh: all,
    ownPid: host.ownPid,
  });
  for (const leader of leaders) host.signalGroup(leader, 'SIGKILL');
  for (const target of targets) host.signalPid(target.pid, 'SIGKILL');
  const end = start + boundMs;
  for (let polls = 0; polls * FORCE_POLL_MS < boundMs; polls += 1) {
    const left = end - timeOf(host);
    if (left <= 0 || allGone(host, leaders, targets)) break;
    host.pause(Math.min(FORCE_POLL_MS, left));
  }
  return leaders.length;
}
