export interface SiteCase {
  readonly rule: string;
  readonly messageId: string;
  readonly code: string;
  readonly options?: readonly unknown[];
  readonly filename?: string;
  readonly typed?: boolean;
}

export const keyOf = ({ rule, messageId }: SiteCase): string => `${rule}/${messageId}`;
