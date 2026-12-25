export interface NavPage {
  readonly slug: string;
  readonly title: string;
}

export interface NavSection {
  readonly id: string;
  readonly title: string;
  readonly pages: readonly NavPage[];
}

export interface NavFile {
  readonly guide: NavGuide;
  readonly site: readonly NavPage[];
  readonly v3: readonly NavPage[];
  readonly blog: readonly NavPage[];
}

export interface NavGuide {
  readonly root: readonly NavPage[];
  readonly sections: readonly NavSection[];
}

export type NavKind = keyof NavFile;

export interface SourcePage extends NavPage {
  readonly source: string;
}

export interface NavPaths {
  readonly bundles: string;
  readonly site: string;
}

export interface NavOrder {
  readonly pin: {
    readonly repository: string;
    readonly commit: string;
    readonly effect: string;
  };
  readonly root: readonly string[];
  readonly sections: readonly { readonly id: string; readonly slugs: readonly string[] }[];
}
