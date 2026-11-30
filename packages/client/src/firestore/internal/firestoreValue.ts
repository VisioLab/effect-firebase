import { Option, Result, Schema } from "effect";
import * as Collection from "@visiolab/effect-firebase/firestore/Collection";
import * as DocumentPath from "@visiolab/effect-firebase/firestore/DocumentPath";
import type * as DocumentSnapshot from "@visiolab/effect-firebase/firestore/DocumentSnapshot";
import {
  type FirestoreError,
  UndefinedCollectionError,
} from "@visiolab/effect-firebase/firestore/Firestore";
import * as FirestoreValue from "@visiolab/effect-firebase/firestore/FirestoreValue";
import * as GeoPoint from "@visiolab/effect-firebase/firestore/GeoPoint";
import * as Timestamp from "@visiolab/effect-firebase/firestore/Timestamp";
import * as Client from "firebase/firestore";

/** How the client SDK writes each kind of Firestore Value into `firestore`. */
const writer = (firestore: Client.Firestore): FirestoreValue.Writer => ({
  // The client SDK refuses a raw `Uint8Array`, as a custom object.
  bytes: (bytes) => Client.Bytes.fromUint8Array(bytes),
  timestamp: (ts) => new Client.Timestamp(ts.seconds, ts.nanoseconds),
  geoPoint: (point) => new Client.GeoPoint(point.latitude, point.longitude),
  documentPath: (ref) => Client.doc(firestore, ref.path),
  serverTimestamp: () => Client.serverTimestamp(),
  increment: (increment) => Client.increment(increment.by),
  deleteField: () => Client.deleteField(),
  arrayUnion: (union, walk) => Client.arrayUnion(...union.elements.map(walk)),
  arrayRemove: (remove, walk) => Client.arrayRemove(...remove.elements.map(walk)),
});

/** @internal */
export const toClient = (
  value: FirestoreValue.FirestoreValue,
  firestore: Client.Firestore,
): unknown => FirestoreValue.toSdk(value, writer(firestore));

/**
 * How the client SDK's own values read back as Firestore Values. Its
 * sentinels are not read back: a read never hands one back, and the names it
 * keeps them by are internal to it.
 */
const reader: FirestoreValue.Reader = (u) => {
  if (u instanceof Client.Timestamp) return Timestamp.makeUnsafe(u.seconds, u.nanoseconds);
  if (u instanceof Client.GeoPoint) return GeoPoint.makeUnsafe(u.latitude, u.longitude);
  if (u instanceof Client.DocumentReference) return DocumentPath.makeUnsafe(u.path);
  if (u instanceof Client.Bytes) return u.toUint8Array();
  return undefined;
};

/** @internal */
export const fromClient = (
  value: unknown,
): Result.Result<FirestoreValue.FirestoreValue, FirestoreError> =>
  FirestoreValue.fromSdk(value, reader);

/**
 * What the client SDK read for the document at `path`, as Firestore Values,
 * or `undefined` for a document that is not there.
 *
 * @internal
 */
export const readDocument = (
  path: string,
  data: Client.DocumentData | undefined,
): Result.Result<FirestoreValue.FirestoreValue | undefined, FirestoreError> =>
  FirestoreValue.readDocument(path, data, reader);

/** @internal */
export const toConverter = <C extends Collection.Any>(
  firestore: Client.Firestore,
  collection: C,
): Client.FirestoreDataConverter<DocumentSnapshot.Data<C>> => {
  // `toConverter` only takes a collection whose model needs no services,
  // which the type of `collection.schema` no longer says once `C` is erased.
  const codec = FirestoreValue.toCodecFirestore(
    collection.schema as unknown as Schema.Codec<DocumentSnapshot.Data<C>, unknown>,
  );
  const encode = Schema.encodeUnknownResult(codec);
  const decode = Schema.decodeUnknownResult(codec);
  return {
    toFirestore: (value: unknown, options?: Client.SetOptions) => {
      // The SDK hands over options only for a merge set.
      if (options !== undefined) throw mergeRefused(collection);
      return toClient(Result.getOrThrow(encode(value)), firestore) as Client.DocumentData;
    },
    fromFirestore: (snapshot, options) => {
      const path = snapshot.ref.path;
      if (Option.isNone(Collection.fromPath(collection, path))) {
        throw new UndefinedCollectionError({ path, collectionId: collection.segment });
      }
      // Estimated unless the caller asks otherwise, as the service reads them,
      // so a timestamp still pending on the server reads as one.
      const data = snapshot.data({
        ...options,
        serverTimestamps: options?.serverTimestamps ?? "estimate",
      });
      return Result.getOrThrow(Result.flatMap(readDocument(path, data), decode));
    },
  };
};

/** Why a converter refuses a merge set into `collection`. */
const mergeRefused = (collection: Collection.Any): Error =>
  new Error(
    `The converter of "${collection.path.join("/")}" writes whole documents, so it refuses a set with \`merge\` or \`mergeFields\`. Write a partial document through Firestore.updateDoc instead.`,
  );
