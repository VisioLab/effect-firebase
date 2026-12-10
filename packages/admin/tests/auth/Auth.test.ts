import { describe, expect, it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import * as Admin from "firebase-admin/app";
import * as App from "../../src/app/App.ts";
import * as Auth from "../../src/auth/Auth.ts";

const layer = Auth.layer.pipe(Layer.provide(App.layer({ projectId: "demo-auth" }, "auth")));

describe("Auth", () => {
  it.effect("builds on top of the app in context", () =>
    Effect.gen(function* () {
      const auth = yield* Auth.Auth;
      const app = yield* auth.use((auth) => auth.app);
      expect(app.name).toBe("auth");
    }).pipe(Effect.provide(layer)),
  );

  it.effect("carries the Admin SDK error code", () =>
    Effect.gen(function* () {
      const auth = yield* Auth.Auth;

      const error = yield* Effect.flip(auth.getUser(""));

      expect(error._tag).toBe("AuthError");
      expect(error.code).toBe("auth/invalid-uid");
      expect(error.message).toBe('Failed to get the user ""');
    }).pipe(Effect.provide(layer)),
  );

  it.effect("leaves the code off an error the SDK did not raise", () =>
    Effect.gen(function* () {
      const auth = yield* Auth.Auth;

      const error = yield* Effect.flip(
        auth.use(() => {
          throw new Error("boom");
        }),
      );

      expect(error._tag).toBe("AuthError");
      expect(error.code).toBeUndefined();
      expect((error.cause as Error).message).toBe("boom");
    }).pipe(Effect.provide(layer)),
  );

  it.effect("dies rather than failing when the app was already deleted", () =>
    Effect.gen(function* () {
      const deleted = Admin.initializeApp({ projectId: "demo-deleted" }, "deleted");
      yield* Effect.promise(() => Admin.deleteApp(deleted));

      const defect = yield* Effect.provide(
        Auth.Auth,
        Auth.layer.pipe(Layer.provide(Layer.succeed(App.App, deleted))),
      ).pipe(Effect.catchDefect(Effect.succeed));

      expect((defect as Admin.FirebaseError).code).toBe("app/app-deleted");
    }),
  );
});
