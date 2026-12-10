/**
 * Untyped references to Firestore documents, independent of either SDK.
 *
 * Firestore stores a reference to a document as the document's path alone,
 * and each SDK reads it back as its own `DocumentReference` class. This module
 * owns a portable version of that value: the Firestore Value a reference is
 * written and read as.
 *
 * A `DocumentPath` does not know which collection it points into, or what the
 * document holds. A {@link DocumentReference.DocumentReference} does.
 *
 * @see {@link FirestoreSchema.DocumentPath} for storing an untyped reference in a document
 * @see {@link FirestoreSchema.DocumentReference} for storing a typed reference in a document
 *
 * @stability unstable
 * @since 0.2.0
 */
import type {
  Equal,
  Equivalence as equivalence,
  Inspectable,
  Option,
  Order as order,
  Pipeable,
} from "effect";
import * as documentPath from "./internal/documentPath.ts";

const TypeId = documentPath.TypeId;

/**
 * A reference to a document as Firestore stores it: the document's path, such
 * as `users/alice/posts/hello`.
 *
 * **When to use**
 *
 * Use for a reference whose target collection the model does not know, or
 * does not care about. Prefer {@link DocumentReference.DocumentReference}, through
 * {@link FirestoreSchema.DocumentReference}, when the field always points into
 * a known collection: it keeps the target's ids and model typed.
 *
 * **Details**
 *
 * Two are equal when their paths are, the same as {@link Equivalence}. Its
 * `toString` prints `DocumentPath(users/alice)`; `toJSON` keeps the path as a
 * field.
 *
 * @see {@link DocumentReference.DocumentReference} for a reference that knows its collection and model
 * @see {@link FirestoreSchema.DocumentPath} for the schema of this value
 *
 * @stability unstable
 * @category models
 * @since 0.2.0
 */
export interface DocumentPath extends Equal.Equal, Inspectable.Inspectable, Pipeable.Pipeable {
  readonly [TypeId]: typeof TypeId;
  /** The path of the document, from the root of the database. */
  readonly path: string;
}

/**
 * Checks whether `u` is a {@link DocumentPath} built by this module.
 *
 * An SDK's own `DocumentReference` is not one.
 *
 * @stability unstable
 * @category guards
 * @since 0.2.0
 */
export const isDocumentPath: (u: unknown) => u is DocumentPath = documentPath.isDocumentPath;

/**
 * Builds a reference to the document at `path`, or `None` when `path` does not
 * address a document.
 *
 * **When to use**
 *
 * Use when the path comes from outside the program and may be invalid.
 *
 * **Details**
 *
 * Returns `None` when `path` is empty, has an empty segment, or has an odd
 * number of segments and so ends in a collection.
 *
 * @example Building a reference from untrusted input
 * ```ts
 * import { DocumentPath } from "@visiolab/effect-firebase/firestore";
 *
 * DocumentPath.make("users/alice"); // Option.some(...)
 * DocumentPath.make("users"); // Option.none()
 * ```
 *
 * @see {@link makeUnsafe} for the same check throwing instead
 * @see {@link Collection.Collection} for typed references built from ids
 *
 * @stability unstable
 * @category constructors
 * @since 0.2.0
 */
export const make: (path: string) => Option.Option<DocumentPath> = documentPath.make;

/**
 * Builds a reference to the document at `path`, throwing when `path` does not
 * address a document.
 *
 * **When to use**
 *
 * Use for paths known to be valid, such as constants. Use {@link make} for
 * paths you have not checked.
 *
 * @example Building a reference
 * ```ts
 * import { DocumentPath } from "@visiolab/effect-firebase/firestore";
 *
 * const post = DocumentPath.makeUnsafe("users/alice/posts/hello");
 * ```
 *
 * @see {@link make} for the same check returning an `Option`
 *
 * @stability unstable
 * @category constructors
 * @since 0.2.0
 */
export const makeUnsafe: (path: string) => DocumentPath = documentPath.makeUnsafe;

/**
 * Checks whether two document paths address the same document.
 *
 * **When to use**
 *
 * Use to pass path equality to a combinator that takes an `Equivalence`, such
 * as `Array.dedupeWith`, `Stream.changesWith` or `Equivalence.mapInput`.
 *
 * **Details**
 *
 * Holds exactly when the two paths are the same string, which is when
 * {@link Order} compares them as 0, and gives the same answer as `Equal.equals`
 * on two document paths.
 *
 * @example Dropping repeated paths
 * ```ts
 * import { Array } from "effect";
 * import { DocumentPath } from "@visiolab/effect-firebase/firestore";
 *
 * const unique = Array.dedupeWith(
 *   [
 *     DocumentPath.makeUnsafe("users/alice"),
 *     DocumentPath.makeUnsafe("users/alice"),
 *     DocumentPath.makeUnsafe("users/bob"),
 *   ],
 *   DocumentPath.Equivalence,
 * ); // two paths
 * ```
 *
 * @see {@link Order} for sorting document paths the way Firestore does
 * @see {@link DocumentReference.Equivalence} for comparing typed references by path
 * @see {@link CollectionReference.Equivalence} for comparing collection references by path
 *
 * @stability unstable
 * @category instances
 * @since 0.4.0
 */
export const Equivalence: equivalence.Equivalence<DocumentPath> = documentPath.Equivalence;

/**
 * Orders document paths the way Firestore does: segment by segment, and each
 * segment by Unicode code point.
 *
 * **When to use**
 *
 * Use to sort document paths in memory so that they come out in the order
 * Firestore returns documents in. Do not sort by the `path` string instead.
 *
 * **Details**
 *
 * This is the Firestore Order of document paths, the order a query with no
 * order of its own returns documents in. Comparing code points is comparing
 * UTF-8 bytes, the way Firestore stores strings.
 *
 * Comparing the `path` strings gets this wrong twice. It compares the whole
 * path, so `a-b/x` sorts before `a/x`, because `-` sorts before `/`; here the
 * segment `a` sorts before `a-b`. And it compares UTF-16 code units, so a
 * character beyond U+FFFF sorts before U+FFFF; here it sorts after.
 *
 * Compares two paths as 0 exactly when {@link Equivalence} holds.
 *
 * @example Sorting paths the way Firestore does
 * ```ts
 * import { Array } from "effect";
 * import { DocumentPath } from "@visiolab/effect-firebase/firestore";
 *
 * const sorted = Array.sort(
 *   [DocumentPath.makeUnsafe("teams/a-b"), DocumentPath.makeUnsafe("teams/a/members/x")],
 *   DocumentPath.Order,
 * ); // teams/a/members/x, then teams/a-b
 * ```
 *
 * @see {@link Equivalence} for checking whether two paths address the same document
 * @see {@link DocumentReference.Order} for sorting typed references by path
 * @see {@link CollectionReference.Order} for sorting collection references by path
 *
 * @stability unstable
 * @category ordering
 * @since 0.4.0
 */
export const Order: order.Order<DocumentPath> = documentPath.Order;
