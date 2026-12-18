import { describe, expect, it } from "@effect/vitest";
import { Array, Effect, Layer, Logger, Option, Redacted, Schema, String } from "effect";
import { SecureRandom, Signature } from "effect/crypto";
import { Base64Url } from "effect/encoding";
import { HttpClient, HttpClientResponse, HttpEffect } from "effect/http";
import { Jwk, Jwt } from "effect/jose";
import { Rpc, RpcGroup } from "effect/rpc";
import * as Authenticated from "../../src/functions/Authenticated.ts";
import * as CallableServer from "../../src/functions/CallableServer.ts";
import * as Caller from "../../src/functions/Caller.ts";
import * as IdToken from "../../src/functions/IdToken.ts";
import * as IdTokenVerifier from "../../src/functions/IdTokenVerifier.ts";

const projectId = "demo-effect-firebase";

const googleJwksUrl =
  "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";

const CryptoLive = Signature.layerWebCrypto.pipe(Layer.provide(SecureRandom.layerWebCrypto));

const Claims = Schema.Record(Schema.String, Schema.Unknown);

const Users = RpcGroup.make(
  Rpc.make("whoAmI", { success: Schema.String }).middleware(Authenticated.Authenticated),
).prefix("users-");

const UsersLive = Users.toLayer({
  "users-whoAmI": () => Effect.map(Effect.service(Caller.Caller), ({ uid }) => uid),
});

const servingJwks = (keys: ReadonlyArray<Jwk.PublicJwk>) =>
  Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make((request) =>
      Effect.succeed(
        HttpClientResponse.fromWeb(
          request,
          request.url === googleJwksUrl
            ? new Response(JSON.stringify({ keys }), {
                status: 200,
                headers: { "content-type": "application/json" },
              })
            : new Response("Not Found", { status: 404 }),
        ),
      ),
    ),
  );

const signingKey = Effect.flatMap(
  Jwk.generateKeyPair({ algorithm: "RS256", kid: "google-1" }),
  (pair) =>
    Effect.map(Jwk.importPrivate(pair.privateKey, "RS256"), (privateKey) => ({
      publicJwk: pair.publicKey,
      privateKey,
    })),
);

const validClaims = (now: number) => ({
  iss: `https://securetoken.google.com/${projectId}`,
  aud: projectId,
  sub: "ada",
  iat: now - 10,
  auth_time: now - 10,
  exp: now + 3600,
  firebase: { sign_in_provider: "password" },
});

const signed = (claims: Record<string, unknown>, key: Jwk.PrivateKey) =>
  Effect.map(Jwt.sign(Claims, claims, key), Redacted.value);

const nowInSeconds = Effect.map(
  Effect.clockWith((clock) => clock.currentTimeMillis),
  (millis) => Math.floor(millis / 1000),
);

const answerTo = (token: string, publicJwks: ReadonlyArray<Jwk.PublicJwk>) =>
  Effect.gen(function* () {
    const lines: Array<string> = [];
    const capture = Logger.make(({ message }) => {
      lines.push(globalThis.String(message));
    });
    const httpEffect = yield* CallableServer.toHttpEffect(Users, "users-whoAmI");
    const context = yield* Effect.context<never>().pipe(Effect.provide(Logger.layer([capture])));
    const handler = HttpEffect.toWebHandler(httpEffect);
    const response = yield* Effect.promise(() =>
      handler(
        new Request("http://localhost/users-whoAmI", {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
          body: JSON.stringify({ data: null }),
        }),
        context,
      ),
    );
    const body: unknown = yield* Effect.promise(() => response.json());
    return { status: response.status, body, logged: Array.join(lines, "\n") };
  }).pipe(
    Effect.scoped,
    Effect.provide(
      Layer.merge(
        UsersLive,
        Authenticated.layer.pipe(
          Layer.provide(IdTokenVerifier.layer({ projectId })),
          Layer.provide(servingJwks(publicJwks)),
        ),
      ),
    ),
  );

const unauthenticatedBody = {
  error: {
    status: "UNAUTHENTICATED",
    message: "Unauthenticated",
    details: { _tag: "Unauthenticated", message: "Unauthenticated" },
  },
};

const rejection = (token: string, publicJwks: ReadonlyArray<Jwk.PublicJwk>) =>
  Effect.map(answerTo(token, publicJwks), ({ status, body, logged }) => {
    expect({ status, body }).toEqual({ status: 401, body: unauthenticatedBody });
    return logged;
  });

describe("IdTokenVerifier.layer", () => {
  it.live("gives the handler the Caller named by a token Google's key signed", () =>
    Effect.gen(function* () {
      const { publicJwk, privateKey } = yield* signingKey;
      const token = yield* signed(validClaims(yield* nowInSeconds), privateKey);
      const answer = yield* answerTo(token, [publicJwk]);
      expect({ status: answer.status, body: answer.body }).toEqual({
        status: 200,
        body: { result: "ada" },
      });
    }).pipe(Effect.provide(CryptoLive)),
  );

  it.live("rejects an expired token", () =>
    Effect.gen(function* () {
      const { publicJwk, privateKey } = yield* signingKey;
      const now = yield* nowInSeconds;
      const token = yield* signed({ ...validClaims(now), exp: now - 1 }, privateKey);
      expect(yield* rejection(token, [publicJwk])).toMatch(/exp/);
    }).pipe(Effect.provide(CryptoLive)),
  );

  it.live("rejects a token for another project", () =>
    Effect.gen(function* () {
      const { publicJwk, privateKey } = yield* signingKey;
      const now = yield* nowInSeconds;
      const wrongAud = yield* signed({ ...validClaims(now), aud: "another-project" }, privateKey);
      const wrongIss = yield* signed(
        { ...validClaims(now), iss: "https://securetoken.google.com/another-project" },
        privateKey,
      );
      expect(yield* rejection(wrongAud, [publicJwk])).toMatch(/aud/);
      expect(yield* rejection(wrongIss, [publicJwk])).toMatch(/iss/);
    }).pipe(Effect.provide(CryptoLive)),
  );

  it.live("rejects a token signed by a key not in Google's set", () =>
    Effect.gen(function* () {
      const google = yield* signingKey;
      const impostor = yield* signingKey;
      const token = yield* signed(validClaims(yield* nowInSeconds), impostor.privateKey);
      expect(yield* rejection(token, [google.publicJwk])).toMatch(/signature/i);
    }).pipe(Effect.provide(CryptoLive)),
  );

  it.live("rejects a token signed with another algorithm than RS256", () =>
    Effect.gen(function* () {
      const google = yield* signingKey;
      const pair = yield* Jwk.generateKeyPair({ algorithm: "ES256", kid: "google-1" });
      const es256 = yield* Jwk.importPrivate(pair.privateKey, "ES256");
      const token = yield* signed(validClaims(yield* nowInSeconds), es256);
      expect(yield* rejection(token, [google.publicJwk, pair.publicKey])).toMatch(/algorithm/i);
    }).pipe(Effect.provide(CryptoLive)),
  );

  it.live("rejects the emulator's unsigned token", () =>
    Effect.gen(function* () {
      const { publicJwk } = yield* signingKey;
      const unsigned = yield* Effect.flatMap(
        Effect.service(IdToken.IdToken),
        ({ get }) => get,
      ).pipe(
        Effect.map(Option.getOrThrow),
        Effect.provide(IdToken.layerEmulator({ projectId, uid: "ada" })),
      );
      expect(yield* rejection(unsigned, [publicJwk])).toMatch(/protected header/);
    }).pipe(Effect.provide(CryptoLive)),
  );

  it.live("rejects an empty or overlong sub", () =>
    Effect.gen(function* () {
      const { publicJwk, privateKey } = yield* signingKey;
      const now = yield* nowInSeconds;
      const empty = yield* signed({ ...validClaims(now), sub: "" }, privateKey);
      const overlong = yield* signed(
        { ...validClaims(now), sub: String.repeat("a", 129) },
        privateKey,
      );
      expect(yield* rejection(empty, [publicJwk])).toMatch(/sub/);
      expect(yield* rejection(overlong, [publicJwk])).toMatch(/sub/);
    }).pipe(Effect.provide(CryptoLive)),
  );

  it.live("rejects an iat or auth_time in the future", () =>
    Effect.gen(function* () {
      const { publicJwk, privateKey } = yield* signingKey;
      const now = yield* nowInSeconds;
      const futureIat = yield* signed({ ...validClaims(now), iat: now + 60 }, privateKey);
      const futureAuthTime = yield* signed(
        { ...validClaims(now), auth_time: now + 60 },
        privateKey,
      );
      expect(yield* rejection(futureIat, [publicJwk])).toMatch(/iat/);
      expect(yield* rejection(futureAuthTime, [publicJwk])).toMatch(/auth_time/);
    }).pipe(Effect.provide(CryptoLive)),
  );

  it.live("rejects a token issued more than an hour ago", () =>
    Effect.gen(function* () {
      const { publicJwk, privateKey } = yield* signingKey;
      const now = yield* nowInSeconds;
      const token = yield* signed({ ...validClaims(now), iat: now - 3601 }, privateKey);
      expect(yield* rejection(token, [publicJwk])).toMatch(/iat/);
    }).pipe(Effect.provide(CryptoLive)),
  );

  it.live("logs a malformed token's rejection without the token's content", () =>
    Effect.gen(function* () {
      const { publicJwk, privateKey } = yield* signingKey;
      const [header, , signature] = String.split(
        yield* signed(validClaims(yield* nowInSeconds), privateKey),
        ".",
      );
      const undecodable = "eyJzdWIiOiJhZGEifQ!";
      const notJson = Base64Url.encode("secret-payload-text");
      const logged = yield* Effect.forEach(
        [`${header}.${undecodable}.${signature}`, `${header}.${notJson}.${signature}`],
        (token) => rejection(token, [publicJwk]),
      );
      expect(Array.join(logged, "\n")).not.toMatch(/eyJzdWIiOiJhZGEifQ|secret-payload-text/);
      expect(Array.join(logged, "\n")).not.toContain(notJson);
    }).pipe(Effect.provide(CryptoLive)),
  );
});
