import type { Ports } from '../ports.ts';
import type { Detection } from './detect.ts';

export interface InitResult {
  readonly detections: readonly Detection[];
  readonly lines: readonly string[];
}

export function runInit(cwd: string, ports: Ports): Promise<InitResult> {
  throw notImplemented(cwd, ports);
}
