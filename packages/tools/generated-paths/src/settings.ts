export interface ToolConfig {
  readonly file: string;
  readonly key: string;
}

export interface GeneratedPathsSettings {
  readonly attributesFile: string;
  readonly formatterConfig: string;
  readonly toolConfigs: readonly ToolConfig[];
  readonly manifest: string;
  readonly workspaceConfig: string;
  readonly projects: readonly string[];
  readonly projectFolders: readonly string[];
  readonly ciFiles: readonly string[];
  readonly writeCommand: string;
}
