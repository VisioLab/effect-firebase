/**
 * Comparing and recognising typed references to documents.
 *
 * A {@link Collection.DocumentReference} is built from a collection definition
 * with {@link Collection.doc}. This module holds what works on any such
 * reference, whichever collection it points into: a guard, an `Equivalence`
 * and an `Order`, as `DateTime` holds `DateTime.Equivalence` and
 * `DateTime.Order`.
 *
 * @example Sorting and deduplicating references
 * ```ts
 * import { Array, Schema } from "effect";
 * import {
 *   Collection,
 *   DocumentReference,
 *   FirestoreModel,
 * } from "@visiolab/effect-firebase/firestore";
 *
 * class User extends FirestoreModel.Class<User>("User")({ name: Schema.String }) {}
 *
 * const Users = Collection.make("users", User);
 * const alice = Users.doc(Users.id.make("alice"));
 * const bob = Users.doc(Users.id.make("bob"));
 *
 * const unique = Array.dedupeWith([bob, alice, bob], DocumentReference.Equivalence);
 * const sorted = Array.sort(unique, DocumentReference.Order); // users/alice, then users/bob
 * ```
 *
 * @see {@link Collection} for defining collections and building references
 * @see {@link CollectionReference} for comparing references to collections
 * @see {@link DocumentPath} for an untyped reference to a document
 *
 * @stability unstable
 * @since 0.4.0
 */
import type { Equivalence as equivalence, Order as order } from "effect";
import type * as Collection from "./Collection.ts";
import * as collection from "./internal/collection.ts";

/**
 * Checks whether a value is a {@link Collection.DocumentReference} into any
 * collection.
 *
 * **When to use**
 *
 * Use to recognise a typed document reference among unknown values. Use
 * {@link Collection.contains} to also check, and narrow to, the collection it
 * points into.
 *
 * @example Recognising a reference
 * ```ts
 * import { Schema } from "effect";
 * import {
 *   Collection,
 *   DocumentReference,
 *   FirestoreModel,
 * } from "@visiolab/effect-firebase/firestore";
 *
 * class User extends FirestoreModel.Class<User>("User")({ name: Schema.String }) {}
 *
 * const Users = Collection.make("users", User);
 *
 * DocumentReference.isDocumentReference(Users.doc(Users.id.make("alice"))); // true
 * DocumentReference.isDocumentReference("users/alice"); // false
 * ```
 *
 * @see {@link Collection.contains} for checking that a reference belongs to one collection, with narrowing
 * @see {@link CollectionReference.isCollectionReference} for a reference to a collection
 * @see {@link DocumentPath.isDocumentPath} for the untyped path stored in a field
 *
 * @stability unstable
 * @category guards
 * @since 0.1.0
 */
export const isDocumentReference: (
  u: unknown,
) => u is Collection.DocumentReference<Collection.Any> = collection.isDocumentReference;

/**
 * Checks whether two document references have the same path, whichever
 * collection definitions built them.
 *
 * **When to use**
 *
 * Use to pass reference equality to a combinator that takes an `Equivalence`,
 * such as `Array.dedupeWith`, `Stream.changesWith` or `Equivalence.mapInput`.
 * Use `Equal.equals` to also tell apart references from different definitions.
 *
 * **Details**
 *
 * Two references with one path address one document, so they are equivalent
 * even when separately built definitions made them. `Equal.equals` compares
 * the path and the definition, so the two are not `Equal`.
 *
 * Holds exactly when {@link Order} compares the references as 0.
 *
 * @example Dropping references to one document
 * ```ts
 * import { Array, Schema } from "effect";
 * import {
 *   Collection,
 *   DocumentReference,
 *   FirestoreModel,
 * } from "@visiolab/effect-firebase/firestore";
 *
 * class User extends FirestoreModel.Class<User>("User")({ name: Schema.String }) {}
 *
 * const Users = Collection.make("users", User);
 * const alice = Users.id.make("alice");
 *
 * const unique = Array.dedupeWith(
 *   [Users.doc(alice), Users.doc(alice), Users.doc(Users.id.make("bob"))],
 *   DocumentReference.Equivalence,
 * ); // users/alice, then users/bob
 * ```
 *
 * @see {@link Order} for sorting document references the way Firestore does
 * @see {@link CollectionReference.Equivalence} for comparing collection references by path
 * @see {@link DocumentPath.Equivalence} for comparing untyped document paths
 *
 * @stability unstable
 * @category instances
 * @since 0.4.0
 */
export const Equivalence: equivalence.Equivalence<Collection.DocumentReference<Collection.Any>> =
  collection.DocumentReferenceEquivalence;

/**
 * Orders document references by path, the way Firestore orders document paths.
 *
 * **When to use**
 *
 * Use to sort document references in memory so that they come out in the
 * order Firestore returns documents in. Do not sort by the `path` string
 * instead.
 *
 * **Details**
 *
 * Sorts references as {@link DocumentPath.Order} sorts their paths: segment by
 * segment, and each segment by Unicode code point. The collection definition
 * plays no part, so references with one path compare as 0 even when they are
 * not `Equal`.
 *
 * Compares two references as 0 exactly when {@link Equivalence} holds.
 *
 * @example Sorting references the way Firestore does
 * ```ts
 * import { Array, Schema } from "effect";
 * import {
 *   Collection,
 *   DocumentReference,
 *   FirestoreModel,
 * } from "@visiolab/effect-firebase/firestore";
 *
 * class User extends FirestoreModel.Class<User>("User")({ name: Schema.String }) {}
 *
 * const Users = Collection.make("users", User);
 *
 * const sorted = Array.sort(
 *   [Users.doc(Users.id.make("a-b")), Users.doc(Users.id.make("a"))],
 *   DocumentReference.Order,
 * ); // users/a, then users/a-b
 * ```
 *
 * @see {@link Equivalence} for checking whether two references address the same document
 * @see {@link CollectionReference.Order} for sorting collection references
 * @see {@link DocumentPath.Order} for sorting untyped document paths
 *
 * @stability unstable
 * @category ordering
 * @since 0.4.0
 */
export const Order: order.Order<Collection.DocumentReference<Collection.Any>> =
  collection.DocumentReferenceOrder;
