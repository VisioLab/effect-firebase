import { Callable, CallableClient, CallableError } from "@visiolab/effect-firebase/functions";
import { Effect, type Scope, Schema } from "effect";
import type { RpcClient, RpcClientError } from "effect/rpc";
import { describe, expect, test } from "tstyche";

const GetUser = Callable.make("users-get", {
  payload: { id: Schema.String },
  success: Schema.String,
  error: CallableError.NotFound,
});

describe("CallableClient.make", () => {
  test("requires the connection and a Scope", () => {
    const handle = CallableClient.make(GetUser);
    expect<Effect.Services<typeof handle>>().type.toBe<RpcClient.Protocol | Scope.Scope>();
  });

  test("makes a handle that takes the Payload and fails with the declared errors", () => {
    const call = Effect.gen(function* () {
      const getUser = yield* CallableClient.make(GetUser);
      return yield* getUser({ id: "ada" });
    });
    expect<Effect.Success<typeof call>>().type.toBe<string>();
    expect<Effect.Error<typeof call>>().type.toBe<
      CallableError.NotFound | RpcClientError.RpcClientError
    >();
  });

  test("a handle called with the wrong Payload fails to compile", () => {
    void Effect.gen(function* () {
      const getUser = yield* CallableClient.make(GetUser);
      // @ts-expect-error not assignable
      yield* getUser({ id: 1 });
    });
  });
});
