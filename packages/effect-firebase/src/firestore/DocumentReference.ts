/**
 * Typed references to documents.
 *
 * A {@link DocumentReference} is built from a collection definition with
 * {@link Collection.doc}, or from a path string with {@link fromPath}. This
 * module holds the type and what works on any such reference, whichever
 * collection it points into: a guard, an `Equivalence` and an `Order`, as
 * `DateTime` holds `DateTime.DateTime` with `DateTime.Equivalence` and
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
 * @see {@link CollectionReference} for typed references to collections
 * @see {@link DocumentPath} for an untyped reference to a document
 *
 * @stability unstable
 * @since 0.4.0
 */
import type {
  Equal,
  Equivalence as equivalence,
  Inspectable,
  Option,
  Order as order,
} from "effect";
import type * as Collection from "./Collection.ts";
import type * as CollectionReference from "./CollectionReference.ts";
import * as documentReference from "./internal/documentReference.ts";

const TypeId = documentReference.TypeId;

/**
 * A typed reference to one document in a collection.
 *
 * **Details**
 *
 * It knows the {@link Collection.Collection} it was built from, so reads
 * through it decode with that collection's model and writes encode with it.
 * Build one with {@link Collection.doc}, {@link CollectionReference.CollectionReference.doc} or
 * {@link fromPath}. Two references are `Equal` when they have the same path and
 * come from the same definition, so a `HashSet` or `HashMap` keeps references
 * from different definitions apart. {@link Equivalence} compares the path
 * alone.
 *
 * @see {@link Collection.Collection} for the definition it is built from
 * @see {@link CollectionReference.CollectionReference} for a reference to a collection
 * @see {@link CollectionGroup.DocumentReference} for a reference into any collection of a group
 * @see {@link DocumentPath.DocumentPath} for the untyped path a reference is stored as in a field
 * @see {@link Equivalence} for comparing references by path alone
 * @see {@link Order} for sorting references by path
 * @see {@link isDocumentReference} for checking that a value is one
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export interface DocumentReference<C extends Collection.Any>
  extends Inspectable.Inspectable, Equal.Equal {
  readonly [TypeId]: typeof TypeId;
  /** The definition of the collection holding it. */
  readonly collection: C;
  /** The ids that address its collection, from the root down. */
  readonly ancestors: Readonly<Collection.Ancestors<C>>;
  /** The document's own id. */
  readonly id: Collection.Id<C>;
  /** The full path, such as `users/alice/posts/hello`. */
  readonly path: string;
  /** A reference to the collection holding it. */
  readonly parent: CollectionReference.CollectionReference<C>;
}

/**
 * Checks whether a value is a {@link DocumentReference} into any collection.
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
export const isDocumentReference: (u: unknown) => u is DocumentReference<Collection.Any> =
  documentReference.isDocumentReference;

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
export const Equivalence: equivalence.Equivalence<DocumentReference<Collection.Any>> =
  documentReference.Equivalence;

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
export const Order: order.Order<DocumentReference<Collection.Any>> = documentReference.Order;

/**
 * References the document of `collection` at a path string, such as
 * `users/alice/posts/hello`, or returns `None` when the path is not in that
 * collection.
 *
 * **When to use**
 *
 * Use when a path arrives as a string, such as from a URL, a message or a
 * stored {@link DocumentPath.DocumentPath}, and you know which collection it
 * should be in. Use {@link Collection.doc} when you hold the typed ids.
 *
 * **Details**
 *
 * The path is checked against every segment the collection was defined with,
 * so a path into another collection returns `None`, even one with the same
 * last segment. Every id in the path must be non-empty.
 *
 * @example Parsing a path
 * ```ts
 * import { Collection, DocumentReference, FirestoreModel } from "@visiolab/effect-firebase/firestore";
 * import { Option, Schema } from "effect";
 *
 * class User extends FirestoreModel.Class<User>("User")({ name: Schema.String }) {}
 * class Post extends FirestoreModel.Class<Post>("Post")({ title: Schema.String }) {}
 *
 * const Users = Collection.make("users", User);
 * const UserPosts = Users.subcollection("posts", Post);
 *
 * Option.isSome(DocumentReference.fromPath(UserPosts, "users/alice/posts/hello")); // true
 * Option.isSome(DocumentReference.fromPath(UserPosts, "orgs/acme/posts/hello")); // false
 * ```
 *
 * @see {@link Collection.doc} for a reference built from typed ids
 * @see {@link CollectionReference.CollectionReference.doc} for a reference from a collection reference and the document's own id
 *
 * @stability unstable
 * @category constructors
 * @since 0.2.0
 */
export const fromPath: <C extends Collection.Any>(
  collection: C,
  path: string,
) => Option.Option<DocumentReference<C>> = documentReference.fromPath;
