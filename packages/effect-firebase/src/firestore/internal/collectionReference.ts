import {
  Array,
  Equal,
  Equivalence as equivalence,
  Hash,
  Inspectable,
  Order as order,
  pipe,
  Predicate,
} from "effect";
import type * as Collection from "../Collection.ts";
import type * as CollectionReference from "../CollectionReference.ts";
import type { CollectionImpl } from "./collection.ts";
import * as documentPath from "./documentPath.ts";
import * as documentReference from "./documentReference.ts";

/** @internal */
export const TypeId = "~@visiolab/effect-firebase/firestore/CollectionReference";

/** @internal */
export const isCollectionReference = (
  u: unknown,
): u is CollectionReference.CollectionReference<Collection.Any> => Predicate.hasProperty(u, TypeId);

/**
 * The untyped shape behind {@link CollectionReference.CollectionReference}.
 *
 * @internal
 */
export interface CollectionReferenceImpl {
  readonly collection: CollectionImpl;
  readonly ancestors: ReadonlyArray<string>;
  readonly id: string;
  readonly path: string;
  doc(id: string): documentReference.DocumentReferenceImpl;
}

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

const Proto = {
  ...Inspectable.BaseProto,
  [TypeId]: TypeId,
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
  doc(this: CollectionReferenceImpl, id: string): documentReference.DocumentReferenceImpl {
    return documentReference.make(this, id);
  },
};

/** @internal */
export const make = (
  collection: CollectionImpl,
  ancestors: ReadonlyArray<string>,
): CollectionReferenceImpl =>
  Object.assign(Object.create(Proto) as typeof Proto, {
    collection,
    ancestors,
    id: collection.segment,
    path: joinPath(collection.path, ancestors),
  });

/**
 * The same path, whichever definition built either reference.
 *
 * @internal
 */
export const Equivalence: equivalence.Equivalence<
  CollectionReference.CollectionReference<Collection.Any>
> = equivalence.mapInput(documentPath.pathEquivalence, (ref) => ref.path);

/**
 * By path, in Firestore Order.
 *
 * @internal
 */
export const Order: order.Order<CollectionReference.CollectionReference<Collection.Any>> =
  order.mapInput(documentPath.pathOrder, (ref) => ref.path);
