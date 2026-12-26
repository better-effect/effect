import type { Op, TimeoutLimitError } from '@better-effect/kernel';
import type { CoreError, AgentStatus, Command, TerminalPlace } from '@better-effect/zf-model';
import type { Exec } from '@better-effect/zf-ports';
import type { ProgramLookup } from './host-vocabulary.ts';

export interface Agent {
  readonly name: string;
  readonly address: string;
  readonly kind: string;
  readonly status: AgentStatus;
  readonly turn: number;
}
export interface HostTerminal {
  readonly name: string;
  readonly address: string;
  readonly ours: boolean;
  readonly slot: string | undefined;
  readonly placement: string | undefined;
  readonly agent: Agent | undefined;
  readonly foreground?: readonly string[];
  readonly labels?: Readonly<Record<string, string>>;
  readonly ended?: string;
}
export interface HostOpen {
  readonly name: string;
  readonly cwd: string;
  readonly shell: string;
  readonly where: string;
  readonly placement?: string | undefined;
}
export interface HostGap {
  readonly summary: string;
  readonly lines: readonly string[];
}
export interface SessionHost {
  readonly name: string;
  readonly workerRules: readonly string[];
  version: () => Op<string, CoreError>;
  answers: () => Op<boolean, CoreError>;
  instanceID: () => Op<string | undefined, CoreError>;
  gaps: () => Op<readonly HostGap[], CoreError | TimeoutLimitError>;
  terminals: () => Op<readonly HostTerminal[], CoreError>;
  open: (input: HostOpen) => Op<TerminalPlace, CoreError>;
  terminalLabels: (terminal: string) => Op<Readonly<Record<string, string>>, CoreError>;
  label: (name: string, labels: Readonly<Record<string, string>>) => Op<void, CoreError>;
  place: (name: string, placement: string) => Op<void, CoreError>;
  placementOf: (terminal: string) => Op<string | undefined, CoreError>;
  send: (name: string, text: string) => Op<void, CoreError>;
  keys: (name: string, keys: readonly string[]) => Op<void, CoreError>;
  foreground: (name: string) => Op<readonly string[] | undefined, CoreError>;
  agent: (name: string) => Op<Agent | undefined, CoreError>;
  read: (name: string, lines?: number) => Op<string, CoreError>;
}

export interface HostVariables {
  readonly command: string;
  readonly placement: string;
  readonly terminal: string;
}
export interface HostTexts {
  readonly notInstalled: string;
  readonly installFix: string;
  readonly startFix: string;
  readonly decodeFix: string;
  readonly placementLine: (placement: string | undefined) => string;
}
export interface SessionHostProfile {
  readonly id: string;
  readonly displayName: string;
  readonly testedVersion: string;
  readonly defaultCommand: Command;
  readonly variables: HostVariables;
  readonly texts: HostTexts;
}
export interface HostConnectInput {
  readonly command: Command;
  readonly exec: Exec;
  readonly harnessOf: ProgramLookup;
  readonly instance: string;
  readonly timeout?: number;
}
export interface SessionHostPlugin extends SessionHostProfile {
  readonly connect: (input: HostConnectInput) => SessionHost;
}
