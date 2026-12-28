import { processStartOf } from './airlocks/process-start.ts';

export function startOfPid(pid: number): string | undefined {
  const asked = processStartOf(pid);
  return asked.kind === 'ok' ? asked.value : undefined;
}
