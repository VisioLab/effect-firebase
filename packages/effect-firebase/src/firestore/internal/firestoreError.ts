import { Schema } from "effect";

/** @internal */
export class FirestoreError extends Schema.TaggedError<
  FirestoreError,
  { readonly brand: unique symbol }
>()("FirestoreError", {
  message: Schema.String,
  code: Schema.optional(Schema.String),
  cause: Schema.optional(Schema.Defect()),
}) {}

/** @internal */
export class UndefinedCollectionError extends Schema.TaggedError<
  UndefinedCollectionError,
  { readonly brand: unique symbol }
>()("UndefinedCollectionError", {
  path: Schema.String,
  collectionId: Schema.String,
}) {}
