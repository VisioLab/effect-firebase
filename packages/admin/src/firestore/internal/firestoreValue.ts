import { Array, Predicate, type Result } from "effect";
import {
  DocumentPath,
  FieldValue,
  FirestoreValue,
  GeoPoint,
  Timestamp,
} from "@visiolab/effect-firebase/firestore";
import type { Firestore } from "@visiolab/effect-firebase/firestore";
import * as Admin from "firebase-admin/firestore";

const writer = (firestore: Admin.Firestore): FirestoreValue.Writer => ({
  bytes: (bytes) => bytes,
  timestamp: (ts) => new Admin.Timestamp(ts.seconds, ts.nanoseconds),
  geoPoint: (point) => new Admin.GeoPoint(point.latitude, point.longitude),
  documentPath: (ref) => firestore.doc(ref.path),
  serverTimestamp: () => Admin.FieldValue.serverTimestamp(),
  increment: (increment) => Admin.FieldValue.increment(increment.by),
  deleteField: () => Admin.FieldValue.delete(),
  arrayUnion: (union, walk) => Admin.FieldValue.arrayUnion(...Array.map(union.elements, walk)),
  arrayRemove: (remove, walk) => Admin.FieldValue.arrayRemove(...Array.map(remove.elements, walk)),
});

/** @internal */
export const toAdmin = (
  value: FirestoreValue.FirestoreValue,
  firestore: Admin.Firestore,
): unknown => FirestoreValue.toSdk(value, writer(firestore));

interface AdminSentinel {
  readonly methodName?: string;
  readonly operand?: number;
  readonly elements?: ReadonlyArray<unknown>;
}

const reader: FirestoreValue.Reader = (u, { walk, fail }) => {
  if (u instanceof Uint8Array) {
    return u.constructor === Uint8Array ? u : new Uint8Array(u.buffer, u.byteOffset, u.length);
  }
  if (u instanceof Admin.Timestamp) return Timestamp.makeUnsafe(u.seconds, u.nanoseconds);
  if (u instanceof Admin.GeoPoint) return GeoPoint.makeUnsafe(u.latitude, u.longitude);
  if (u instanceof Admin.DocumentReference) return DocumentPath.makeUnsafe(u.path);
  if (u instanceof Admin.FieldValue) {
    const sentinel = u as AdminSentinel;
    switch (sentinel.methodName) {
      case "FieldValue.serverTimestamp":
        return FieldValue.serverTimestamp;
      case "FieldValue.delete":
        return FieldValue.deleteField;
      case "FieldValue.increment":
        if (Predicate.isNumber(sentinel.operand)) return FieldValue.increment(sentinel.operand);
        break;
      case "FieldValue.arrayUnion":
        if (Array.isArray(sentinel.elements))
          return FieldValue.arrayUnion(...Array.map(sentinel.elements, walk));
        break;
      case "FieldValue.arrayRemove":
        if (Array.isArray(sentinel.elements))
          return FieldValue.arrayRemove(...Array.map(sentinel.elements, walk));
        break;
      case undefined:
        break;
    }
    return fail(`the sentinel ${sentinel.methodName ?? u.constructor.name}`);
  }
  return undefined;
};

/** @internal */
export const fromAdmin = (
  value: unknown,
): Result.Result<FirestoreValue.FirestoreValue, Firestore.FirestoreError> =>
  FirestoreValue.fromSdk(value, reader);

/** @internal */
export const readDocument = (
  path: string,
  data: Admin.DocumentData | undefined,
): Result.Result<FirestoreValue.FirestoreValue | undefined, Firestore.FirestoreError> =>
  FirestoreValue.readDocument(path, data, reader);
