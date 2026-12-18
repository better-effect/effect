export interface NavPage {
  readonly slug: string;
  readonly title: string;
  readonly source: string;
  readonly upstream: string;
  readonly disposition: string;
}

export interface NavSection {
  readonly id: string;
  readonly title: string;
  readonly pages: readonly NavPage[];
}

export interface NavFile {
  readonly guide: {
    readonly root: readonly NavPage[];
    readonly sections: readonly NavSection[];
  };
  readonly site: readonly NavPage[];
  readonly v3: readonly NavPage[];
  readonly blog: readonly NavPage[];
}

export type NavKind = keyof NavFile;

export interface NavOrder {
  readonly pin: {
    readonly repository: string;
    readonly commit: string;
    readonly effect: string;
  };
  readonly root: readonly string[];
  readonly sections: readonly { readonly id: string; readonly slugs: readonly string[] }[];
}
