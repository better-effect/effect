export type GithubClient = 'gh' | 'http';
export type ItemReads = 'rest' | 'graphql';
export type QuestionScan = 'updated' | 'created';

export interface GithubAppConfig {
  readonly appId: number;
  readonly installationId: number;
  readonly privateKeyFile?: string;
  readonly privateKeyEnv?: string;
}

export type ActsFor = Readonly<Record<string, string>>;

export interface GithubConfig {
  readonly host?: string;
  readonly user?: string;
  readonly tokenEnv?: string;
  readonly client?: GithubClient;
  readonly writes?: GithubClient;
  readonly itemReads?: ItemReads;
  readonly questionScan?: QuestionScan;
  readonly app?: GithubAppConfig;
  readonly actsFor?: ActsFor;
}
