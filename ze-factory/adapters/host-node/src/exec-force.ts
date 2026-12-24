import { descendantsOf, parseProcesses, verifiedTargets } from './process-tree.ts';
import { timeOf } from './exec-run.ts';
import type { ExecHost } from './exec-run.ts';

const FORCE_POLL_MS = 20;

export function endLiveGroups(host: ExecHost, boundMs: number): number {
  const leaders = host.groups.list();
  if (leaders.length === 0) return 0;
  const start = timeOf(host);
  const all = parseProcesses(host.processesOf(boundMs));
  const spent = timeOf(host) - start;
  const targets = verifiedTargets({
    snapshot: leaders.flatMap((leader) => descendantsOf(all, leader)),
    fresh: all,
    ownPid: host.ownPid,
  });
  for (const leader of leaders) host.signalGroup(leader, 'SIGKILL');
  for (const target of targets) host.signalPid(target.pid, 'SIGKILL');
  for (let waited = spent; waited < boundMs; waited += FORCE_POLL_MS) {
    const groupsGone = leaders.every((leader) => host.signalGroup(leader, 0) === 'gone');
    if (groupsGone && targets.every((target) => host.signalPid(target.pid, 0) === 'gone')) break;
    host.pause(FORCE_POLL_MS);
  }
  return leaders.length;
}
