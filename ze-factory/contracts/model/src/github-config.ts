export type GithubClient = 'gh' | 'http';

export interface GithubConfig {
  readonly host?: string;
  readonly user?: string;
  readonly tokenEnv?: string;
  readonly client?: GithubClient;
}
