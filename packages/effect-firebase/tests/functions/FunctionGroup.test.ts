import { describe, expect, it } from "@effect/vitest";
import { Schema, Struct } from "effect";
import * as Collection from "../../src/firestore/Collection.ts";
import * as FirestoreModel from "../../src/firestore/FirestoreModel.ts";
import * as DocumentTrigger from "../../src/functions/DocumentTrigger.ts";
import * as FunctionGroup from "../../src/functions/FunctionGroup.ts";

class Post extends FirestoreModel.Class<Post>("Post")({ title: Schema.String }) {}

const Posts = Collection.make("posts", Post);

const OnCreated = DocumentTrigger.created("onCreated", Posts);
const OnDeleted = DocumentTrigger.deleted("onDeleted", Posts);

class PostFunctions extends FunctionGroup.make("posts").add(OnCreated, OnDeleted) {}

describe("FunctionGroup", () => {
  it("serves its members under their names", () => {
    expect(PostFunctions.identifier).toBe("posts");
    expect(Struct.keys(PostFunctions.functions)).toEqual(["onCreated", "onDeleted"]);
    expect(PostFunctions.functions.onCreated).toBe(OnCreated);
  });

  it("throws when a name is already taken in the group", () => {
    expect(() => PostFunctions.add(DocumentTrigger.updated("onCreated", Posts))).toThrow(
      'The Function Group "posts" already has a Function named "onCreated"',
    );
  });

  it("throws when a name is taken by a member of another kind", () => {
    const OnCreatedOther = { kind: "Other", name: "onCreated" } as const;
    expect(() => PostFunctions.add(OnCreatedOther)).toThrow(
      'The Function Group "posts" already has a Function named "onCreated"',
    );
  });
});
