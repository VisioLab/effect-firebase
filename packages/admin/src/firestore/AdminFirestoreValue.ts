/**
 * Maps between Firestore Values, the portable values a model encodes to, and
 * the values the Admin SDK reads and writes.
 *
 * {@link AdminFirestore} applies it on every read and write. Use it directly to
 * read or write a model through the Admin SDK itself, such as through
 * {@link AdminFirestore.instance}.
 *
 * @example Writing a model through the Admin SDK
 * ```ts
 * import { Schema } from "effect";
 * import { FirestoreModel, FirestoreValue } from "@visiolab/effect-firebase/firestore";
 * import { AdminFirestoreValue } from "@visiolab/effect-firebase-admin/firestore";
 * import { type DocumentData, getFirestore } from "firebase-admin/firestore";
 *
 * class Post extends FirestoreModel.Class<Post>("Post")({
 *   title: Schema.String,
 * }) {}
 *
 * const firestore = getFirestore();
 * const encoded = Schema.encodeSync(FirestoreValue.toCodecFirestore(Post.create))({
 *   title: "Hello",
 * });
 * await firestore
 *   .doc("posts/hello")
 *   .set(AdminFirestoreValue.toAdmin(encoded, firestore) as DocumentData);
 * ```
 *
 * @see {@link ClientFirestoreValue} for the client SDK's mapping
 *
 * @stability unstable
 * @since 0.2.0
 */
import type { Result } from "effect";
import type * as Collection from "@visiolab/effect-firebase/firestore/Collection";
import type * as DocumentSnapshot from "@visiolab/effect-firebase/firestore/DocumentSnapshot";
import type { FirestoreError } from "@visiolab/effect-firebase/firestore/Firestore";
import type { FirestoreValue } from "@visiolab/effect-firebase/firestore/FirestoreValue";
import type { DocumentData, Firestore, FirestoreDataConverter } from "firebase-admin/firestore";
import * as internal from "./internal/firestoreValue.ts";

/**
 * Turns a Firestore Value into the value the Admin SDK writes into
 * `firestore`.
 *
 * **When to use**
 *
 * Use to write what a model encodes to through the Admin SDK itself.
 *
 * **Details**
 *
 * The portable `Timestamp`, `GeoPoint`, bytes and sentinels become the Admin
 * SDK's own. A `DocumentPath` becomes `firestore.doc(path)`, so it points into
 * that database. Map keys are kept as they are, so the dotted field paths of an
 * update stay field paths.
 *
 * It throws for anything that is not a Firestore Value, such as one of the
 * Admin SDK's own values or a class instance cast past the type. What
 * {@link FirestoreValue.toCodecFirestore} encodes is always a Firestore Value.
 *
 * @see {@link fromAdmin} for the other direction
 * @see {@link toConverter} for an SDK converter that encodes and maps on every write
 *
 * @stability unstable
 * @category conversions
 * @since 0.2.0
 */
export const toAdmin: (value: FirestoreValue, firestore: Firestore) => unknown = internal.toAdmin;

/**
 * Turns a value the Admin SDK read into a Firestore Value.
 *
 * **When to use**
 *
 * Use to decode what the Admin SDK itself read through a model, with
 * {@link FirestoreValue.toCodecFirestore}.
 *
 * **Details**
 *
 * The Admin SDK's `Timestamp`, `GeoPoint`, bytes and sentinels become their
 * portable forms. A `DocumentReference` becomes the `DocumentPath` it points
 * at, since Firestore stores nothing else of it;
 * {@link FirestoreSchema.DocumentReference} reads that back into the collection
 * it names.
 *
 * Fails with a {@link Firestore.FirestoreError} naming the field for a value
 * that is not a Firestore Value, such as a vector.
 *
 * @see {@link toAdmin} for the other direction
 * @see {@link toConverter} for an SDK converter that maps and decodes on every read
 *
 * @stability unstable
 * @category conversions
 * @since 0.2.0
 */
export const fromAdmin: (value: unknown) => Result.Result<FirestoreValue, FirestoreError> =
  internal.fromAdmin;

/**
 * What {@link toConverter} asks of a collection: nothing, when its model
 * decodes and encodes without services, and otherwise a property no
 * collection has, so that passing it fails to type-check.
 */
type WithoutServices<C extends Collection.Any> = [
  | Collection.DocumentSchema<C>["DecodingServices"]
  | Collection.DocumentSchema<C>["EncodingServices"],
] extends [never]
  ? unknown
  : { readonly "~error": "toConverter takes a collection whose model needs no services" };

/**
 * Builds the Admin SDK's own `FirestoreDataConverter` from a collection, so
 * that SDK code reads and writes the collection's model through
 * `withConverter`.
 *
 * **When to use**
 *
 * Use where you call the Admin SDK itself, such as through
 * {@link AdminFirestore.instance} for a query, a batch or a bulk writer, and
 * want its documents as the model. Prefer the {@link Firestore.Firestore}
 * service's own methods where one exists.
 *
 * **Details**
 *
 * Reading checks first that the document is in `collection`, as
 * {@link Collection.fromPath} does, and throws an
 * {@link Firestore.UndefinedCollectionError} when it is not, such as for a
 * converter attached to another collection. It then maps the data with
 * {@link fromAdmin} and decodes it through the model, throwing the
 * {@link Firestore.FirestoreError} or the `Schema.SchemaError` unchanged.
 *
 * Writing encodes through the model's `read` codec, not its `create` codec,
 * since the SDK types `set` by the same type it reads. So the value must be
 * what a read returns, such as an instance of a class model: a plain object
 * fails with a `Schema.SchemaError`. A value only `create` takes, such as
 * `FieldValue.serverTimestamp` for a {@link FirestoreModel.Timestamp} field,
 * goes through {@link Firestore.Firestore.setDoc} instead. The SDK's own
 * `FieldValue` sentinels type-check, but are no model values, so they fail
 * encoding as well. A set with `merge` or `mergeFields` throws: the converter
 * writes whole documents only.
 *
 * `firestore` is the database the converter writes into. The SDK never hands
 * it to `toFirestore`, and a {@link Collection.DocumentReference} field needs
 * it to become one of the SDK's references.
 *
 * Only a collection whose model decodes and encodes without services is
 * taken, since the SDK calls the converter outside any Effect.
 *
 * @example Querying a collection through the Admin SDK
 * ```ts
 * import { Schema } from "effect";
 * import { Collection, FirestoreModel } from "@visiolab/effect-firebase/firestore";
 * import { AdminFirestoreValue } from "@visiolab/effect-firebase-admin/firestore";
 * import { getFirestore } from "firebase-admin/firestore";
 *
 * class Post extends FirestoreModel.Class<Post>("Post")({
 *   title: Schema.String,
 * }) {}
 *
 * const Posts = Collection.make("posts", Post);
 *
 * const firestore = getFirestore();
 * const snapshot = await firestore
 *   .collection("posts")
 *   .withConverter(AdminFirestoreValue.toConverter(firestore, Posts))
 *   .where("title", "==", "Hello")
 *   .get();
 * const posts: Array<Post> = snapshot.docs.map((doc) => doc.data());
 * ```
 *
 * @see {@link Firestore.Firestore.setDoc} for writing a model's `create` shape, with its sentinels
 * @see {@link toAdmin} for mapping a value to write by hand
 * @see {@link fromAdmin} for mapping a value read by hand
 * @see {@link FirestoreValue.toCodecFirestore} for the codec the converter decodes and encodes through
 *
 * @stability unstable
 * @category conversions
 * @since 0.4.0
 */
export const toConverter: <C extends Collection.Any>(
  firestore: Firestore,
  collection: C & WithoutServices<C>,
) => FirestoreDataConverter<DocumentSnapshot.Data<C>, DocumentData> = internal.toConverter;
