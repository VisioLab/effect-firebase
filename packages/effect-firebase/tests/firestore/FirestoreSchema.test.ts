import { describe, expect, it } from "@effect/vitest";
import { DateTime, Effect, Equal, Schema } from "effect";
import * as Collection from "../../src/firestore/Collection.ts";
import * as DocumentPath from "../../src/firestore/DocumentPath.ts";
import * as DocumentReference from "../../src/firestore/DocumentReference.ts";
import * as FieldValue from "../../src/firestore/FieldValue.ts";
import * as FirestoreModel from "../../src/firestore/FirestoreModel.ts";
import * as FirestoreSchema from "../../src/firestore/FirestoreSchema.ts";
import * as FirestoreValue from "../../src/firestore/FirestoreValue.ts";
import * as GeoPoint from "../../src/firestore/GeoPoint.ts";
import * as Timestamp from "../../src/firestore/Timestamp.ts";

/** Stands in for an SDK's own sentinel, which a read never hands back. */
class SdkSentinel {}

const toFirestore = <S extends Schema.Top>(schema: S) =>
  Schema.encodeUnknownEffect(FirestoreValue.toCodecFirestore(schema));

const fromFirestore = <S extends Schema.Top>(schema: S) =>
  Schema.decodeUnknownEffect(FirestoreValue.toCodecFirestore(schema));

describe("Timestamp", () => {
  it.effect("is stored as the portable Timestamp, to the nanosecond, with no layer", () =>
    Effect.gen(function* () {
      const Clip = Schema.Struct({
        at: FirestoreSchema.Timestamp,
        takes: Schema.Array(Schema.Struct({ at: FirestoreSchema.Timestamp })),
      });
      const at = Timestamp.makeUnsafe(1_700_000_000, 123_456_789);
      const encoded = yield* toFirestore(Clip)({ at, takes: [{ at }] });
      expect(encoded).toStrictEqual({ at, takes: [{ at }] });
      const decoded = yield* fromFirestore(Clip)(encoded);
      expect(Equal.equals(decoded.at, at)).toBe(true);
      expect(decoded.at.nanoseconds).toBe(123_456_789);
    }),
  );

  it("compares with Timestamp.Equivalence", () => {
    expect(Schema.toEquivalence(FirestoreSchema.Timestamp)).toBe(Timestamp.Equivalence);
    const equivalence = Schema.toEquivalence(Schema.Struct({ at: FirestoreSchema.Timestamp }));
    expect(
      equivalence({ at: Timestamp.makeUnsafe(1, 2) }, { at: Timestamp.makeUnsafe(1, 2) }),
    ).toBe(true);
    expect(
      equivalence({ at: Timestamp.makeUnsafe(1, 2) }, { at: Timestamp.makeUnsafe(1, 3) }),
    ).toBe(false);
    expect(
      equivalence({ at: Timestamp.makeUnsafe(-0, 0) }, { at: Timestamp.makeUnsafe(0, 0) }),
    ).toBe(true);
  });

  it.effect("refuses what is not a portable Timestamp", () =>
    Effect.gen(function* () {
      const decode = Schema.decodeUnknownEffect(FirestoreSchema.Timestamp);
      expect(yield* Effect.flip(decode({ seconds: 0, nanoseconds: 0 }))).toBeDefined();
      expect(yield* Effect.flip(decode("2024-01-01T00:00:00Z"))).toBeDefined();
    }),
  );

  it.effect("serializes as JSON without losing the digits finer than a millisecond", () =>
    Effect.gen(function* () {
      const codec = Schema.toCodecJson(FirestoreSchema.Timestamp);
      const at = Timestamp.makeUnsafe(1, 123_456_789);
      const json = yield* Schema.encodeEffect(codec)(at);
      expect(json).toStrictEqual({ seconds: 1, nanoseconds: 123_456_789 });
      expect(Equal.equals(yield* Schema.decodeEffect(codec)(json), at)).toBe(true);
    }),
  );

  it.effect("refuses JSON fields Firestore cannot store, naming the field", () =>
    Effect.gen(function* () {
      const decode = Schema.decodeUnknownEffect(Schema.toCodecJson(FirestoreSchema.Timestamp));
      const seconds = "Expected seconds between 0001-01-01T00:00:00Z and 9999-12-31T23:59:59Z";
      const nanoseconds = "Expected nanoseconds between 0 and 999,999,999";
      for (const [json, field, message] of [
        [{ seconds: 253_402_300_800, nanoseconds: 0 }, "seconds", seconds],
        [{ seconds: -62_135_596_801, nanoseconds: 0 }, "seconds", seconds],
        [{ seconds: 0, nanoseconds: 1_000_000_000 }, "nanoseconds", nanoseconds],
        [{ seconds: 0, nanoseconds: -1 }, "nanoseconds", nanoseconds],
        [{ seconds: 0.5, nanoseconds: 0 }, "seconds", ""],
      ] as const) {
        const failure = yield* Effect.flip(decode(json));
        expect(failure).toBeInstanceOf(Schema.SchemaError);
        expect(failure.message).toContain(`at ["${field}"]`);
        expect(failure.message).toContain(message);
      }
    }),
  );

  it("describes its JSON form with the fields' bounds", () => {
    const document = Schema.toJsonSchemaDocument(Schema.toCodecJson(FirestoreSchema.Timestamp));
    expect(document.schema).toMatchObject({
      type: "object",
      properties: {
        seconds: { type: "integer", minimum: -62_135_596_800, maximum: 253_402_300_799 },
        nanoseconds: { type: "integer", minimum: 0, maximum: 999_999_999 },
      },
      required: ["seconds", "nanoseconds"],
    });
  });
});

describe("GeoPoint", () => {
  it.effect("is stored as the portable GeoPoint, with no layer", () =>
    Effect.gen(function* () {
      const Place = Schema.Struct({ where: FirestoreSchema.GeoPoint });
      const where = GeoPoint.makeUnsafe(52.52, 13.405);
      const encoded = yield* toFirestore(Place)({ where });
      expect(encoded).toStrictEqual({ where });
      const decoded = yield* fromFirestore(Place)(encoded);
      expect(Equal.equals(decoded.where, where)).toBe(true);
    }),
  );

  it("compares with GeoPoint.Equivalence", () => {
    expect(Schema.toEquivalence(FirestoreSchema.GeoPoint)).toBe(GeoPoint.Equivalence);
    const equivalence = Schema.toEquivalence(Schema.Struct({ where: FirestoreSchema.GeoPoint }));
    expect(
      equivalence({ where: GeoPoint.makeUnsafe(1, 2) }, { where: GeoPoint.makeUnsafe(1, 2) }),
    ).toBe(true);
    expect(
      equivalence({ where: GeoPoint.makeUnsafe(1, 2) }, { where: GeoPoint.makeUnsafe(1, 3) }),
    ).toBe(false);
    expect(
      equivalence({ where: GeoPoint.makeUnsafe(-0, 0) }, { where: GeoPoint.makeUnsafe(0, 0) }),
    ).toBe(true);
  });

  it.effect("refuses what is not a portable GeoPoint", () =>
    Effect.gen(function* () {
      const decode = Schema.decodeUnknownEffect(FirestoreSchema.GeoPoint);
      expect(yield* Effect.flip(decode({ latitude: 0, longitude: 0 }))).toBeDefined();
      const encode = Schema.encodeUnknownEffect(FirestoreSchema.GeoPoint);
      expect(yield* Effect.flip(encode({ latitude: 0, longitude: 0 }))).toBeDefined();
    }),
  );

  it.effect("serializes as JSON as its latitude and longitude", () =>
    Effect.gen(function* () {
      const codec = Schema.toCodecJson(FirestoreSchema.GeoPoint);
      const where = GeoPoint.makeUnsafe(52.52, -13.405);
      const json = yield* Schema.encodeEffect(codec)(where);
      expect(json).toStrictEqual({ latitude: 52.52, longitude: -13.405 });
      expect(Equal.equals(yield* Schema.decodeEffect(codec)(json), where)).toBe(true);
    }),
  );

  it.effect("refuses JSON coordinates out of range, naming the field", () =>
    Effect.gen(function* () {
      const decode = Schema.decodeUnknownEffect(Schema.toCodecJson(FirestoreSchema.GeoPoint));
      for (const [json, field, message] of [
        [{ latitude: 90.5, longitude: 0 }, "latitude", "Expected a latitude between -90 and 90"],
        [
          { latitude: 0, longitude: -181 },
          "longitude",
          "Expected a longitude between -180 and 180",
        ],
        [{ latitude: "NaN", longitude: 0 }, "latitude", ""],
        [{ latitude: 0, longitude: "Infinity" }, "longitude", ""],
      ] as const) {
        const failure = yield* Effect.flip(decode(json));
        expect(failure).toBeInstanceOf(Schema.SchemaError);
        expect(failure.message).toContain(`at ["${field}"]`);
        expect(failure.message).toContain(message);
      }
    }),
  );

  it("describes its JSON form with the coordinates' bounds", () => {
    const document = Schema.toJsonSchemaDocument(Schema.toCodecJson(FirestoreSchema.GeoPoint));
    expect(document.schema).toMatchObject({
      type: "object",
      properties: {
        latitude: { type: "number", minimum: -90, maximum: 90 },
        longitude: { type: "number", minimum: -180, maximum: 180 },
      },
      required: ["latitude", "longitude"],
    });
  });
});

describe("DocumentReference", () => {
  class Member extends FirestoreModel.Class<Member>("Member")({ name: Schema.String }) {}
  class Article extends FirestoreModel.Class<Article>("Article")({ title: Schema.String }) {}

  const Users = Collection.make("users", Member);
  const Posts = Users.subcollection("posts", Article);
  const Orgs = Collection.make("orgs", Member);
  const OrgPosts = Orgs.subcollection("posts", Article);

  const Post = FirestoreSchema.DocumentReference(Posts);
  const hello = Posts.doc(Users.id.make("alice"), Posts.id.make("hello"));
  const elsewhere = OrgPosts.doc(Orgs.id.make("acme"), OrgPosts.id.make("hello"));

  it.effect("is stored as the document's path, and reads back equal, with no layer", () =>
    Effect.gen(function* () {
      const Comment = Schema.Struct({ post: Post });
      const encoded = yield* toFirestore(Comment)({ post: hello });
      expect(encoded).toStrictEqual({ post: DocumentPath.makeUnsafe("users/alice/posts/hello") });
      const decoded = yield* fromFirestore(Comment)(encoded);
      expect(decoded.post.collection).toBe(Posts);
      expect(decoded.post.ancestors).toEqual(["alice"]);
      expect(decoded.post.id).toBe("hello");
      expect(Equal.equals(decoded.post, hello)).toBe(true);
    }),
  );

  it.effect("refuses to read a path outside the collection", () =>
    Effect.gen(function* () {
      for (const path of [
        "orgs/acme/posts/hello",
        "users/alice",
        "users/alice/posts/hello/comments/first",
      ]) {
        const failure = yield* Effect.flip(fromFirestore(Post)(DocumentPath.makeUnsafe(path)));
        expect(String(failure)).toContain(
          `Expected a document in users/{id}/posts/{id}, got "${path}"`,
        );
      }
    }),
  );

  it.effect("refuses to read a map that only looks like a reference", () =>
    Effect.gen(function* () {
      const failure = yield* Effect.flip(
        fromFirestore(Post)({ id: "hello", path: "users/alice/posts/hello" }),
      );
      expect(String(failure)).toContain("users/{id}/posts/{id}");
    }),
  );

  it("is a guard for references into the collection alone", () => {
    const isPost = Schema.is(Post);
    expect(isPost(hello)).toBe(true);
    expect(isPost(elsewhere)).toBe(false);
    // What Firestore stores is decoded, not narrowed.
    expect(isPost(DocumentPath.makeUnsafe(hello.path))).toBe(false);
  });

  it("is no Firestore Value itself: its path is", () => {
    expect(FirestoreValue.isFirestoreValue(hello)).toBe(false);
    expect(FirestoreValue.isFirestoreValue(DocumentPath.makeUnsafe(hello.path))).toBe(true);
  });

  it.effect("refuses to write a reference into another collection", () =>
    Effect.gen(function* () {
      const failure = yield* Effect.flip(toFirestore(Post)(elsewhere));
      expect(failure).toBeDefined();
    }),
  );

  it.effect("tells collections apart in a union by the path", () =>
    Effect.gen(function* () {
      const Either = Schema.Union([Post, FirestoreSchema.DocumentReference(OrgPosts)]);
      const decoded = yield* fromFirestore(Either)(
        DocumentPath.makeUnsafe("orgs/acme/posts/hello"),
      );
      expect(decoded.collection).toBe(OrgPosts);
    }),
  );

  it.effect("is refused under Schema.Unknown, which accepts only Firestore Values", () =>
    Effect.gen(function* () {
      const Loose = Schema.Struct({ post: Schema.Unknown });
      const failure = yield* Effect.flip(toFirestore(Loose)({ post: [{ at: hello }] }));
      expect(failure).toBeInstanceOf(Schema.SchemaError);
      expect(failure.message).toContain('at ["post"]');
    }),
  );

  it("compares by where it points", () => {
    const equivalence = Schema.toEquivalence(Post);
    expect(equivalence(hello, Posts.doc(Users.id.make("alice"), Posts.id.make("hello")))).toBe(
      true,
    );
    expect(equivalence(hello, Posts.doc(Users.id.make("bob"), Posts.id.make("hello")))).toBe(false);
  });

  it("compares with DocumentReference.Equivalence, by path alone", () => {
    expect(Schema.toEquivalence(Post)).toBe(DocumentReference.Equivalence);
    const Clip = Schema.Struct({ post: Post });
    const equivalence = Schema.toEquivalence(Clip);
    // A separately built definition with the same path: not Equal, but one document.
    const OtherPosts = Collection.make("users", Member).subcollection("posts", Article);
    const other = OtherPosts.doc(Users.id.make("alice"), Posts.id.make("hello"));
    expect(Equal.equals(hello, other)).toBe(false);
    expect(equivalence({ post: hello }, { post: other })).toBe(true);
    expect(
      equivalence(
        { post: hello },
        { post: Posts.doc(Users.id.make("bob"), Posts.id.make("hello")) },
      ),
    ).toBe(false);
  });

  describe("as JSON", () => {
    const toJson = <S extends Schema.Top>(schema: S) =>
      Schema.encodeUnknownEffect(Schema.toCodecJson(schema));
    const fromJson = <S extends Schema.Top>(schema: S) =>
      Schema.decodeUnknownEffect(Schema.toCodecJson(schema));

    it.effect("is the document's full path, and reads back equal", () =>
      Effect.gen(function* () {
        const alice = Users.doc(Users.id.make("alice"));
        for (const [schema, ref, path] of [
          [FirestoreSchema.DocumentReference(Users), alice, "users/alice"],
          [Post, hello, "users/alice/posts/hello"],
        ] as const) {
          const json = yield* toJson(schema)(ref);
          expect(json).toBe(path);
          const decoded = yield* fromJson(schema)(json);
          expect(decoded.collection).toBe(ref.collection);
          expect(Equal.equals(decoded, ref)).toBe(true);
        }
      }),
    );

    it.effect("reads a member of a collection group back into its own collection", () =>
      Effect.gen(function* () {
        const AnyPost = Schema.Union([Post, FirestoreSchema.DocumentReference(OrgPosts)]);
        expect(yield* toJson(AnyPost)(elsewhere)).toBe("orgs/acme/posts/hello");
        const decoded = yield* fromJson(AnyPost)("orgs/acme/posts/hello");
        expect(decoded.collection).toBe(OrgPosts);
        expect(Equal.equals(decoded, elsewhere)).toBe(true);
      }),
    );

    it.effect("refuses a path outside the collection", () =>
      Effect.gen(function* () {
        for (const path of [
          "orgs/acme/posts/hello",
          "users/alice",
          "users/alice/posts/hello/comments/first",
          "users//posts/hello",
          "users/alice/posts/",
        ]) {
          const failure = yield* Effect.flip(fromJson(Post)(path));
          expect(failure).toBeInstanceOf(Schema.SchemaError);
          expect(failure.message).toContain(
            "Expected a path to a document in users/{id}/posts/{id}",
          );
        }
      }),
    );

    it.effect("matches a collection id literally, even one with regex characters", () =>
      Effect.gen(function* () {
        const Dotted = FirestoreSchema.DocumentReference(Collection.make("a.b", Member));
        expect((yield* fromJson(Dotted)("a.b/x")).id).toBe("x");
        expect(yield* Effect.flip(fromJson(Dotted)("aXb/x"))).toBeInstanceOf(Schema.SchemaError);
      }),
    );

    it("describes its JSON form with the collection's pattern", () => {
      const document = Schema.toJsonSchemaDocument(Schema.toCodecJson(Post));
      expect(document.schema).toMatchObject({
        type: "string",
        description: "A path to a document in users/{id}/posts/{id}",
      });
      const pattern = new RegExp((document.schema as { pattern: string }).pattern, "u");
      expect(pattern.test("users/alice/posts/hello")).toBe(true);
      expect(pattern.test("orgs/acme/posts/hello")).toBe(false);
    });
  });
});

describe("DocumentPath", () => {
  const path = DocumentPath.makeUnsafe("users/alice");

  it.effect("is stored as itself", () =>
    Effect.gen(function* () {
      expect(yield* toFirestore(FirestoreSchema.DocumentPath)(path)).toBe(path);
      expect(yield* fromFirestore(FirestoreSchema.DocumentPath)(path)).toBe(path);
    }),
  );

  it("compares by path", () => {
    const equivalence = Schema.toEquivalence(FirestoreSchema.DocumentPath);
    expect(equivalence(path, DocumentPath.makeUnsafe("users/alice"))).toBe(true);
    expect(equivalence(path, DocumentPath.makeUnsafe("users/bob"))).toBe(false);
  });

  it("compares with DocumentPath.Equivalence", () => {
    expect(Schema.toEquivalence(FirestoreSchema.DocumentPath)).toBe(DocumentPath.Equivalence);
    const equivalence = Schema.toEquivalence(
      Schema.Struct({ author: FirestoreSchema.DocumentPath }),
    );
    expect(equivalence({ author: path }, { author: DocumentPath.makeUnsafe("users/alice") })).toBe(
      true,
    );
    expect(equivalence({ author: path }, { author: DocumentPath.makeUnsafe("users/bob") })).toBe(
      false,
    );
  });

  it.effect("serializes as JSON as the path string", () =>
    Effect.gen(function* () {
      const codec = Schema.toCodecJson(FirestoreSchema.DocumentPath);
      const deep = DocumentPath.makeUnsafe("users/alice/posts/p.1");
      for (const value of [path, deep]) {
        const json = yield* Schema.encodeEffect(codec)(value);
        expect(json).toBe(value.path);
        expect(Equal.equals(yield* Schema.decodeEffect(codec)(json), value)).toBe(true);
      }
    }),
  );

  it.effect("refuses a JSON path that does not address a document", () =>
    Effect.gen(function* () {
      const decode = Schema.decodeUnknownEffect(Schema.toCodecJson(FirestoreSchema.DocumentPath));
      for (const json of [
        "users",
        "users/alice/posts",
        "users//posts/p1",
        "/users/alice",
        "users/alice/",
        "",
      ]) {
        const failure = yield* Effect.flip(decode(json));
        expect(failure).toBeInstanceOf(Schema.SchemaError);
        expect(failure.message).toContain("Expected a path to a document");
        expect(DocumentPath.make(json)._tag).toBe("None");
      }
    }),
  );

  it("describes its JSON form as a string with a pattern", () => {
    const document = Schema.toJsonSchemaDocument(Schema.toCodecJson(FirestoreSchema.DocumentPath));
    const pattern = new RegExp((document.schema as { pattern: string }).pattern, "u");
    expect(document.schema).toMatchObject({ type: "string" });
    expect(pattern.test("users/alice/posts/p1")).toBe(true);
    expect(pattern.test("users/alice/posts")).toBe(false);
  });
});

describe("a model of the sentinels", () => {
  class Post extends FirestoreModel.Class<Post>("Post")({
    title: Schema.String,
    publishedAt: FirestoreModel.Timestamp(Schema.DateTimeUtc),
    views: FirestoreModel.Number(Schema.Finite),
    seenAt: FirestoreModel.Array(Schema.DateTimeUtc),
    subtitle: FirestoreModel.Optional(Schema.String),
    touchedAt: FirestoreModel.FieldOnly(["create", "update"])(FirestoreSchema.ServerTimestamp),
  }) {}

  it.effect("writes every sentinel as the portable sentinel, with no layer", () =>
    Effect.gen(function* () {
      const encoded = yield* toFirestore(Post.update)(
        Post.update.make({
          publishedAt: FieldValue.serverTimestamp,
          views: FieldValue.increment(2),
          seenAt: FieldValue.arrayUnion(DateTime.makeUnsafe(1_700_000_000_123)),
          subtitle: FieldValue.deleteField,
          touchedAt: FieldValue.serverTimestamp,
        }),
      );
      expect(encoded).toStrictEqual({
        publishedAt: FieldValue.serverTimestamp,
        views: FieldValue.increment(2),
        seenAt: FieldValue.arrayUnion(Timestamp.makeUnsafe(1_700_000_000, 123_000_000)),
        subtitle: FieldValue.deleteField,
        touchedAt: FieldValue.serverTimestamp,
      });
    }),
  );
});

describe("DocumentReference through a Collection Key", () => {
  interface PeopleKey extends Collection.Key<typeof People> {}
  interface DiariesKey extends Collection.Key<typeof Diaries> {}

  class Person extends FirestoreModel.Class<Person>("Person")({
    name: Schema.String,
    bestFriend: Schema.suspend((): FirestoreSchema.DocumentReference<PeopleKey> =>
      FirestoreSchema.DocumentReference(People),
    ),
    pinned: Schema.suspend((): FirestoreSchema.DocumentReference<DiariesKey> =>
      FirestoreSchema.DocumentReference(Diaries),
    ),
  }) {}
  class Diary extends FirestoreModel.Class<Diary>("Diary")({ title: Schema.String }) {}
  const People = Collection.make("people", Person);
  const Diaries = People.subcollection("diaries", Diary);

  it.effect("is stored as the documents' paths, and reads back equal", () =>
    Effect.gen(function* () {
      const alice = People.id.make("alice");
      const bob = People.doc(People.id.make("bob"));
      const monday = Diaries.doc(alice, Diaries.id.make("monday"));
      const encoded = yield* toFirestore(Person)(
        new Person({ name: "Alice", bestFriend: bob, pinned: monday }),
      );
      expect(encoded).toStrictEqual({
        name: "Alice",
        bestFriend: DocumentPath.makeUnsafe("people/bob"),
        pinned: DocumentPath.makeUnsafe("people/alice/diaries/monday"),
      });
      const decoded = yield* fromFirestore(Person)(encoded);
      expect(decoded.bestFriend.collection).toBe(People);
      expect(Equal.equals(decoded.bestFriend, bob)).toBe(true);
      expect(decoded.pinned.collection).toBe(Diaries);
      expect(Equal.equals(decoded.pinned, monday)).toBe(true);
    }),
  );
});

describe("ServerTimestamp", () => {
  it.effect("is stored as the portable sentinel, with no layer", () =>
    Effect.gen(function* () {
      const encoded = yield* toFirestore(FirestoreSchema.ServerTimestamp)(
        FieldValue.serverTimestamp,
      );
      expect(encoded).toBe(FieldValue.serverTimestamp);
    }),
  );

  it.effect("refuses what is not the portable sentinel, such as an SDK's own", () =>
    Effect.gen(function* () {
      const failure = yield* Effect.flip(
        Schema.decodeUnknownEffect(FirestoreSchema.ServerTimestamp)(new SdkSentinel()),
      );
      expect(failure).toBeDefined();
    }),
  );

  it("fills itself in, since there is only one value it takes", () => {
    const Write = Schema.Struct({
      title: Schema.String,
      updatedAt: FirestoreSchema.ServerTimestamp,
    });
    expect(Write.make({ title: "hello" })).toStrictEqual({
      title: "hello",
      updatedAt: FieldValue.serverTimestamp,
    });
  });
});

describe("ServerTimestampOr", () => {
  it.effect("writes the instant it was handed as the portable Timestamp", () =>
    Effect.gen(function* () {
      const at = Timestamp.makeUnsafe(1_700_000_000, 123_000_000);
      for (const [schema, value] of [
        [FirestoreSchema.ServerTimestampOr(FirestoreSchema.Timestamp), at],
        [
          FirestoreSchema.ServerTimestampOr(Schema.DateTimeUtc),
          DateTime.makeUnsafe(1_700_000_000_123),
        ],
        [FirestoreSchema.ServerTimestampOr(Schema.Date), new Date(1_700_000_000_123)],
      ] as const) {
        const encoded = yield* toFirestore(schema)(value);
        expect(Equal.equals(encoded, at)).toBe(true);
      }
    }),
  );

  it.effect("writes the sentinel just as readily", () =>
    Effect.gen(function* () {
      const WrittenAt = FirestoreSchema.ServerTimestampOr(Schema.DateTimeUtc);
      expect(yield* toFirestore(WrittenAt)(FieldValue.serverTimestamp)).toBe(
        FieldValue.serverTimestamp,
      );
    }),
  );

  it.effect("holds the instant a read hands back however the schema it was handed holds it", () =>
    Effect.gen(function* () {
      const at = Timestamp.makeUnsafe(1_700_000_000, 123_000_000);
      const utc = yield* fromFirestore(FirestoreSchema.ServerTimestampOr(Schema.DateTimeUtc))(at);
      expect(utc).toStrictEqual(DateTime.makeUnsafe(1_700_000_000_123));
      const date = yield* fromFirestore(FirestoreSchema.ServerTimestampOr(Schema.Date))(at);
      expect(date).toStrictEqual(new Date(1_700_000_000_123));
      const timestamp = yield* fromFirestore(
        FirestoreSchema.ServerTimestampOr(FirestoreSchema.Timestamp),
      )(at);
      expect(Equal.equals(timestamp, at)).toBe(true);
    }),
  );
});

describe("Increment", () => {
  const encode = toFirestore(FirestoreSchema.Increment);

  it.effect("is stored as the portable sentinel, carrying how far the field moves", () =>
    Effect.gen(function* () {
      expect(yield* encode(FieldValue.increment(2))).toStrictEqual(FieldValue.increment(2));
    }),
  );

  it.effect("writes a move down as the negative it is", () =>
    Effect.gen(function* () {
      expect(yield* encode(FieldValue.decrement(3))).toStrictEqual(FieldValue.increment(-3));
    }),
  );

  it.effect("refuses what is not the portable sentinel, such as an SDK's own", () =>
    Effect.gen(function* () {
      const failure = yield* Effect.flip(
        Schema.decodeUnknownEffect(FirestoreSchema.Increment)(new SdkSentinel()),
      );
      expect(failure).toBeDefined();
    }),
  );
});

describe("IncrementOr", () => {
  const Visits = FirestoreSchema.IncrementOr(Schema.Finite);
  const encode = toFirestore(Visits);

  it.effect("writes the number it was handed", () =>
    Effect.gen(function* () {
      expect(yield* encode(7)).toBe(7);
    }),
  );

  it.effect("writes the sentinel just as readily", () =>
    Effect.gen(function* () {
      expect(yield* encode(FieldValue.increment(1))).toStrictEqual(FieldValue.increment(1));
    }),
  );

  it.effect("decodes the number it wraps, which is all a read ever holds", () =>
    Effect.gen(function* () {
      expect(yield* Schema.decodeEffect(Visits)(7)).toBe(7);
    }),
  );

  it.effect("refuses what the schema it was built from refuses", () =>
    Effect.gen(function* () {
      const decodeUnknown = Schema.decodeUnknownEffect(Visits);
      expect(yield* Effect.flip(decodeUnknown(Number.NaN))).toBeDefined();
      expect(yield* Effect.flip(decodeUnknown("7"))).toBeDefined();
    }),
  );

  it.effect("carries a tighter schema into the writes as well as the read", () =>
    Effect.gen(function* () {
      const Whole = FirestoreSchema.IncrementOr(Schema.Int);
      expect(yield* toFirestore(Whole)(7)).toBe(7);
      expect(yield* Effect.flip(toFirestore(Whole)(7.5))).toBeDefined();
      expect(yield* Effect.flip(Schema.decodeEffect(Whole)(7.5))).toBeDefined();
    }),
  );
});

describe("DeleteField", () => {
  it.effect("is stored as the portable sentinel, with no layer", () =>
    Effect.gen(function* () {
      expect(yield* toFirestore(FirestoreSchema.DeleteField)(FieldValue.deleteField)).toBe(
        FieldValue.deleteField,
      );
    }),
  );

  it.effect("refuses what is not the portable sentinel, such as an SDK's own", () =>
    Effect.gen(function* () {
      const failure = yield* Effect.flip(
        Schema.decodeUnknownEffect(FirestoreSchema.DeleteField)(new SdkSentinel()),
      );
      expect(failure).toBeDefined();
    }),
  );
});

describe("DeleteFieldOr", () => {
  const Nickname = FirestoreSchema.DeleteFieldOr(Schema.String);
  const encode = toFirestore(Nickname);

  it.effect("writes the value it was handed", () =>
    Effect.gen(function* () {
      expect(yield* encode("ally")).toBe("ally");
    }),
  );

  it.effect("writes the sentinel just as readily", () =>
    Effect.gen(function* () {
      expect(yield* encode(FieldValue.deleteField)).toBe(FieldValue.deleteField);
    }),
  );
});

describe("ArrayUnion", () => {
  const Tags = FirestoreSchema.ArrayUnion(Schema.String);

  it.effect("is stored as the portable sentinel, holding the elements the array is to gain", () =>
    Effect.gen(function* () {
      expect(yield* toFirestore(Tags)(FieldValue.arrayUnion("a", "b"))).toStrictEqual(
        FieldValue.arrayUnion("a", "b"),
      );
    }),
  );

  it.effect("encodes each element through the schema it was built from", () =>
    Effect.gen(function* () {
      const Counts = FirestoreSchema.ArrayUnion(Schema.FiniteFromString);
      expect(yield* toFirestore(Counts)(FieldValue.arrayUnion(1, 2))).toStrictEqual(
        FieldValue.arrayUnion("1", "2"),
      );
    }),
  );

  it.effect("stores each element as Firestore stores it, so an instant is a Timestamp", () =>
    Effect.gen(function* () {
      const SeenAt = FirestoreSchema.ArrayUnion(Schema.DateTimeUtc);
      const encoded = yield* toFirestore(SeenAt)(
        FieldValue.arrayUnion(DateTime.makeUnsafe(1_700_000_000_123)),
      );
      expect(encoded).toStrictEqual(
        FieldValue.arrayUnion(Timestamp.makeUnsafe(1_700_000_000, 123_000_000)),
      );
      expect(FirestoreValue.isFirestoreValue(encoded)).toBe(true);
    }),
  );

  it.effect("reads each element back from how Firestore stores it", () =>
    Effect.gen(function* () {
      const SeenAt = FirestoreSchema.ArrayUnion(Schema.DateTimeUtc);
      const decoded = yield* fromFirestore(SeenAt)(
        FieldValue.arrayUnion(Timestamp.makeUnsafe(1_700_000_000, 123_000_000)),
      );
      expect(decoded).toSatisfy(FieldValue.isArrayUnion);
      expect(decoded.elements).toStrictEqual([DateTime.makeUnsafe(1_700_000_000_123)]);
    }),
  );

  it.effect("refuses an element the schema it was built from refuses", () =>
    Effect.gen(function* () {
      const Whole = FirestoreSchema.ArrayUnion(Schema.Int);
      const failure = yield* Effect.flip(toFirestore(Whole)(FieldValue.arrayUnion(1, 1.5)));
      expect(String(failure)).toContain(`["elements"][1]`);
    }),
  );

  it.effect("refuses what is not the portable sentinel, such as an SDK's own", () =>
    Effect.gen(function* () {
      const failure = yield* Effect.flip(Schema.decodeUnknownEffect(Tags)(new SdkSentinel()));
      expect(failure).toBeDefined();
    }),
  );

  it("compares by the elements, as the schema it was built from compares them", () => {
    const equivalence = Schema.toEquivalence(FirestoreSchema.ArrayUnion(Schema.DateTimeUtc));
    const at = (millis: number) => DateTime.makeUnsafe(millis);
    expect(
      equivalence(FieldValue.arrayUnion(at(1), at(2)), FieldValue.arrayUnion(at(1), at(2))),
    ).toBe(true);
    expect(equivalence(FieldValue.arrayUnion(at(1)), FieldValue.arrayUnion(at(2)))).toBe(false);
  });
});

describe("ArrayRemove", () => {
  const Tags = FirestoreSchema.ArrayRemove(Schema.String);

  it.effect("is stored as the portable sentinel, holding the elements the array is to lose", () =>
    Effect.gen(function* () {
      expect(yield* toFirestore(Tags)(FieldValue.arrayRemove("a"))).toStrictEqual(
        FieldValue.arrayRemove("a"),
      );
    }),
  );

  it.effect("encodes each element through the schema it was built from", () =>
    Effect.gen(function* () {
      const Seen = FirestoreSchema.ArrayRemove(Schema.Struct({ count: Schema.FiniteFromString }));
      expect(yield* toFirestore(Seen)(FieldValue.arrayRemove({ count: 1 }))).toStrictEqual(
        FieldValue.arrayRemove({ count: "1" }),
      );
    }),
  );

  it.effect("stores each element as Firestore stores it, so an instant is a Timestamp", () =>
    Effect.gen(function* () {
      const SeenAt = FirestoreSchema.ArrayRemove(Schema.Date);
      expect(
        yield* toFirestore(SeenAt)(FieldValue.arrayRemove(new Date(1_700_000_000_123))),
      ).toStrictEqual(FieldValue.arrayRemove(Timestamp.makeUnsafe(1_700_000_000, 123_000_000)));
    }),
  );

  it.effect("stores an instant as a Timestamp and reads it back", () =>
    Effect.gen(function* () {
      const SeenAt = FirestoreSchema.ArrayRemove(Schema.DateTimeUtc);
      const at = DateTime.makeUnsafe(1_700_000_000_123);
      const encoded = yield* toFirestore(SeenAt)(FieldValue.arrayRemove(at));
      expect(encoded).toStrictEqual(
        FieldValue.arrayRemove(Timestamp.makeUnsafe(1_700_000_000, 123_000_000)),
      );
      const decoded = yield* fromFirestore(SeenAt)(encoded);
      expect(decoded).toSatisfy(FieldValue.isArrayRemove);
      expect(decoded.elements).toStrictEqual([at]);
    }),
  );

  it.effect("refuses what is not the portable sentinel, such as an SDK's own", () =>
    Effect.gen(function* () {
      const failure = yield* Effect.flip(Schema.decodeUnknownEffect(Tags)(new SdkSentinel()));
      expect(failure).toBeDefined();
    }),
  );
});

describe("ArrayOr", () => {
  const Tags = FirestoreSchema.ArrayOr(Schema.String);
  const encode = toFirestore(Tags);

  it.effect("writes the array it was handed", () =>
    Effect.gen(function* () {
      expect(yield* encode(["a", "b"])).toEqual(["a", "b"]);
    }),
  );

  it.effect("writes either sentinel just as readily", () =>
    Effect.gen(function* () {
      expect(yield* encode(FieldValue.arrayUnion("a"))).toStrictEqual(FieldValue.arrayUnion("a"));
      expect(yield* encode(FieldValue.arrayRemove("a"))).toStrictEqual(FieldValue.arrayRemove("a"));
    }),
  );

  it.effect("decodes the array, which is all a read ever holds", () =>
    Effect.gen(function* () {
      expect(yield* Schema.decodeEffect(Tags)(["a"])).toEqual(["a"]);
    }),
  );
});

describe("a model as JSON", () => {
  class Member extends FirestoreModel.Class<Member>("Member")({ name: Schema.String }) {}
  const Members = Collection.make("members", Member);

  class Visit extends FirestoreModel.Class<Visit>("Visit")({
    at: FirestoreSchema.Timestamp,
    where: FirestoreSchema.GeoPoint,
    by: FirestoreSchema.DocumentReference(Members),
  }) {}

  it.effect("round-trips its timestamp, geopoint and reference", () =>
    Effect.gen(function* () {
      const codec = Schema.toCodecJson(FirestoreModel.extract(Visit, "read"));
      const visit = new Visit({
        at: Timestamp.makeUnsafe(1_700_000_000, 5),
        where: GeoPoint.makeUnsafe(48.1, 11.6),
        by: Members.doc(Members.id.make("alice")),
      });
      const json = yield* Schema.encodeEffect(codec)(visit);
      expect(json).toStrictEqual({
        at: { seconds: 1_700_000_000, nanoseconds: 5 },
        where: { latitude: 48.1, longitude: 11.6 },
        by: "members/alice",
      });
      const decoded = yield* Schema.decodeEffect(codec)(json);
      expect(Equal.equals(decoded.at, visit.at)).toBe(true);
      expect(Equal.equals(decoded.where, visit.where)).toBe(true);
      expect(Equal.equals(decoded.by, visit.by)).toBe(true);
    }),
  );
});

describe("toFormatter", () => {
  it("prints a timestamp, a geopoint and a document path readably", () => {
    const format = Schema.toFormatter(
      Schema.Struct({
        at: FirestoreSchema.Timestamp,
        where: FirestoreSchema.GeoPoint,
        path: FirestoreSchema.DocumentPath,
      }),
    );
    expect(
      format({
        at: Timestamp.makeUnsafe(1_700_000_000, 123_456_789),
        where: GeoPoint.makeUnsafe(52.52, 13.405),
        path: DocumentPath.makeUnsafe("users/alice"),
      }),
    ).toBe(
      '{ "at": 2023-11-14T22:13:20.123456789Z, "where": (52.52, 13.405), "path": users/alice }',
    );
  });
});
