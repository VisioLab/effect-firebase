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
  String,
} from "effect";
import type * as Collection from "../Collection.ts";
import type * as DocumentReference from "../DocumentReference.ts";
import type { CollectionImpl } from "./collection.ts";
import type { CollectionReferenceImpl } from "./collectionReference.ts";
import * as documentPath from "./documentPath.ts";

/** @internal */
export const TypeId = "~@visiolab/effect-firebase/firestore/DocumentReference";

/** @internal */
export const isDocumentReference = (
  u: unknown,
): u is DocumentReference.DocumentReference<Collection.Any> => Predicate.hasProperty(u, TypeId);

/**
 * The untyped shape behind {@link DocumentReference.DocumentReference}.
 *
 * @internal
 */
export interface DocumentReferenceImpl {
  readonly collection: CollectionImpl;
  readonly ancestors: ReadonlyArray<string>;
  readonly id: string;
  readonly path: string;
  readonly parent: CollectionReferenceImpl;
}

const Proto = {
  ...Inspectable.BaseProto,
  [TypeId]: TypeId,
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

/**
 * A document is always built from the collection holding it, which it keeps.
 *
 * @internal
 */
export const make = (parent: CollectionReferenceImpl, id: string): DocumentReferenceImpl =>
  Object.assign(Object.create(Proto) as typeof Proto, {
    collection: parent.collection,
    ancestors: parent.ancestors,
    id,
    path: `${parent.path}/${id}`,
    parent,
  });

/**
 * The same path, whichever definition built either reference. Collection
 * references compare the same way.
 *
 * @internal
 */
export const pathEquivalence = equivalence.mapInput(
  documentPath.pathEquivalence,
  (ref: { readonly path: string }) => ref.path,
);

/**
 * By path, in Firestore Order. Collection references sort the same way.
 *
 * @internal
 */
export const pathOrder = order.mapInput(
  documentPath.pathOrder,
  (ref: { readonly path: string }) => ref.path,
);

/** @internal */
export const Equivalence: equivalence.Equivalence<
  DocumentReference.DocumentReference<Collection.Any>
> = pathEquivalence;

/** @internal */
export const Order: order.Order<DocumentReference.DocumentReference<Collection.Any>> = pathOrder;

/** @internal */
export const fromPath = <C extends Collection.Any>(
  collection: C,
  path: string,
): Option.Option<DocumentReference.DocumentReference<C>> => {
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
 * against `collection`, such as by `collection.pathRegExp`.
 *
 * The ids are read out of the path and handed to the definition's own `doc`,
 * so this module never builds a collection reference itself.
 *
 * @internal
 */
export const fromPathUnchecked = <C extends Collection.Any>(
  collection: C,
  path: string,
): DocumentReference.DocumentReference<C> => {
  const self = collection as unknown as CollectionImpl;
  const parts = String.split(path, "/");
  const ancestors = pipe(
    parts,
    Array.initNonEmpty,
    Array.filter((_, i) => i % 2 === 1),
  );
  return self.doc(
    ...Array.append(ancestors, Array.lastNonEmpty(parts)),
  ) as unknown as DocumentReference.DocumentReference<C>;
};
