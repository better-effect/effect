export type Landing = { readonly resolved: unknown } | { readonly rejected: unknown };

export async function landing(pending: Promise<unknown>, onSettled?: () => void): Promise<Landing> {
  return await pending.then(
    (resolved): Landing => {
      onSettled?.();
      return { resolved };
    },
    (error: unknown): Landing => {
      onSettled?.();
      return { rejected: error };
    },
  );
}

export function rejectionOf(seen: Landing | undefined): unknown {
  return seen !== undefined && 'rejected' in seen ? seen.rejected : undefined;
}

export function resolutionOf(seen: Landing | undefined): unknown {
  return seen !== undefined && 'resolved' in seen ? seen.resolved : undefined;
}
