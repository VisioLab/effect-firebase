import { describe, expect, it } from "@effect/vitest";
import { Effect, Record as Record_, Schema } from "effect";
import { Callable } from "@visiolab/effect-firebase/functions";
import * as FirebaseFunctions from "../src/FirebaseFunctions.ts";

const CreateUser = Callable.make("users-create", { success: Schema.String });
const CreateUserLive = Callable.toLayer(CreateUser, () => Effect.succeed("created"));

const DeleteUser = Callable.make("users-delete", {});
const DeleteUserLive = Callable.toLayer(DeleteUser, () => Effect.void);

const Users = Callable.make("users", {});
const UsersLive = Callable.toLayer(Users, () => Effect.void);

describe("FirebaseFunctions", () => {
  it("holds each export at its name, nested at each dash, and nothing else firebase-tools walks", () => {
    const exported = FirebaseFunctions.empty.pipe(
      FirebaseFunctions.callable(CreateUser, CreateUserLive),
      FirebaseFunctions.callable(DeleteUser, DeleteUserLive),
    );
    expect(Record_.keys(exported)).toEqual(["users"]);
    expect(Record_.keys(exported.users)).toEqual(["create", "delete"]);
    expect(exported.users.create.__endpoint.callableTrigger).toEqual({});
  });

  it("leaves the exports it was piped from unchanged", () => {
    const first = FirebaseFunctions.empty.pipe(
      FirebaseFunctions.callable(CreateUser, CreateUserLive),
    );
    first.pipe(FirebaseFunctions.callable(DeleteUser, DeleteUserLive));
    expect(Record_.keys(first.users)).toEqual(["create"]);
    expect(Record_.keys(FirebaseFunctions.empty)).toEqual([]);
  });

  it("throws on a name that collides with an export", () => {
    const withCreate = FirebaseFunctions.empty.pipe(
      FirebaseFunctions.callable(CreateUser, CreateUserLive),
    );
    const addUsers = FirebaseFunctions.callable(Users, UsersLive) as (self: object) => unknown;
    const addCreate = FirebaseFunctions.callable(CreateUser, CreateUserLive) as (
      self: object,
    ) => unknown;
    expect(() => addUsers(withCreate)).toThrow(
      `FirebaseFunctions can't export "users": the name collides with an export`,
    );
    expect(() => addCreate(withCreate)).toThrow(
      `FirebaseFunctions can't export "users-create": the name collides with an export`,
    );
  });
});
