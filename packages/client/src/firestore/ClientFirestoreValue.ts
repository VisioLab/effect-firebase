/**
 * Maps between Firestore Values, the portable values a model encodes to, and
 * the values the client SDK reads and writes.
 *
 * {@link ClientFirestore} applies it on every read and write. Use it directly
 * to read or write a model through the client SDK itself, such as through
 * {@link ClientFirestore.instance}.
 *
 * @example Writing a model through the client SDK
 * ```ts
 * import { Schema } from "effect";
 * import { FirestoreModel, FirestoreValue } from "@visiolab/effect-firebase/firestore";
 * import { ClientFirestoreValue } from "@visiolab/effect-firebase-client/firestore";
 * import { type DocumentData, doc, getFirestore, setDoc } from "firebase/firestore";
 *
 * class Post extends FirestoreModel.Class<Post>("Post")({
 *   title: Schema.String,
 * }) {}
 *
 * const firestore = getFirestore();
 * const encoded = Schema.encodeSync(FirestoreValue.toCodecFirestore(Post.create))({
 *   title: "Hello",
 * });
 * await setDoc(
 *   doc(firestore, "posts/hello"),
 *   ClientFirestoreValue.toClient(encoded, firestore) as DocumentData,
 * );
 * ```
 *
 * @see {@link AdminFirestoreValue} for the Admin SDK's mapping
 *
 * @stability unstable
 * @since 0.3.0
 */
import type { Result } from "effect";
import type * as Collection from "@visiolab/effect-firebase/firestore/Collection";
import type * as DocumentSnapshot from "@visiolab/effect-firebase/firestore/DocumentSnapshot";
import type { FirestoreError } from "@visiolab/effect-firebase/firestore/Firestore";
import type { FirestoreValue } from "@visiolab/effect-firebase/firestore/FirestoreValue";
import type { DocumentData, Firestore, FirestoreDataConverter } from "firebase/firestore";
import * as internal from "./internal/firestoreValue.ts";

/**
 * Turns a Firestore Value into the value the client SDK writes into
 * `firestore`.
 *
 * **When to use**
 *
 * Use to write what a model encodes to through the client SDK itself.
 *
 * **Details**
 *
 * The portable `Timestamp`, `GeoPoint` and bytes become the SDK's `Timestamp`,
 * `GeoPoint` and `Bytes`, and the sentinels its `FieldValue`s. A `DocumentPath`
 * becomes `doc(firestore, path)`, so it points into that database. Map keys are
 * kept as they are, so the dotted field paths of an update stay field paths.
 *
 * It throws for anything that is not a Firestore Value, such as one of the
 * client SDK's own values or a class instance cast past the type. What
 * {@link FirestoreValue.toCodecFirestore} encodes is always a Firestore Value.
 *
 * @see {@link fromClient} for the other direction
 * @see {@link toConverter} for an SDK converter that encodes and maps on every write
 *
 * @stability unstable
 * @category conversions
 * @since 0.3.0
 */
export const toClient: (value: FirestoreValue, firestore: Firestore) => unknown = internal.toClient;

/**
 * Turns a value the client SDK read into a Firestore Value.
 *
 * **When to use**
 *
 * Use to decode what the client SDK itself read through a model, with
 * {@link FirestoreValue.toCodecFirestore}.
 *
 * **Details**
 *
 * The SDK's `Timestamp`, `GeoPoint` and `Bytes` become the portable
 * `Timestamp`, `GeoPoint` and `Uint8Array`. A `DocumentReference` becomes the
 * `DocumentPath` it points at, since Firestore stores nothing else of it;
 * {@link FirestoreSchema.DocumentReference} reads that back into the
 * collection it names.
 *
 * Fails with a {@link Firestore.FirestoreError} naming the field for a value
 * that is not a Firestore Value, such as a vector.
 *
 * @see {@link toClient} for the other direction
 * @see {@link toConverter} for an SDK converter that maps and decodes on every read
 *
 * @stability unstable
 * @category conversions
 * @since 0.3.0
 */
export const fromClient: (value: unknown) => Result.Result<FirestoreValue, FirestoreError> =
  internal.fromClient;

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
 * Builds the client SDK's own `FirestoreDataConverter` from a collection, so
 * that SDK code reads and writes the collection's model through
 * `withConverter`.
 *
 * **When to use**
 *
 * Use where you call the client SDK itself, such as through
 * {@link ClientFirestore.instance} for a query, a batch or `onSnapshot`, and
 * want its documents as the model. Prefer the {@link Firestore.Firestore}
 * service's own methods where one exists.
 *
 * **Details**
 *
 * Reading checks first that the document is in `collection`, as
 * {@link Collection.fromPath} does, and throws an
 * {@link Firestore.UndefinedCollectionError} when it is not, such as for a
 * converter attached to another collection. It then maps the data with
 * {@link fromClient} and decodes it through the model, throwing the
 * {@link Firestore.FirestoreError} or the `Schema.SchemaError` unchanged. A
 * server timestamp still pending is estimated, as {@link ClientFirestore}
 * reads it, unless the caller passes `serverTimestamps` to `data()`.
 *
 * Writing encodes through the model's `read` codec, not its `create` codec,
 * since the SDK types `setDoc` by the same type it reads. So the value must be
 * what a read returns, such as an instance of a class model: a plain object
 * fails with a `Schema.SchemaError`. A value only `create` takes, such as
 * `FieldValue.serverTimestamp` for a {@link FirestoreModel.Timestamp} field,
 * goes through {@link Firestore.Firestore.setDoc} instead. The SDK's own
 * `FieldValue` sentinels, such as `serverTimestamp()`, type-check, but are no
 * model values, so they fail encoding as well. A set with `merge` or
 * `mergeFields` throws: the converter writes whole documents only.
 *
 * `firestore` is the database the converter writes into. The SDK never hands
 * it to `toFirestore`, and a {@link Collection.DocumentReference} field needs
 * it to become one of the SDK's references.
 *
 * Only a collection whose model decodes and encodes without services is
 * taken, since the SDK calls the converter outside any Effect.
 *
 * @example Querying a collection through the client SDK
 * ```ts
 * import { Schema } from "effect";
 * import { Collection, FirestoreModel } from "@visiolab/effect-firebase/firestore";
 * import { ClientFirestoreValue } from "@visiolab/effect-firebase-client/firestore";
 * import { collection, getDocs, getFirestore, query, where } from "firebase/firestore";
 *
 * class Post extends FirestoreModel.Class<Post>("Post")({
 *   title: Schema.String,
 * }) {}
 *
 * const Posts = Collection.make("posts", Post);
 *
 * const firestore = getFirestore();
 * const snapshot = await getDocs(
 *   query(
 *     collection(firestore, "posts").withConverter(
 *       ClientFirestoreValue.toConverter(firestore, Posts),
 *     ),
 *     where("title", "==", "Hello"),
 *   ),
 * );
 * const posts: Array<Post> = snapshot.docs.map((doc) => doc.data());
 * ```
 *
 * @see {@link Firestore.Firestore.setDoc} for writing a model's `create` shape, with its sentinels
 * @see {@link toClient} for mapping a value to write by hand
 * @see {@link fromClient} for mapping a value read by hand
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
