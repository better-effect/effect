import { join } from 'node:path';

export function scanWorker(): string {
  return join(import.meta.dirname, 'airlocks', 'scan-worker-main.ts');
}
