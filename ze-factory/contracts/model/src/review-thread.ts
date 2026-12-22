export interface ThreadComment {
  readonly author: string;
  readonly body: string;
  readonly createdAt: string;
}
export interface ReviewThread {
  readonly id: string;
  readonly isResolved: boolean;
  readonly path: string;
  readonly first: ThreadComment;
  readonly recent: readonly ThreadComment[];
}
export interface BodyEdit {
  readonly editedAt: string;
  readonly text: string;
}
export interface BodyHistory {
  readonly totalCount: number;
  readonly edits: readonly BodyEdit[];
}
