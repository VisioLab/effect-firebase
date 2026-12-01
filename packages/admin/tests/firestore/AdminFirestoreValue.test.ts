import { describe, expect, it } from "@effect/vitest";
import { Array, Equal, Predicate, Result, Schema } from "effect";
import * as DocumentPath from "@visiolab/effect-firebase/firestore/DocumentPath";
import * as FieldValue from "@visiolab/effect-firebase/firestore/FieldValue";
import * as GeoPoint from "@visiolab/effect-firebase/firestore/GeoPoint";
import * as Timestamp from "@visiolab/effect-firebase/firestore/Timestamp";
import * as Admin from "firebase-admin/firestore";
import * as AdminFirestoreValue from "../../src/firestore/AdminFirestoreValue.ts";

// Never reaches a server: building values and references is all it is for.
const firestore = new Admin.Firestore({ projectId: "demo-firestore-value", databaseId: "other" });

// The shapes the SDK values below come back in, so each is read typed. The SDK
// hides the constructors of these two, so they are checked with `instanceof`.
const FieldValueSchema = Schema.declare(
  (u): u is Admin.FieldValue => u instanceof Admin.FieldValue,
);
const DocumentReferenceSchema = Schema.declare(
  (u): u is Admin.DocumentReference => u instanceof Admin.DocumentReference,
);
const ToAdminOut = Schema.Struct({
  "a.b": Schema.Tuple([
    Schema.instanceOf(Admin.Timestamp),
    Schema.Struct({ at: Schema.instanceOf(Admin.GeoPoint) }),
  ]),
  ref: DocumentReferenceSchema,
  bytes: Schema.Uint8Array,
  views: FieldValueSchema,
  tags: FieldValueSchema,
  gone: FieldValueSchema,
  stamped: FieldValueSchema,
  plain: Schema.Null,
});

describe("toAdmin", () => {
  it("turns Firestore Values into the Admin SDK's own, all the way down", () => {
    const value = AdminFirestoreValue.toAdmin(
      {
        "a.b": [Timestamp.makeUnsafe(1, 2), { at: GeoPoint.makeUnsafe(3, 4) }],
        ref: DocumentPath.makeUnsafe("posts/hello"),
        bytes: new Uint8Array([1]),
        views: FieldValue.increment(2),
        tags: FieldValue.arrayUnion(Timestamp.makeUnsafe(5, 6)),
        gone: FieldValue.deleteField,
        stamped: FieldValue.serverTimestamp,
        plain: null,
      },
      firestore,
    );

    const out = Schema.decodeUnknownSync(ToAdminOut)(value);
    expect(Predicate.hasProperty(value, "a.b")).toBe(true);
    expect(out["a.b"][0].isEqual(new Admin.Timestamp(1, 2))).toBe(true);
    expect(out["a.b"][1].at.isEqual(new Admin.GeoPoint(3, 4))).toBe(true);
    expect(out.ref).toBeInstanceOf(Admin.DocumentReference);
    expect(out.ref.path).toBe("posts/hello");
    // Built against the database it was handed, so it points into that one.
    expect(out.ref.firestore.databaseId).toBe("other");
    expect(out.bytes).toEqual(new Uint8Array([1]));
    expect(out.views.isEqual(Admin.FieldValue.increment(2))).toBe(true);
    expect(out.tags.isEqual(Admin.FieldValue.arrayUnion(new Admin.Timestamp(5, 6)))).toBe(true);
    expect(out.gone.isEqual(Admin.FieldValue.delete())).toBe(true);
    expect(out.stamped.isEqual(Admin.FieldValue.serverTimestamp())).toBe(true);
    expect(out.plain).toBeNull();
  });

  it("refuses a value outside the Firestore Value union rather than handing it to the SDK", () => {
    class Widget {
      readonly name = "x";
    }
    const outside = (u: unknown) => () =>
      AdminFirestoreValue.toAdmin({ deep: [u] } as never, firestore);

    expect(outside(new Admin.Timestamp(1, 2))).toThrow(
      /a Timestamp at "deep\[0\]", which is not a Firestore Value/,
    );
    expect(outside(new Widget())).toThrow(/a Widget at "deep\[0\]"/);
    expect(outside(undefined)).toThrow(/a value of type undefined at "deep\[0\]"/);
  });
});

describe("fromAdmin", () => {
  it("turns the Admin SDK's values into Firestore Values, all the way down", () => {
    const result = AdminFirestoreValue.fromAdmin({
      at: new Admin.Timestamp(1, 2),
      nested: [{ where: new Admin.GeoPoint(3, 4) }],
      bytes: Buffer.from([1, 2]),
      views: Admin.FieldValue.increment(2),
      text: "hello",
    });

    assertSuccess(result);
    const out = Schema.decodeUnknownSync(
      Schema.Struct({
        at: Schema.Unknown,
        nested: Schema.Tuple([Schema.Struct({ where: Schema.Unknown })]),
        bytes: Schema.Uint8Array,
        views: Schema.Unknown,
        text: Schema.String,
      }),
    )(result.success);
    expect(out.at).toEqual(Timestamp.makeUnsafe(1, 2));
    expect(Timestamp.isTimestamp(out.at)).toBe(true);
    expect(GeoPoint.isGeoPoint(out.nested[0].where)).toBe(true);
    expect(out.nested[0].where).toEqual(GeoPoint.makeUnsafe(3, 4));
    expect(out.bytes.constructor).toBe(Uint8Array);
    expect(Array.fromIterable(out.bytes)).toEqual([1, 2]);
    expect(FieldValue.isIncrement(out.views) && out.views.by).toBe(2);
    expect(out.text).toBe("hello");
  });

  it("reads a reference back as its path", () => {
    const result = AdminFirestoreValue.fromAdmin({
      ref: firestore.doc("posts/hello"),
      nested: [firestore.doc("posts/hello/comments/first")],
    });

    assertSuccess(result);
    const out = Schema.decodeUnknownSync(
      Schema.Struct({ ref: Schema.Unknown, nested: Schema.Tuple([Schema.Unknown]) }),
    )(result.success);
    expect(DocumentPath.isDocumentPath(out.ref)).toBe(true);
    expect(Equal.equals(out.ref, DocumentPath.makeUnsafe("posts/hello"))).toBe(true);
    expect(Equal.equals(out.nested[0], DocumentPath.makeUnsafe("posts/hello/comments/first"))).toBe(
      true,
    );
  });

  it("fails on a value outside Firestore Values, naming where it is", () => {
    const result = AdminFirestoreValue.fromAdmin({
      deep: [{ embedding: Admin.FieldValue.vector([1, 2]) }],
    });

    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure.message).toContain('"deep[0].embedding"');
      expect(result.failure.message).toContain("VectorValue");
    }
  });
});

function assertSuccess<A, E>(result: Result.Result<A, E>): asserts result is Result.Success<A, E> {
  expect(Result.isSuccess(result)).toBe(true);
}
