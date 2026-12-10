export interface SiteCase {
  readonly rule: string;
  readonly messageId: string;
  readonly code: string;
  readonly options?: readonly unknown[];
  readonly filename?: string;
}
