import {
  Array,
  Equal,
  Equivalence as equivalence,
  Hash,
  Inspectable,
  Option,
  Order as order,
  pipe,
  Predicate,
  RegExp as RegExp_,
  Schema,
  String,
} from "effect";
import type * as Collection from "../Collection.ts";
import type * as FirestoreModel from "../FirestoreModel.ts";
import * as documentPath from "./documentPath.ts";
import * as documentSnapshot from "./documentSnapshot.ts";

/** @internal */
export const CollectionTypeId = "~@visiolab/effect-firebase/firestore/Collection";

/** @internal */
export const CollectionReferenceTypeId = "~@visiolab/effect-firebase/firestore/CollectionReference";

/** @internal */
export const DocumentReferenceTypeId = "~@visiolab/effect-firebase/firestore/DocumentReference";

/** @internal */
export const isCollection = (u: unknown): u is Collection.Any =>
  Predicate.hasProperty(u, CollectionTypeId);

/** @internal */
export const isCollectionReference = (
  u: unknown,
): u is Collection.CollectionReference<Collection.Any> =>
  Predicate.hasProperty(u, CollectionReferenceTypeId);

/** @internal */
export const isDocumentReference = (
  u: unknown,
): u is Collection.DocumentReference<Collection.Any> =>
  Predicate.hasProperty(u, DocumentReferenceTypeId);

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

/** Interleaves the segments with the ids addressing them: `a/1/b/2/c`. */
const joinPath = (
  segments: Array.NonEmptyReadonlyArray<string>,
  ancestors: ReadonlyArray<string>,
): string =>
  Array.headNonEmpty(segments) +
  pipe(
    Array.zipWith(ancestors, Array.tailNonEmpty(segments), (id, segment) => `/${id}/${segment}`),
    Array.join(""),
  );

/**
 * The untyped shapes behind the exported ones.
 *
 * Everything below works on plain segments and ids. The public types are what
 * make a path only buildable out of the ids that address it, so the runtime has
 * no work left to do beyond joining strings.
 */
interface CollectionImpl {
  readonly path: Array.NonEmptyReadonlyArray<string>;
  readonly segment: string;
  readonly schema: FirestoreModel.Any;
  readonly id: Schema.Top;
  contains(value: unknown): boolean;
  subcollection(segment: string, schema: FirestoreModel.Any): CollectionImpl;
  collection(...ancestors: ReadonlyArray<string>): CollectionReferenceImpl;
  doc(...ids: Array.NonEmptyReadonlyArray<string>): DocumentReferenceImpl;
}

interface CollectionReferenceImpl {
  readonly collection: CollectionImpl;
  readonly ancestors: ReadonlyArray<string>;
  readonly id: string;
  readonly path: string;
  doc(id: string): DocumentReferenceImpl;
}

interface DocumentReferenceImpl {
  readonly collection: CollectionImpl;
  readonly ancestors: ReadonlyArray<string>;
  readonly id: string;
  readonly path: string;
  readonly parent: CollectionReferenceImpl;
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
  collection(this: CollectionImpl, ...ancestors: ReadonlyArray<string>): CollectionReferenceImpl {
    return makeCollectionReference(this, ancestors);
  },
  doc(this: CollectionImpl, ...ids: Array.NonEmptyReadonlyArray<string>): DocumentReferenceImpl {
    const parent = makeCollectionReference(this, Array.initNonEmpty(ids));
    return makeDocumentReference(parent, Array.lastNonEmpty(ids));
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
        isDocumentReference(value)
          ? value.collection === self
          : documentSnapshot.isDocumentSnapshot(value) && value.ref.collection === self,
    },
  );
  return self;
};

const CollectionReferenceProto = {
  ...Inspectable.BaseProto,
  [CollectionReferenceTypeId]: CollectionReferenceTypeId,
  toJSON(this: CollectionReferenceImpl) {
    return { _id: "CollectionReference", path: this.path };
  },
  // The definition is compared by reference: it is written once and named, and
  // `Equal.equals` would otherwise walk the whole schema behind it.
  [Equal.symbol](this: CollectionReferenceImpl, that: unknown): boolean {
    return (
      isCollectionReference(that) && this.path === that.path && this.collection === that.collection
    );
  },
  [Hash.symbol](this: CollectionReferenceImpl): number {
    return Hash.combine(Hash.string(this.path), Hash.random(this.collection));
  },
  doc(this: CollectionReferenceImpl, id: string): DocumentReferenceImpl {
    return makeDocumentReference(this, id);
  },
};

const makeCollectionReference = (
  collection: CollectionImpl,
  ancestors: ReadonlyArray<string>,
): CollectionReferenceImpl =>
  Object.assign(Object.create(CollectionReferenceProto) as typeof CollectionReferenceProto, {
    collection,
    ancestors,
    id: collection.segment,
    path: joinPath(collection.path, ancestors),
  });

const DocumentReferenceProto = {
  ...Inspectable.BaseProto,
  [DocumentReferenceTypeId]: DocumentReferenceTypeId,
  toJSON(this: DocumentReferenceImpl) {
    return { _id: "DocumentReference", path: this.path };
  },
  // The definition is compared by reference: it is written once and named, and
  // `Equal.equals` would otherwise walk the whole schema behind it.
  [Equal.symbol](this: DocumentReferenceImpl, that: unknown): boolean {
    return (
      isDocumentReference(that) && this.path === that.path && this.collection === that.collection
    );
  },
  [Hash.symbol](this: DocumentReferenceImpl): number {
    return Hash.combine(Hash.string(this.path), Hash.random(this.collection));
  },
};

/** A document is always built from the collection holding it, which it keeps. */
const makeDocumentReference = (
  parent: CollectionReferenceImpl,
  id: string,
): DocumentReferenceImpl =>
  Object.assign(Object.create(DocumentReferenceProto) as typeof DocumentReferenceProto, {
    collection: parent.collection,
    ancestors: parent.ancestors,
    id,
    path: `${parent.path}/${id}`,
    parent,
  });

/**
 * The same path, whichever definition built either reference. Two paths that
 * compare as 0 under `documentPath.Order` are the same string.
 */
const pathEquivalence = equivalence.mapInput(
  equivalence.String,
  (ref: { readonly path: string }) => ref.path,
);

/**
 * By path, in Firestore Order. A collection path has an odd number of
 * segments, which `documentPath.Order` splits and compares all the same.
 */
const pathOrder = order.mapInput(documentPath.Order, (ref: { readonly path: string }) =>
  documentPath.makeUnchecked(ref.path),
);

/** @internal */
export const DocumentReferenceEquivalence: equivalence.Equivalence<
  Collection.DocumentReference<Collection.Any>
> = pathEquivalence;

/** @internal */
export const DocumentReferenceOrder: order.Order<Collection.DocumentReference<Collection.Any>> =
  pathOrder;

/** @internal */
export const CollectionReferenceEquivalence: equivalence.Equivalence<
  Collection.CollectionReference<Collection.Any>
> = pathEquivalence;

/** @internal */
export const CollectionReferenceOrder: order.Order<Collection.CollectionReference<Collection.Any>> =
  pathOrder;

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

/** @internal */
export const fromPath = <C extends Collection.Any>(
  collection: C,
  path: string,
): Option.Option<Collection.DocumentReference<C>> => {
  const self = collection as unknown as CollectionImpl;
  const parts = String.split(path, "/");
  if (parts.length !== self.path.length * 2) return Option.none();
  for (let i = 0; i < self.path.length; i++) {
    if (parts[2 * i] !== self.path[i] || parts[2 * i + 1] === "") return Option.none();
  }
  return Option.some(fromPathUnchecked(collection, path));
};

/**
 * Builds the reference without checking `path`, for one already matched
 * against `collection`, such as by {@link pathRegExp}.
 *
 * @internal
 */
export const fromPathUnchecked = <C extends Collection.Any>(
  collection: C,
  path: string,
): Collection.DocumentReference<C> => {
  const self = collection as unknown as CollectionImpl;
  const parts = String.split(path, "/");
  const parent = makeCollectionReference(
    self,
    pipe(
      parts,
      Array.initNonEmpty,
      Array.filter((_, i) => i % 2 === 1),
    ),
  );
  return makeDocumentReference(
    parent,
    Array.lastNonEmpty(parts),
  ) as unknown as Collection.DocumentReference<C>;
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
 * Matches the path of a document in `collection`, as {@link fromPath} reads
 * it: each segment literally, each id non-empty.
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
