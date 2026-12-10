import { Array, Inspectable, pipe, Predicate, RegExp as RegExp_, Schema, String } from "effect";
import type * as Collection from "../Collection.ts";
import type * as FirestoreModel from "../FirestoreModel.ts";
import * as collectionReference from "./collectionReference.ts";
import * as documentReference from "./documentReference.ts";
import * as documentSnapshot from "./documentSnapshot.ts";

/** @internal */
export const CollectionTypeId = "~@visiolab/effect-firebase/firestore/Collection";

/** @internal */
export const isCollection = (u: unknown): u is Collection.Any =>
  Predicate.hasProperty(u, CollectionTypeId);

const encoder = new TextEncoder();

/** Rejects the segments Firestore cannot address, before they reach a path. */
const validateSegment = (segment: string): void => {
  const reject = (reason: string): never => {
    throw new Error(`Invalid Firestore collection id "${segment}": ${reason}`);
  };
  if (segment.length === 0) reject("it must not be empty");
  if (pipe(segment, String.includes("/"))) reject('it must not contain "/"');
  if (segment === "." || segment === "..") reject('it must not be "." or ".."');
  if (/^__.*__$/.test(segment)) reject('it must not match "__.*__"');
  if (encoder.encode(segment).length > 1500) reject("it must be at most 1500 bytes");
};

/**
 * Brands an id schema with the path addressing it.
 *
 * The path is only known at runtime, and `Schema.brand` rejects an open `string`
 * key. Narrowing the key to a placeholder literal keeps the real path on the
 * annotation: the static brand is erased where `makeCollection` takes the schema
 * as `Schema.Top`, and the public id types are built above it.
 */
const brandId = (path: ReadonlyArray<string>) =>
  Schema.String.pipe(Schema.brand(Array.join(path, "/") as "~firestore/collection-path"));

/**
 * The untyped shape behind {@link Collection.Collection}.
 *
 * Everything works on plain segments and ids. The public types are what make a
 * path only buildable out of the ids that address it, so the runtime has no
 * work left to do beyond joining strings.
 *
 * @internal
 */
export interface CollectionImpl {
  readonly path: Array.NonEmptyReadonlyArray<string>;
  readonly segment: string;
  readonly schema: FirestoreModel.Any;
  readonly id: Schema.Top;
  contains(value: unknown): boolean;
  subcollection(segment: string, schema: FirestoreModel.Any): CollectionImpl;
  collection(...ancestors: ReadonlyArray<string>): collectionReference.CollectionReferenceImpl;
  doc(...ids: Array.NonEmptyReadonlyArray<string>): documentReference.DocumentReferenceImpl;
}

const CollectionProto = {
  ...Inspectable.BaseProto,
  [CollectionTypeId]: CollectionTypeId,
  toJSON(this: CollectionImpl) {
    return { _id: "Collection", path: Array.join(this.path, "/") };
  },
  subcollection(this: CollectionImpl, segment: string, schema: FirestoreModel.Any): CollectionImpl {
    validateSegment(segment);
    const path = Array.append(this.path, segment);
    return makeCollection(path, schema, brandId(path));
  },
  collection(
    this: CollectionImpl,
    ...ancestors: ReadonlyArray<string>
  ): collectionReference.CollectionReferenceImpl {
    return collectionReference.make(this, ancestors);
  },
  doc(
    this: CollectionImpl,
    ...ids: Array.NonEmptyReadonlyArray<string>
  ): documentReference.DocumentReferenceImpl {
    return this.collection(...Array.initNonEmpty(ids)).doc(Array.lastNonEmpty(ids));
  },
};

/**
 * The target is asserted as the prototype rather than as the finished shape, so
 * that the result type is inferred from the fields below. The return annotation
 * then catches a field that is missing, misspelled or of the wrong type -
 * asserting the finished shape up front would check none of the three.
 */
const makeCollection = (
  path: Array.NonEmptyReadonlyArray<string>,
  schema: FirestoreModel.Any,
  id: Schema.Top,
): CollectionImpl => {
  const self: CollectionImpl = Object.assign(
    Object.create(CollectionProto) as typeof CollectionProto,
    {
      path,
      segment: Array.lastNonEmpty(path),
      schema,
      id,
      // An own closure rather than a method on the prototype, so that it can be
      // passed on unbound, as in `docs.filter(Posts.contains)`. The definition
      // is compared by reference, as references compare theirs in `Equal`.
      contains: (value: unknown): boolean =>
        documentReference.isDocumentReference(value)
          ? value.collection === self
          : documentSnapshot.isDocumentSnapshot(value) && value.ref.collection === self,
    },
  );
  return self;
};

/** @internal */
export const make = <const Segment extends string, S extends FirestoreModel.Any>(
  segment: Segment,
  schema: S,
): Collection.Collection<readonly [readonly [Segment, S]]> => {
  validateSegment(segment);
  const path = Array.of(segment);
  return makeCollection(path, schema, brandId(path)) as unknown as Collection.Collection<
    readonly [readonly [Segment, S]]
  >;
};

/**
 * The path a document in `collection` is found at, with `{id}` standing in for
 * each id: `users/{id}/posts/{id}`.
 *
 * @internal
 */
export const pattern = (collection: Collection.Any): string =>
  pipe(
    (collection as unknown as CollectionImpl).path,
    Array.map((segment) => `${segment}/{id}`),
    Array.join("/"),
  );

/**
 * Matches the path of a document in `collection`, as `documentReference.fromPath`
 * reads it: each segment literally, each id non-empty.
 *
 * Effect's `RegExp.escape` rather than the native one, which only exists from
 * Node 24; its escapes are valid under the `u` flag, which `Schema.isPattern`
 * needs to export the regex to JSON Schema.
 *
 * @internal
 */
export const pathRegExp = (collection: Collection.Any): RegExp => {
  const segments = (collection as unknown as CollectionImpl).path;
  return new RegExp(
    `^${pipe(
      segments,
      Array.map((segment) => `${RegExp_.escape(segment)}/[^/]+`),
      Array.join("/"),
    )}$`,
    "u",
  );
};
