import type * as ClientDocumentSnapshot from "../ClientDocumentSnapshot.ts";

/** @internal */
export const extraOf = (
  metadata: ClientDocumentSnapshot.SnapshotMetadata,
): { readonly metadata: ClientDocumentSnapshot.SnapshotMetadata } => ({
  metadata: { fromCache: metadata.fromCache, hasPendingWrites: metadata.hasPendingWrites },
});
