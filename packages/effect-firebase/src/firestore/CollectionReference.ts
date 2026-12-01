/**
 * Comparing and recognising typed references to collections.
 *
 * A {@link Collection.CollectionReference} is built from a collection
 * definition with {@link Collection.collection}. This module holds what works
 * on any such reference, whichever definition built it: a guard, an
 * `Equivalence` and an `Order`, as `DateTime` holds `DateTime.Equivalence` and
 * `DateTime.Order`.
 *
 * @example Sorting references to collections
 * ```ts
 * import { Array, Schema } from "effect";
 * import {
 *   Collection,
 *   CollectionReference,
 *   FirestoreModel,
 * } from "@visiolab/effect-firebase/firestore";
 *
 * class User extends FirestoreModel.Class<User>("User")({ name: Schema.String }) {}
 * class Post extends FirestoreModel.Class<Post>("Post")({ title: Schema.String }) {}
 *
 * const Users = Collection.make("users", User);
 * const Posts = Users.subcollection("posts", Post);
 *
 * const sorted = Array.sort(
 *   [Posts.collection(Users.id.make("bob")), Posts.collection(Users.id.make("alice"))],
 *   CollectionReference.Order,
 * ); // users/alice/posts, then users/bob/posts
 * ```
 *
 * @see {@link Collection} for defining collections and building references
 * @see {@link DocumentReference} for comparing references to documents
 *
 * @stability unstable
 * @since 0.4.0
 */
import type { Equivalence as equivalence, Order as order } from "effect";
import type * as Collection from "./Collection.ts";
import * as collection from "./internal/collection.ts";

/**
 * Checks whether a value is a {@link Collection.CollectionReference}.
 *
 * **When to use**
 *
 * Use to recognise a typed collection reference among unknown values. Use
 * {@link Collection.isCollection} for a collection definition itself.
 *
 * @example Recognising a reference
 * ```ts
 * import { Schema } from "effect";
 * import {
 *   Collection,
 *   CollectionReference,
 *   FirestoreModel,
 * } from "@visiolab/effect-firebase/firestore";
 *
 * class User extends FirestoreModel.Class<User>("User")({ name: Schema.String }) {}
 *
 * const Users = Collection.make("users", User);
 *
 * CollectionReference.isCollectionReference(Users.collection()); // true
 * CollectionReference.isCollectionReference(Users); // false
 * ```
 *
 * @see {@link Collection.isCollection} for a collection definition
 * @see {@link DocumentReference.isDocumentReference} for a reference to a document
 * @see {@link CollectionGroup.isCollectionGroup} for a Collection Group
 *
 * @stability unstable
 * @category guards
 * @since 0.1.0
 */
export const isCollectionReference: (
  u: unknown,
) => u is Collection.CollectionReference<Collection.Any> = collection.isCollectionReference;

/**
 * Checks whether two collection references have the same path, whichever
 * collection definitions built them.
 *
 * **When to use**
 *
 * Use to pass collection reference equality to a combinator that takes an
 * `Equivalence`, such as `Array.dedupeWith`. Use `Equal.equals` to also tell
 * apart references from different definitions.
 *
 * **Details**
 *
 * Two references with one path address one collection, so they are equivalent
 * even when separately built definitions made them. `Equal.equals` compares
 * the path and the definition, so the two are not `Equal`.
 *
 * Holds exactly when {@link Order} compares the references as 0.
 *
 * @example Dropping references to one collection
 * ```ts
 * import { Array, Schema } from "effect";
 * import {
 *   Collection,
 *   CollectionReference,
 *   FirestoreModel,
 * } from "@visiolab/effect-firebase/firestore";
 *
 * class User extends FirestoreModel.Class<User>("User")({ name: Schema.String }) {}
 * class Post extends FirestoreModel.Class<Post>("Post")({ title: Schema.String }) {}
 *
 * const Users = Collection.make("users", User);
 * const Posts = Users.subcollection("posts", Post);
 * const alice = Users.id.make("alice");
 *
 * const unique = Array.dedupeWith(
 *   [Posts.collection(alice), Posts.collection(alice)],
 *   CollectionReference.Equivalence,
 * ); // users/alice/posts
 * ```
 *
 * @see {@link Order} for sorting collection references the way Firestore does
 * @see {@link DocumentReference.Equivalence} for comparing document references by path
 * @see {@link DocumentPath.Equivalence} for comparing untyped document paths
 *
 * @stability unstable
 * @category instances
 * @since 0.4.0
 */
export const Equivalence: equivalence.Equivalence<Collection.CollectionReference<Collection.Any>> =
  collection.CollectionReferenceEquivalence;

/**
 * Orders collection references by path, segment by segment and each segment
 * by Unicode code point, as Firestore orders paths.
 *
 * **When to use**
 *
 * Use to sort collection references in memory. Do not sort by the `path`
 * string instead.
 *
 * **Details**
 *
 * Compares paths as {@link DocumentPath.Order} does, so `users/a/posts` sorts
 * before `users/a-b/posts`, where a string compare puts it after. The
 * collection definition plays no part, so references with one path compare as
 * 0 even when they are not `Equal`.
 *
 * Compares two references as 0 exactly when {@link Equivalence} holds.
 *
 * @example Sorting collection references
 * ```ts
 * import { Array, Schema } from "effect";
 * import {
 *   Collection,
 *   CollectionReference,
 *   FirestoreModel,
 * } from "@visiolab/effect-firebase/firestore";
 *
 * class User extends FirestoreModel.Class<User>("User")({ name: Schema.String }) {}
 * class Post extends FirestoreModel.Class<Post>("Post")({ title: Schema.String }) {}
 *
 * const Users = Collection.make("users", User);
 * const Posts = Users.subcollection("posts", Post);
 *
 * const sorted = Array.sort(
 *   [Posts.collection(Users.id.make("a-b")), Posts.collection(Users.id.make("a"))],
 *   CollectionReference.Order,
 * ); // users/a/posts, then users/a-b/posts
 * ```
 *
 * @see {@link Equivalence} for checking whether two references address the same collection
 * @see {@link DocumentReference.Order} for sorting document references
 * @see {@link DocumentPath.Order} for sorting untyped document paths
 *
 * @stability unstable
 * @category ordering
 * @since 0.4.0
 */
export const Order: order.Order<Collection.CollectionReference<Collection.Any>> =
  collection.CollectionReferenceOrder;
