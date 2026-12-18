import { Schema } from "effect";
import { Rpc, RpcGroup } from "effect/rpc";
import { Collection, FirestoreModel } from "@visiolab/effect-firebase/firestore";
import { CallableError, DocumentTrigger, FunctionGroup } from "@visiolab/effect-firebase/functions";

export class NameTaken extends Schema.TaggedError<NameTaken, { readonly brand: unique symbol }>()(
  "NameTaken",
  { username: Schema.String, since: Schema.Date },
  { callableErrorCode: "already-exists" },
) {}

export class Banned extends Schema.TaggedError<Banned, { readonly brand: unique symbol }>()(
  "Banned",
  { message: Schema.String },
) {}

export class Unexplained extends Schema.TaggedError<
  Unexplained,
  { readonly brand: unique symbol }
>()("Unexplained", {}) {}

export class TooSlow extends Schema.TaggedError<TooSlow, { readonly brand: unique symbol }>()(
  "TooSlow",
  {},
  { callableErrorCode: "deadline-exceeded" },
) {}

export const Greet = Rpc.make("greet", {
  payload: { name: Schema.String, at: Schema.Date },
  success: Schema.Struct({ message: Schema.String, nextDay: Schema.Date }),
});

export const Fail = Rpc.make("fail", {
  payload: {
    with: Schema.Literals([
      "NameTaken",
      "Banned",
      "Unexplained",
      "NotFound",
      "TooSlow",
      "defect",
      "interrupt",
    ]),
  },
  error: Schema.Union([
    NameTaken,
    Banned.pipe(CallableError.errorCode("permission-denied")),
    Unexplained,
    CallableError.NotFound,
    TooSlow,
  ]),
});

export const Sleep = Rpc.make("sleep", { payload: { millis: Schema.Finite } });

export const RpcCallables = RpcGroup.make(Greet, Fail, Sleep);

export class Author extends FirestoreModel.Class<Author>("Author")({ name: Schema.String }) {}

export class Post extends FirestoreModel.Class<Post>("Post")({
  title: Schema.String,
  publishedAt: FirestoreModel.Timestamp(Schema.DateTimeUtc),
}) {}

export const Authors = Collection.make("authors", Author);

export const Posts = Authors.subcollection("posts", Post);

export const OnPostCreated = DocumentTrigger.created("onPostCreated", Posts);

export const OnCreated = DocumentTrigger.created("onCreated", Posts);

export class PostFunctions extends FunctionGroup.make("posts").add(OnCreated) {}

export const OnPostDeleted = DocumentTrigger.deleted("onPostDeleted", Posts);

export const OnPostUpdated = DocumentTrigger.updated("onPostUpdated", Posts);

export const OnPostWritten = DocumentTrigger.written("onPostWritten", Posts);

export class Task extends FirestoreModel.Class<Task>("Task")({
  firstAttempt: Schema.Literals(["succeed", "fail", "die", "interrupt"]),
}) {}

export const Tasks = Collection.make("tasks", Task);

export const OnTaskCreated = DocumentTrigger.created("onTaskCreated", Tasks);
