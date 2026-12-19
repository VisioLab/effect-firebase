// @effect-diagnostics missingLayerContext:off
import { Collection, FirestoreModel } from "@visiolab/effect-firebase/firestore";
import {
  Authenticated,
  Callable,
  Caller,
  DocumentTrigger,
} from "@visiolab/effect-firebase/functions";
import { FirebaseFunctions } from "@visiolab/effect-firebase-functions";
import { Context, Effect, Schema } from "effect";
import type { CloudFunction } from "firebase-functions/v2";
import type * as Firestore from "firebase-functions/v2/firestore";
import { describe, expect, test } from "tstyche";

class Clock extends Context.Service<Clock, { readonly now: Effect.Effect<Date> }>()("test/Clock") {}

class Author extends FirestoreModel.Class<Author>("Author")({ name: Schema.String }) {}
class Post extends FirestoreModel.Class<Post>("Post")({ title: Schema.String }) {}

const Posts = Collection.make("authors", Author).subcollection("posts", Post);
const OnPostCreated = DocumentTrigger.created("onPostCreated", Posts);
const OnPostCreatedLive = DocumentTrigger.toLayer(OnPostCreated, () => Effect.void);

const CreateUser = Callable.make("users-create", {
  payload: { name: Schema.String },
  success: Schema.String,
});
const CreateUserLive = Callable.toLayer(CreateUser, ({ name }) => Effect.succeed(name));

const DeleteUser = Callable.make("users-delete", { payload: { id: Schema.String } });
const DeleteUserLive = Callable.toLayer(DeleteUser, () => Effect.void);

describe("FirebaseFunctions.empty", () => {
  test("exports nothing", () => {
    expect<keyof typeof FirebaseFunctions.empty>().type.toBe<
      "pipe" | "~@visiolab/effect-firebase-functions/FirebaseFunctions"
    >();
  });
});

describe("FirebaseFunctions.callable", () => {
  test("exports the Callable under its name, nested at each dash", () => {
    const { users } = FirebaseFunctions.empty.pipe(
      FirebaseFunctions.callable(CreateUser, CreateUserLive),
      FirebaseFunctions.callable(DeleteUser, DeleteUserLive),
    );
    expect(users).type.toBe<{
      readonly create: FirebaseFunctions.CallableExport;
      readonly delete: FirebaseFunctions.CallableExport;
    }>();
  });

  test("a Live without the Callable's handler is a type error", () => {
    // @ts-expect-error not assignable
    FirebaseFunctions.callable(CreateUser, DeleteUserLive);
  });

  test("a Live that leaves a requirement of the handler is a type error", () => {
    const NeedsClock = Callable.toLayer(CreateUser, () => Effect.as(Effect.service(Clock), "name"));
    // @ts-expect-error not assignable
    FirebaseFunctions.callable(CreateUser, NeedsClock);
  });

  test("requires no Authenticated for a Callable with Authenticated", () => {
    const WhoAmI = Callable.make("whoAmI", { success: Schema.String }).middleware(
      Authenticated.Authenticated,
    );
    const WhoAmILive = Callable.toLayer(WhoAmI, () =>
      Effect.map(Effect.service(Caller.Caller), (caller) => caller.uid),
    );
    expect(
      FirebaseFunctions.empty.pipe(FirebaseFunctions.callable(WhoAmI, WhoAmILive)).whoAmI,
    ).type.toBe<FirebaseFunctions.CallableExport>();
  });

  test("takes onCall's deploy options, CORS and App Check", () => {
    FirebaseFunctions.callable(CreateUser, CreateUserLive, {
      region: "europe-west1",
      memory: "512MiB",
      cors: ["https://app.example.com"],
      enforceAppCheck: true,
    });
  });

  test("doesn't take authPolicy or heartbeatSeconds", () => {
    // @ts-expect-error Object literal may only specify known properties
    FirebaseFunctions.callable(CreateUser, CreateUserLive, { authPolicy: () => true });
    // @ts-expect-error Object literal may only specify known properties
    FirebaseFunctions.callable(CreateUser, CreateUserLive, { heartbeatSeconds: 10 });
  });
});

describe("FirebaseFunctions.documentTrigger", () => {
  test("exports the trigger under its name with the CloudFunction of its provider", () => {
    expect(
      FirebaseFunctions.empty.pipe(
        FirebaseFunctions.documentTrigger(OnPostCreated, OnPostCreatedLive),
      ).onPostCreated,
    ).type.toBe<
      CloudFunction<Firestore.FirestoreEvent<Firestore.QueryDocumentSnapshot | undefined>>
    >();
  });

  test("a Live without the trigger's handler is a type error", () => {
    const OnPostDeleted = DocumentTrigger.deleted("onPostDeleted", Posts);
    const OnPostDeletedLive = DocumentTrigger.toLayer(OnPostDeleted, () => Effect.void);
    // @ts-expect-error not assignable
    FirebaseFunctions.documentTrigger(OnPostCreated, OnPostDeletedLive);
  });

  test("takes the shared options and retry, not the document or database", () => {
    FirebaseFunctions.documentTrigger(OnPostCreated, OnPostCreatedLive, {
      region: "europe-west1",
      retry: true,
    });
    // @ts-expect-error Object literal may only specify known properties
    FirebaseFunctions.documentTrigger(OnPostCreated, OnPostCreatedLive, { database: "other" });
  });
});

describe("FirebaseFunctions collisions", () => {
  test("a name added twice is a type error", () => {
    FirebaseFunctions.empty.pipe(
      FirebaseFunctions.documentTrigger(OnPostCreated, OnPostCreatedLive),
      // @ts-expect-error collides with the exported
      FirebaseFunctions.documentTrigger(OnPostCreated, OnPostCreatedLive),
    );
  });

  test("a name that another is nested under is a type error", () => {
    const Users = Callable.make("users", { success: Schema.String });
    const UsersLive = Callable.toLayer(Users, () => Effect.succeed("users"));
    FirebaseFunctions.empty.pipe(
      FirebaseFunctions.callable(CreateUser, CreateUserLive),
      // @ts-expect-error collides with the exported
      FirebaseFunctions.callable(Users, UsersLive),
    );
  });
});
