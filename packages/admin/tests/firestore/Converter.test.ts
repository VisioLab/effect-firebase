import { describe, expect, it } from "@effect/vitest";
import { Effect, Equal, Layer, Schema } from "effect";
import * as Collection from "@visiolab/effect-firebase/firestore/Collection";
import * as DocumentSnapshot from "@visiolab/effect-firebase/firestore/DocumentSnapshot";
import { Firestore } from "@visiolab/effect-firebase/firestore/Firestore";
import * as FirestoreModel from "@visiolab/effect-firebase/firestore/FirestoreModel";
import * as FirestoreSchema from "@visiolab/effect-firebase/firestore/FirestoreSchema";
import * as Admin from "firebase-admin/firestore";
import * as App from "../../src/app/App.ts";
import * as AdminFirestore from "../../src/firestore/AdminFirestore.ts";
import * as AdminFirestoreValue from "../../src/firestore/AdminFirestoreValue.ts";
import { clear } from "./emulator.ts";

const projectId = "demo-admin-converter";

// A named app keeps each run independent of whatever the default app is, and of
// the apps the other suites register.
const layer = AdminFirestore.layer().pipe(
  Layer.provideMerge(App.layer({ projectId }, "converter")),
);

class Post extends FirestoreModel.Class<Post>("Post")({
  title: Schema.String,
  views: Schema.Finite,
}) {}

const Posts = Collection.make("posts", Post);

class Member extends FirestoreModel.Class<Member>("Member")({ name: Schema.String }) {}

const Members = Collection.make("members", Member);

class Team extends FirestoreModel.Class<Team>("Team")({
  owner: FirestoreSchema.DocumentReference(Members),
}) {}

const Teams = Collection.make("teams", Team);

/** The Admin Firestore in context, once every document of the project is deleted. */
const fresh = clear(projectId).pipe(Effect.andThen(AdminFirestore.AdminFirestore));

/**
 * What `run` throws, synchronously or as a rejection. A `run` that throws
 * nothing is a defect.
 */
const thrown = (run: () => unknown) =>
  Effect.promise(async () => {
    try {
      await run();
    } catch (error) {
      return error;
    }
    throw new Error("Expected it to throw");
  });

describe("toConverter", () => {
  it.effect("reads a document through the SDK into the model's read type", () =>
    Effect.gen(function* () {
      const { instance } = yield* fresh;
      yield* Effect.promise(() => instance.doc("posts/hello").set({ title: "Hello", views: 3 }));

      const snapshot = yield* Effect.promise(() =>
        instance
          .doc("posts/hello")
          .withConverter(AdminFirestoreValue.toConverter(instance, Posts))
          .get(),
      );

      const post = snapshot.data();
      expect(post).toBeInstanceOf(Post);
      expect(post).toEqual(new Post({ title: "Hello", views: 3 }));
    }).pipe(Effect.provide(layer)),
  );

  it.effect("reads the documents a query returns into the model", () =>
    Effect.gen(function* () {
      const { instance } = yield* fresh;
      yield* Effect.promise(() => instance.doc("posts/a").set({ title: "A", views: 1 }));
      yield* Effect.promise(() => instance.doc("posts/b").set({ title: "B", views: 2 }));

      const snapshot = yield* Effect.promise(() =>
        instance
          .collection("posts")
          .withConverter(AdminFirestoreValue.toConverter(instance, Posts))
          .where("views", ">", 1)
          .get(),
      );

      expect(snapshot.docs.map((doc) => doc.data())).toEqual([new Post({ title: "B", views: 2 })]);
    }).pipe(Effect.provide(layer)),
  );

  it.effect("writes what the Firestore service reads back equal", () =>
    Effect.gen(function* () {
      const { instance } = yield* fresh;
      const post = new Post({ title: "Hello", views: 3 });

      yield* Effect.promise(() =>
        instance
          .doc("posts/hello")
          .withConverter(AdminFirestoreValue.toConverter(instance, Posts))
          .set(post),
      );

      const snapshot = yield* (yield* Firestore).getDoc(Posts.doc(Posts.id.make("hello")));
      expect(DocumentSnapshot.isExisting(snapshot)).toBe(true);
      if (DocumentSnapshot.isExisting(snapshot)) expect(yield* snapshot.data).toEqual(post);
    }).pipe(Effect.provide(layer)),
  );

  it.effect("round-trips a reference to another collection", () =>
    Effect.gen(function* () {
      const { instance } = yield* fresh;
      const converter = AdminFirestoreValue.toConverter(instance, Teams);
      const owner = Members.doc(Members.id.make("alice"));

      yield* Effect.promise(() =>
        instance.doc("teams/core").withConverter(converter).set(new Team({ owner })),
      );
      const raw = yield* Effect.promise(() => instance.doc("teams/core").get());
      const read = yield* Effect.promise(() =>
        instance.doc("teams/core").withConverter(converter).get(),
      );

      // Written as the SDK's own reference, into the database it was handed.
      expect(raw.get("owner")).toBeInstanceOf(Admin.DocumentReference);
      expect(Equal.equals(read.data()?.owner, owner)).toBe(true);
    }).pipe(Effect.provide(layer)),
  );

  it.effect("throws the SchemaError of a document that does not match the model", () =>
    Effect.gen(function* () {
      const { instance } = yield* fresh;
      yield* Effect.promise(() => instance.doc("posts/bad").set({ title: 1, views: 3 }));
      const snapshot = yield* Effect.promise(() =>
        instance
          .doc("posts/bad")
          .withConverter(AdminFirestoreValue.toConverter(instance, Posts))
          .get(),
      );

      expect(yield* thrown(() => snapshot.data())).toMatchObject({ _tag: "SchemaError" });
    }).pipe(Effect.provide(layer)),
  );

  it.effect("refuses a document of another collection", () =>
    Effect.gen(function* () {
      const { instance } = yield* fresh;
      yield* Effect.promise(() => instance.doc("members/alice").set({ title: "A", views: 1 }));
      const snapshot = yield* Effect.promise(() =>
        instance
          .doc("members/alice")
          .withConverter(AdminFirestoreValue.toConverter(instance, Posts))
          .get(),
      );

      expect(yield* thrown(() => snapshot.data())).toMatchObject({
        _tag: "UndefinedCollectionError",
        path: "members/alice",
        collectionId: "posts",
      });
    }).pipe(Effect.provide(layer)),
  );

  it.effect("refuses a merge set", () =>
    Effect.gen(function* () {
      const { instance } = yield* fresh;
      const ref = instance
        .doc("posts/hello")
        .withConverter(AdminFirestoreValue.toConverter(instance, Posts));

      const error = yield* thrown(() => ref.set({ views: 4 }, { merge: true }));
      expect(String(error)).toMatch(/refuses a set with `merge` or `mergeFields`/);
    }).pipe(Effect.provide(layer)),
  );

  it.effect("refuses an SDK sentinel, which is no model value", () =>
    Effect.gen(function* () {
      const { instance } = yield* fresh;
      const ref = instance
        .doc("posts/hello")
        .withConverter(AdminFirestoreValue.toConverter(instance, Posts));
      // What `WithFieldValue<Post>` lets through: a post with a sentinel for a
      // field. The class's constructor would refuse it, so it is built past that.
      const post: Post = Object.assign(Object.create(Post.prototype), {
        title: Admin.FieldValue.serverTimestamp(),
        views: 1,
      });

      expect(yield* thrown(() => ref.set(post))).toMatchObject({ _tag: "SchemaError" });
    }).pipe(Effect.provide(layer)),
  );
});
