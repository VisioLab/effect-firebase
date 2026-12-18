import { Callable, CallableError } from "@visiolab/effect-firebase/functions";
import { Context, Effect, type Layer, Schema, type Scope } from "effect";
import type { Rpc } from "effect/rpc";
import { describe, expect, test } from "tstyche";

class Greeting extends Context.Service<Greeting, string>()("Greeting") {}

class Clock extends Context.Service<Clock, number>()("Clock") {}

const Greet = Callable.make("greet", {
  payload: { name: Schema.String },
  success: Schema.String,
});

describe("Callable.make", () => {
  test("is an Rpc tagged with the Callable's name", () => {
    expect(Greet._tag).type.toBe<"greet">();
  });

  test("declares one error schema as the Callable's errors", () => {
    const GetUser = Callable.make("users-get", { error: CallableError.NotFound });
    expect<Rpc.Error<typeof GetUser>>().type.toBe<CallableError.NotFound>();
  });

  test("declares an array of error schemas as their union", () => {
    const DeleteUser = Callable.make("users-delete", {
      error: [CallableError.NotFound, CallableError.PermissionDenied],
    });
    expect<Rpc.Error<typeof DeleteUser>>().type.toBe<
      CallableError.NotFound | CallableError.PermissionDenied
    >();
  });

  test("declares no errors without an error schema", () => {
    expect<Rpc.Error<typeof Greet>>().type.toBe<never>();
  });
});

describe("Callable.toLayer", () => {
  test("provides the handler of the Callable", () => {
    const live = Callable.toLayer(Greet, ({ name }) => Effect.succeed(name));
    expect<Layer.Success<typeof live>>().type.toBe<Rpc.Handler<"greet">>();
  });

  test("requires what the handler requires", () => {
    const live = Callable.toLayer(Greet, ({ name }) =>
      Effect.map(Effect.service(Greeting), (greeting) => `${greeting}, ${name}`),
    );
    expect<Layer.Services<typeof live>>().type.toBe<Greeting>();
  });

  test("requires what the build Effect requires, except a Scope", () => {
    const live = Callable.toLayer(
      Greet,
      Effect.gen(function* () {
        yield* Effect.service(Clock);
        yield* Effect.scope;
        return ({ name }: { readonly name: string }) => Effect.succeed(name);
      }),
    );
    expect<Layer.Services<typeof live>>().type.toBe<Clock>();
    expect<Layer.Services<typeof live>>().type.not.toBe<Clock | Scope.Scope>();
  });

  test("a handler that succeeds with the wrong type fails to compile", () => {
    // @ts-expect-error not assignable
    void Callable.toLayer(Greet, () => Effect.succeed(1)); // oxlint-disable-line effecttsgo/any-unknown-in-error-context
  });
});
