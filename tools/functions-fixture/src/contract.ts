import { Schema } from "effect";
import { Rpc, RpcGroup } from "effect/rpc";
import { Collection, FirestoreModel } from "@visiolab/effect-firebase/firestore";
import {
  Callable,
  CallableError,
  CallableMiddleware,
  Caller,
  DocumentTrigger,
  FunctionGroup,
} from "@visiolab/effect-firebase/functions";

export const Greet = Callable.make("greet", {
  payload: { name: Schema.String, at: Schema.Date },
  success: Schema.Struct({ message: Schema.String, nextDay: Schema.Date }),
});

export const LayerBuilds = Callable.make("layerBuilds", {
  success: Schema.Struct({ builds: Schema.Finite }),
});

export const User = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  birthday: Schema.Date,
});

export const CreateUser = Callable.make("create", {
  payload: { name: Schema.String, birthday: Schema.Date },
  success: User,
});

export const GetUser = Callable.make("get", {
  payload: { id: Schema.String },
  success: Schema.Struct({ id: Schema.String, servedBy: Schema.String }),
});

export const DeleteUser = Callable.make("delete", { payload: { id: Schema.String } });

export class Users extends FunctionGroup.make("users").add(CreateUser, GetUser, DeleteUser) {}

export class Admins extends FunctionGroup.make("admins").add(GetUser) {}

export const Me = Callable.make("me", { success: Schema.String }).middleware(Caller.Authenticated);

export class Accounts extends FunctionGroup.make("accounts").add(
  GetUser.middleware(Caller.Authenticated),
  Me,
) {}

const BuiltBy = Schema.Struct({ target: Schema.String, builds: Schema.Finite });

export class Workers extends FunctionGroup.make("workers").add(
  Callable.make("first", { success: BuiltBy }),
  Callable.make("second", { success: BuiltBy }),
) {}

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

export const Fail = Callable.make("fail", {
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
  error: [
    NameTaken,
    Banned.pipe(Callable.errorCode("permission-denied")),
    Unexplained,
    CallableError.NotFound,
    TooSlow,
  ],
});

export const Sleep = Callable.make("sleep", { payload: { millis: Schema.Finite } });

export const RpcCallables = RpcGroup.make(
  Rpc.make("greet", { payload: Greet.payload, success: Greet.success }),
  Rpc.make("fail", {
    payload: Fail.payload,
    error: Schema.Union([
      NameTaken,
      Banned.pipe(Callable.errorCode("permission-denied")),
      Unexplained,
      CallableError.NotFound,
      TooSlow,
    ]),
  }),
  Rpc.make("sleep", { payload: Sleep.payload }),
);

export const Flaky = Callable.make("flaky", {
  success: Schema.Struct({ builds: Schema.Finite }),
});

export class Failing extends FunctionGroup.make("failing").add(Fail) {}

export const WhoAmI = Callable.make("whoAmI", {
  payload: { greeting: Schema.String },
  success: Schema.String,
}).middleware(Caller.Authenticated);

export const Traced = Callable.make("traced", { payload: { callId: Schema.String } });

export class Tracing extends FunctionGroup.make("tracing").add(Traced) {}

export const Logged = Callable.make("logged", { payload: { callId: Schema.String } });

export const BrokenBuild = Callable.make("brokenBuild");

export class Audit extends CallableMiddleware.Service<Audit>()("Audit") {}

export const Audited = Callable.make("audited", { payload: { callId: Schema.String } })
  .middleware(Caller.Authenticated)
  .middleware(Audit);

export const RequestHeader = Callable.make("requestHeader", {
  success: Schema.NullOr(Schema.String),
});

export class Author extends FirestoreModel.Class<Author>("Author")({ name: Schema.String }) {}

export class Post extends FirestoreModel.Class<Post>("Post")({
  title: Schema.String,
  publishedAt: FirestoreModel.Timestamp(Schema.DateTimeUtc),
}) {}

export const Authors = Collection.make("authors", Author);

export const Posts = Authors.subcollection("posts", Post);

export const OnPostCreated = DocumentTrigger.created("onPostCreated", Posts);

export const ShoutTitle = Callable.make("shout", {
  payload: { title: Schema.String },
  success: Schema.String,
});

export const OnCreated = DocumentTrigger.created("onCreated", Posts);

export class PostFunctions extends FunctionGroup.make("posts").add(ShoutTitle, OnCreated) {}

export const OnPostDeleted = DocumentTrigger.deleted("onPostDeleted", Posts);

export const OnPostUpdated = DocumentTrigger.updated("onPostUpdated", Posts);

export const OnPostWritten = DocumentTrigger.written("onPostWritten", Posts);

export class Task extends FirestoreModel.Class<Task>("Task")({
  firstAttempt: Schema.Literals(["succeed", "fail", "die", "interrupt"]),
}) {}

export const Tasks = Collection.make("tasks", Task);

export const OnTaskCreated = DocumentTrigger.created("onTaskCreated", Tasks);
