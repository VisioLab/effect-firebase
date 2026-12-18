import {
  Authenticated,
  Callable,
  CallableClient,
  IdToken,
} from "@visiolab/effect-firebase/functions";
import { Effect, Layer, Schema } from "effect";
import { FetchHttpClient } from "effect/http";
import { describe, expect, test } from "tstyche";

const WhoAmI = Callable.make("users-whoAmI", { success: Schema.String }).middleware(
  Authenticated.Authenticated,
);

const ProtocolLive = CallableClient.layer({ projectId: "demo", region: "europe-west1" }).pipe(
  Layer.provide(FetchHttpClient.layer),
);

describe("Authenticated", () => {
  test("CallableClient.make doesn't compile without Authenticated.layerClient", () => {
    const client = CallableClient.make(WhoAmI).pipe(Effect.provide(ProtocolLive), Effect.scoped);
    // @ts-expect-error ForClient
    void Effect.runPromise(client); // oxlint-disable-line effecttsgo/missing-effect-context
  });

  test("CallableClient.make compiles with Authenticated.layerClient", () => {
    const client = CallableClient.make(WhoAmI).pipe(
      Effect.provide(
        Layer.merge(
          ProtocolLive,
          Authenticated.layerClient.pipe(
            Layer.provide(IdToken.layerEmulator({ projectId: "demo", uid: "ada" })),
          ),
        ),
      ),
      Effect.scoped,
    );
    expect<Effect.Services<typeof client>>().type.toBe<never>();
  });
});
