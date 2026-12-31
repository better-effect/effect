import type { ResultEffect } from '@better-effect/zf-model';

export function withAskerWorker(effect: ResultEffect, body: string, agentID: string): string {
  if (effect.kind !== 'file-issue' || !effect.labels.includes('stage:decide')) return body;
  const line = `Asker-worker: ${agentID}`;
  return body.split(/\r?\n/u).some((each) => each.trimEnd() === line)
    ? body
    : `${body.trimEnd()}\n\n${line}\n`;
}
