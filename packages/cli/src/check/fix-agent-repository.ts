export interface AgentRepository {
  readonly root: string;
  readonly prefix: string;
  readonly dependencies: readonly string[];
}
