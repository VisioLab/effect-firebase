// @effect-diagnostics missingLayerContext:off
import { Collection, FirestoreModel } from "@visiolab/effect-firebase/firestore";
import { DocumentTrigger, FunctionGroup } from "@visiolab/effect-firebase/functions";
import { Functions } from "@visiolab/effect-firebase-functions";
import { Context, Effect, Layer, Schema } from "effect";
import type { CloudFunction } from "firebase-functions/v2";
import type * as Firestore from "firebase-functions/v2/firestore";
import { describe, expect, test } from "tstyche";

class Clock extends Context.Service<Clock, { readonly now: Effect.Effect<Date> }>()("test/Clock") {}

class Author extends FirestoreModel.Class<Author>("Author")({ name: Schema.String }) {}
class Post extends FirestoreModel.Class<Post>("Post")({ title: Schema.String }) {}

const Posts = Collection.make("authors", Author).subcollection("posts", Post);
const OnPostCreated = DocumentTrigger.created("onPostCreated", Posts);
const OnPostCreatedLive = DocumentTrigger.toLayer(OnPostCreated, () => Effect.void);

describe("Functions.make with a Document Trigger", () => {
  test("exports the trigger under its name", () => {
    expect(Functions.make(OnPostCreated, OnPostCreatedLive)).type.toBe<{
      readonly onPostCreated: Functions.DocumentTriggerExport<typeof OnPostCreated>;
    }>();
  });

  test("a Live without the trigger's handler is a type error", () => {
    const OnPostDeleted = DocumentTrigger.deleted("onPostDeleted", Posts);
    const OnPostDeletedLive = DocumentTrigger.toLayer(OnPostDeleted, () => Effect.void);
    // @ts-expect-error not assignable
    Functions.make(OnPostCreated, OnPostDeletedLive);
  });

  test("a Live that leaves a requirement of the handler is a type error", () => {
    const NeedsClock = DocumentTrigger.toLayer(OnPostCreated, () =>
      Effect.asVoid(Effect.service(Clock)),
    );
    // @ts-expect-error not assignable
    Functions.make(OnPostCreated, NeedsClock);
  });

  test("takes the shared options and retry", () => {
    Functions.make(OnPostCreated, OnPostCreatedLive, {
      region: "europe-west1",
      memory: "512MiB",
      timeoutSeconds: 60,
      retry: true,
    });
  });

  test("doesn't take the document, database or onCall options", () => {
    // @ts-expect-error Object literal may only specify known properties
    Functions.make(OnPostCreated, OnPostCreatedLive, { document: "posts/{id}" });
    // @ts-expect-error Object literal may only specify known properties
    Functions.make(OnPostCreated, OnPostCreatedLive, { database: "other" });
    // @ts-expect-error Object literal may only specify known properties
    Functions.make(OnPostCreated, OnPostCreatedLive, { namespace: "other" });
    // @ts-expect-error Object literal may only specify known properties
    Functions.make(OnPostCreated, OnPostCreatedLive, { cors: true });
  });

  test("exports each change with the CloudFunction of its onDocument* provider", () => {
    const OnPostDeleted = DocumentTrigger.deleted("onPostDeleted", Posts);
    const OnPostUpdated = DocumentTrigger.updated("onPostUpdated", Posts);
    const OnPostWritten = DocumentTrigger.written("onPostWritten", Posts);
    expect(
      Functions.make(
        OnPostDeleted,
        DocumentTrigger.toLayer(OnPostDeleted, () => Effect.void),
      ),
    ).type.toBe<{
      readonly onPostDeleted: CloudFunction<
        Firestore.FirestoreEvent<Firestore.QueryDocumentSnapshot | undefined>
      >;
    }>();
    expect(
      Functions.make(
        OnPostUpdated,
        DocumentTrigger.toLayer(OnPostUpdated, () => Effect.void),
      ),
    ).type.toBe<{
      readonly onPostUpdated: CloudFunction<
        Firestore.FirestoreEvent<Firestore.Change<Firestore.QueryDocumentSnapshot> | undefined>
      >;
    }>();
    expect(
      Functions.make(
        OnPostWritten,
        DocumentTrigger.toLayer(OnPostWritten, () => Effect.void),
        {
          retry: true,
        },
      ),
    ).type.toBe<{
      readonly onPostWritten: CloudFunction<
        Firestore.FirestoreEvent<Firestore.Change<Firestore.DocumentSnapshot> | undefined>
      >;
    }>();
  });

  test("a Live of another change's trigger is a type error", () => {
    const OnPostDeleted = DocumentTrigger.deleted("onPostDeleted", Posts);
    // @ts-expect-error not assignable
    Functions.make(OnPostDeleted, OnPostCreatedLive);
  });
});

const OnCreated = DocumentTrigger.created("onCreated", Posts);
const OnDeleted = DocumentTrigger.deleted("onDeleted", Posts);

class PostFunctions extends FunctionGroup.make("posts").add(OnCreated, OnDeleted) {}
class Search extends FunctionGroup.make("search").add(OnCreated) {}

const PostFunctionsLive = Layer.mergeAll(
  DocumentTrigger.toLayer(PostFunctions, "onCreated", () => Effect.void),
  DocumentTrigger.toLayer(PostFunctions, "onDeleted", () => Effect.void),
);

describe("Functions.group", () => {
  test("exports each member by its kind under the group's name", () => {
    expect(Functions.group(PostFunctions, PostFunctionsLive)).type.toBe<{
      readonly posts: {
        readonly onCreated: Functions.DocumentTriggerExport<typeof OnCreated>;
        readonly onDeleted: Functions.DocumentTriggerExport<typeof OnDeleted>;
      };
    }>();
  });

  test("a typo in the destructured export is a type error", () => {
    // @ts-expect-error Property 'post' does not exist
    const { post } = Functions.group(PostFunctions, PostFunctionsLive);
    void post;
  });

  test("a Live without a member's handler is a type error", () => {
    const CreatedOnly = DocumentTrigger.toLayer(PostFunctions, "onCreated", () => Effect.void);
    // @ts-expect-error not assignable
    Functions.group(PostFunctions, CreatedOnly);
  });

  test("the handler of the trigger in no group doesn't serve the member", () => {
    const Live = Layer.mergeAll(
      DocumentTrigger.toLayer(PostFunctions, "onDeleted", () => Effect.void),
      DocumentTrigger.toLayer(OnCreated, () => Effect.void),
    );
    // @ts-expect-error not assignable
    Functions.group(PostFunctions, Live);
  });

  test("the handler of posts.onCreated doesn't serve search.onCreated", () => {
    // @ts-expect-error not assignable
    Functions.group(Search, PostFunctionsLive);
  });

  test("a Live with the handlers of each group serves both", () => {
    const SearchLive = DocumentTrigger.toLayer(Search, "onCreated", () => Effect.void);
    expect(Functions.group(Search, Layer.merge(PostFunctionsLive, SearchLive))).type.toBe<{
      readonly search: { readonly onCreated: Functions.DocumentTriggerExport<typeof OnCreated> };
    }>();
  });

  test("takes options per member, by name", () => {
    Functions.group(PostFunctions, PostFunctionsLive, {
      onCreated: { region: "europe-west1", retry: true },
    });
    // @ts-expect-error Object literal may only specify known properties
    Functions.group(PostFunctions, PostFunctionsLive, { onUpdated: { region: "europe-west1" } });
  });

  test("a trigger member doesn't take cors or the document", () => {
    // @ts-expect-error Object literal may only specify known properties
    Functions.group(PostFunctions, PostFunctionsLive, { onCreated: { cors: true } });
    // @ts-expect-error Object literal may only specify known properties
    Functions.group(PostFunctions, PostFunctionsLive, { onCreated: { document: "posts/{id}" } });
  });
});
