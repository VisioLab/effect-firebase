import { describe, expect, it } from "@effect/vitest";
import { Effect, Layer, Schema } from "effect";
import {
  Collection,
  DocumentSnapshot,
  Firestore,
  FirestoreModel,
} from "@visiolab/effect-firebase/firestore";
import * as Admin from "firebase-admin/app";
import { initializeFirestore } from "firebase-admin/firestore";
import * as App from "../../src/app/App.ts";
import * as AdminFirestore from "../../src/firestore/AdminFirestore.ts";
import { clear } from "./emulator.ts";

const layer = AdminFirestore.layer().pipe(
  Layer.provide(App.layer({ projectId: "demo-firestore" }, "firestore")),
);

class Post extends FirestoreModel.Class<Post>("Post")({
  title: Schema.String,
  views: Schema.Finite,
}) {}

const Posts = Collection.make("posts", Post);

class Place extends FirestoreModel.Class<Place>("Place")({
  name: Schema.String,
  billing: FirestoreModel.Optional(FirestoreModel.Struct({ zip: Schema.Finite })),
}) {}

const Places = Collection.make("places", Place);
const hello = Posts.id.make("hello");

describe("Firestore", () => {
  it.effect("builds on top of the app in context", () =>
    Effect.gen(function* () {
      const firestore = yield* Firestore.Firestore;
      expect(typeof firestore.getDoc).toBe("function");
      expect(typeof firestore.getDocs).toBe("function");
    }).pipe(Effect.provide(layer)),
  );

  const opened = (name: string, options: AdminFirestore.Options) =>
    Effect.fn(function* (app: App.App) {
      return yield* Effect.provide(
        Firestore.Firestore,
        AdminFirestore.layer(options).pipe(Layer.provide(Layer.succeed(App.App, app))),
      ).pipe(Effect.catchDefect(Effect.succeed), Effect.withSpan(name));
    });

  it.effect("hands the settings over to the database it opens", () =>
    Effect.gen(function* () {
      const app = Admin.initializeApp({ projectId: "demo-fs-settings" }, "fs-settings");
      initializeFirestore(app, { preferRest: true });

      const reopened = yield* opened("settings", { preferRest: false })(app);

      expect(String(reopened)).toContain("already been called");
      yield* Effect.promise(() => Admin.deleteApp(app));
    }),
  );

  it.effect("opens the database the options name, and leaves the others alone", () =>
    Effect.gen(function* () {
      const app = Admin.initializeApp({ projectId: "demo-fs-database" }, "fs-database");
      initializeFirestore(app, { preferRest: true }, "other");

      const byDefault = yield* opened("default", { preferRest: false })(app);
      expect(byDefault).not.toBeInstanceOf(Error);

      const named = yield* opened("named", { preferRest: false, databaseId: "other" })(app);
      expect(String(named)).toContain("already been called");

      yield* Effect.promise(() => Admin.deleteApp(app));
    }),
  );

  it.effect("asks the caller for nothing the SDK answers for itself", () =>
    Effect.gen(function* () {
      const firestore = yield* Firestore.Firestore;

      const write = firestore.setDoc(Posts.doc(hello), { title: "Hello", views: Number.NaN });

      const error = yield* Effect.flip(write);
      expect(error._tag).toBe("SchemaError");
    }).pipe(Effect.provide(layer)),
  );

  it.effect("stops a document that does not encode before adding it", () =>
    Effect.gen(function* () {
      const firestore = yield* Firestore.Firestore;

      const error = yield* Effect.flip(
        firestore.addDoc(Posts.collection(), { title: "Hello", views: Number.NaN }),
      );
      expect(error._tag).toBe("SchemaError");
    }).pipe(Effect.provide(layer)),
  );

  it.effect("stops a patch that does not encode before updating", () =>
    Effect.gen(function* () {
      const firestore = yield* Firestore.Firestore;

      const update = firestore.updateDoc(Posts.doc(hello), { views: Number.NaN });

      const error = yield* Effect.flip(update);
      expect(error._tag).toBe("SchemaError");
    }).pipe(Effect.provide(layer)),
  );

  it.effect("encodes a patch through the schema its mode names", () =>
    Effect.gen(function* () {
      const firestore = yield* Firestore.Firestore;
      const ref = Places.doc(Places.id.make("a"));

      const patch = { billing: { zip: Number.NaN } };

      const checked = yield* Effect.flip(firestore.updateDoc(ref, patch as never));
      expect(checked._tag).toBe("SchemaError");
      expect(checked.message).not.toContain("Expected a finite number");

      const unchecked = yield* Effect.flip(firestore.updateDoc(ref, patch, { mode: "unchecked" }));
      expect(unchecked._tag).toBe("SchemaError");
      expect(unchecked.message).toContain("Expected a finite number");
    }).pipe(Effect.provide(layer)),
  );

  it.effect("dies rather than failing when the app was already deleted", () =>
    Effect.gen(function* () {
      const deleted = Admin.initializeApp({ projectId: "demo-deleted-firestore" }, "deleted-fs");
      yield* Effect.promise(() => Admin.deleteApp(deleted));

      const defect = yield* Effect.provide(
        Firestore.Firestore,
        AdminFirestore.layer().pipe(Layer.provide(Layer.succeed(App.App, deleted))),
      ).pipe(Effect.catchDefect(Effect.succeed));

      expect(String(defect)).toContain("deleted-fs");
    }),
  );
});

describe("AdminFirestore, against the emulator", () => {
  const projectId = "demo-admin-firestore";
  const adminLayer = AdminFirestore.layer().pipe(
    Layer.provide(App.layer({ projectId }, "admin-firestore")),
  );

  it.effect("is provided as Firestore too, as one and the same object", () =>
    Effect.gen(function* () {
      yield* clear(projectId);
      const admin = yield* AdminFirestore.AdminFirestore;
      const firestore = yield* Firestore.Firestore;

      expect(admin).toBe(firestore);

      yield* firestore.setDoc(Posts.doc(hello), { title: "Hello", views: 1 });
      expect((yield* admin.getDoc(Posts.doc(hello)))._tag).toBe("Existing");
    }).pipe(Effect.provide(adminLayer)),
  );

  it.effect("hands out the Admin SDK's own Firestore, for what the service does not wrap", () =>
    Effect.gen(function* () {
      yield* clear(projectId);
      const admin = yield* AdminFirestore.AdminFirestore;

      yield* Effect.promise(() =>
        admin.instance.doc(`posts/${hello}`).set({ title: "Raw", views: 3 }),
      );
      const snapshot = yield* admin.getDoc(Posts.doc(hello));

      expect(DocumentSnapshot.isExisting(snapshot) && snapshot.raw).toEqual({
        title: "Raw",
        views: 3,
      });
    }).pipe(Effect.provide(adminLayer)),
  );

  it.effect("hands out the database the options name", () =>
    Effect.gen(function* () {
      const admin = yield* AdminFirestore.AdminFirestore;

      expect(admin.instance.databaseId).toBe("other");
    }).pipe(
      Effect.provide(
        AdminFirestore.layer({ databaseId: "other" }).pipe(
          Layer.provide(App.layer({ projectId }, "admin-firestore-other")),
        ),
      ),
    ),
  );
});
