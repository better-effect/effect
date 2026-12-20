import type { Op } from '@better-effect/kernel';
import type { CoreError } from '@better-effect/zf-model/internal/errors.ts';
import type { AgentStatus, TerminalPlace } from '@better-effect/zf-model/internal/model.ts';

export interface Agent {
  readonly name: string;
  readonly address: string;
  readonly kind: string;
  readonly status: AgentStatus;
  readonly turn: number;
}
export interface TerminalRow {
  readonly name: string;
  readonly address: string;
  readonly ours: boolean;
  readonly slot: string | undefined;
  readonly space: string | undefined;
  readonly agent: Agent | undefined;
  readonly ended?: string;
}
export interface CoreContract {
  readonly methods: readonly string[];
  readonly generation: number | undefined;
  readonly doc: unknown;
}
export interface CorePort {
  version: () => Op<string, CoreError>;
  answers: () => Op<boolean, CoreError>;
  coreID: () => Op<string | undefined, CoreError>;
  contract: () => Op<CoreContract, CoreError>;
  terminals: () => Op<readonly TerminalRow[], CoreError>;
  open: (input: {
    readonly name: string;
    readonly cwd: string;
    readonly shell: string;
    readonly where: string;
    readonly space?: string | undefined;
  }) => Op<TerminalPlace, CoreError>;
  terminalLabels: (terminal: string) => Op<Readonly<Record<string, string>>, CoreError>;
  label: (name: string, labels: Readonly<Record<string, string>>) => Op<void, CoreError>;
  send: (name: string, text: string) => Op<void, CoreError>;
  keys: (name: string, keys: readonly string[]) => Op<void, CoreError>;
  foreground: (name: string) => Op<readonly string[] | undefined, CoreError>;
  agent: (name: string) => Op<Agent | undefined, CoreError>;
  read: (name: string, lines?: number) => Op<string, CoreError>;
}
