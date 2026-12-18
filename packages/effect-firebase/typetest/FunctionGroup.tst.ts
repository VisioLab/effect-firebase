import { Collection, FirestoreModel } from "@visiolab/effect-firebase/firestore";
import { DocumentTrigger, FunctionGroup } from "@visiolab/effect-firebase/functions";
import { Effect, type Layer, Schema } from "effect";
import { describe, expect, test } from "tstyche";

class Post extends FirestoreModel.Class<Post>("Post")({ title: Schema.String }) {}

const Posts = Collection.make("posts", Post);

const OnCreated = DocumentTrigger.created("onCreated", Posts);
const OnDeleted = DocumentTrigger.deleted("onDeleted", Posts);
const OnUpdated = DocumentTrigger.updated("onUpdated", Posts);

class PostFunctions extends FunctionGroup.make("posts").add(OnCreated, OnDeleted, OnUpdated) {}
class Search extends FunctionGroup.make("search").add(OnCreated) {}

describe("FunctionGroup.make", () => {
  test("keeps the identifier as a literal type", () => {
    expect(PostFunctions.identifier).type.toBe<"posts">();
  });

  test("collects the members added", () => {
    expect<FunctionGroup.Members<typeof PostFunctions>>().type.toBe<
      typeof OnCreated | typeof OnDeleted | typeof OnUpdated
    >();
    expect<FunctionGroup.Names<typeof PostFunctions>>().type.toBe<
      "onCreated" | "onDeleted" | "onUpdated"
    >();
  });

  test("adding to a class adds to the group", () => {
    const More = Search.add(OnDeleted);
    expect<FunctionGroup.Names<typeof More>>().type.toBe<"onCreated" | "onDeleted">();
  });

  test("a group can't be added to a group", () => {
    // @ts-expect-error not assignable
    FunctionGroup.make("all").add(PostFunctions);
  });
});

describe("DocumentTrigger.toLayer with a group", () => {
  test("provides the handler of the member, keyed by the group", () => {
    const layer = DocumentTrigger.toLayer(PostFunctions, "onCreated", () => Effect.void);
    expect(layer).type.toBe<Layer.Layer<DocumentTrigger.Handler<"posts", "onCreated">>>();
  });

  test("a name that isn't a member is a type error", () => {
    // @ts-expect-error not assignable
    DocumentTrigger.toLayer(PostFunctions, "onWritten", () => Effect.void);
  });

  test("the handler of posts.onCreated is not one of search.onCreated", () => {
    const layer = DocumentTrigger.toLayer(PostFunctions, "onCreated", () => Effect.void);
    expect(layer).type.not.toBeAssignableTo<
      Layer.Layer<DocumentTrigger.Handler<"search", "onCreated">>
    >();
  });

  test("the handler of a standalone trigger is not one of a group member", () => {
    const layer = DocumentTrigger.toLayer(OnCreated, () => Effect.void);
    expect(layer).type.not.toBeAssignableTo<
      Layer.Layer<DocumentTrigger.Handler<"posts", "onCreated">>
    >();
  });
});

describe("FunctionGroup middleware", () => {
  test("a group has no middleware", () => {
    expect(FunctionGroup.make("signed")).type.not.toHaveProperty("middleware");
  });
});

const OnSignUp = { kind: "Other", name: "onSignUp" } as const;

class Mixed extends FunctionGroup.make("mixed").add(OnCreated, OnSignUp) {}

describe("FunctionGroup with members of different kinds", () => {
  test("collects the members of every kind", () => {
    expect<FunctionGroup.Names<typeof Mixed>>().type.toBe<"onCreated" | "onSignUp">();
  });

  test("narrows to the members of one kind", () => {
    expect<FunctionGroup.Members<typeof Mixed, DocumentTrigger.Any>>().type.toBe<
      typeof OnCreated
    >();
    expect<FunctionGroup.Names<typeof Mixed, DocumentTrigger.Any>>().type.toBe<"onCreated">();
    expect<
      FunctionGroup.Member<typeof Mixed, "onSignUp", DocumentTrigger.Any>
    >().type.toBe<never>();
  });

  test("DocumentTrigger.toLayer takes only a trigger member's name", () => {
    expect(DocumentTrigger.toLayer(Mixed, "onCreated", () => Effect.void)).type.toBe<
      Layer.Layer<DocumentTrigger.Handler<"mixed", "onCreated">>
    >();
    // @ts-expect-error not assignable
    DocumentTrigger.toLayer(Mixed, "onSignUp", () => Effect.void);
  });
});
