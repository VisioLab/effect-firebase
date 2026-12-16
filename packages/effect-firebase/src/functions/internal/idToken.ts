/** @internal */
import { Clock, Effect, Option, Predicate, Result, Schema, String as String_ } from "effect";
import type { Signature } from "effect/crypto";
import { Base64Url } from "effect/encoding";
import { type Jwks, Jwt } from "effect/jose";
import type * as Caller from "../Caller.ts";

const reject = (reason: string) => Effect.fail(reason);

const issuerOf = (projectId: string) => `https://securetoken.google.com/${projectId}`;

const decodeJsonObject = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown)),
);

const decodeSegment = (segment: string) =>
  Result.match(Base64Url.decodeString(segment), {
    onFailure: () => Option.none(),
    onSuccess: decodeJsonObject,
  });

const isPastOrNow = (value: unknown, now: number) => Predicate.isNumber(value) && value <= now;

/** @internal */
export const checkClaims = (
  projectId: string,
  claims: Readonly<Record<string, unknown>>,
  now: number,
): Effect.Effect<string, string> => {
  const { sub } = claims;
  if (claims["aud"] !== projectId) return reject(`The ID token's aud isn't ${projectId}`);
  if (claims["iss"] !== issuerOf(projectId))
    return reject(`The ID token's iss isn't ${issuerOf(projectId)}`);
  if (!Predicate.isString(sub) || sub.length === 0) return reject("The ID token has no sub");
  if (sub.length > 128) return reject("The ID token's sub is longer than 128 characters");
  if (!Predicate.isNumber(claims["exp"]) || claims["exp"] <= now)
    return reject("The ID token has expired");
  if (!isPastOrNow(claims["iat"], now)) return reject("The ID token's iat isn't in the past");
  if (!isPastOrNow(claims["auth_time"], now))
    return reject("The ID token's auth_time isn't in the past");
  return Effect.succeed(sub);
};

/** @internal */
export const nowInSeconds: Effect.Effect<number> = Effect.map(Clock.currentTimeMillis, (millis) =>
  Math.floor(millis / 1000),
);

/** @internal */
export const verifyUnsigned = (
  projectId: string,
  token: string,
): Effect.Effect<Caller.Caller, string> => {
  const segments = String_.split(token, ".");
  if (!Predicate.isTupleOf(segments, 3)) return reject("The ID token isn't a JWT");
  const [header, payload] = segments;
  return Option.match(Option.all([decodeSegment(header), decodeSegment(payload)]), {
    onNone: () => reject("The ID token isn't a JWT"),
    onSome: ([header, claims]) =>
      header["alg"] !== "none"
        ? reject(`The ID token is signed with ${String(header["alg"])}, not unsigned`)
        : Effect.flatMap(nowInSeconds, (now) =>
            Effect.map(checkClaims(projectId, claims, now), (uid) => ({
              uid,
              token: claims,
              rawToken: token,
            })),
          ),
  });
};

/** @internal */
export const googleJwksUrl =
  "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";

const Claims = Schema.Record(Schema.String, Schema.Unknown);

/** @internal */
export const verifySigned = (
  projectId: string,
  token: string,
): Effect.Effect<Caller.Caller, string, Jwks.Jwks | Signature.Signature> =>
  Jwt.verifyWithKeySet(Claims, token, {
    algorithms: ["RS256"],
    issuer: issuerOf(projectId),
    audience: projectId,
  }).pipe(
    Effect.mapError(({ message }) => message),
    Effect.flatMap(({ claims }) =>
      Effect.flatMap(nowInSeconds, (now) =>
        Effect.map(checkClaims(projectId, claims, now), (uid) => ({
          uid,
          token: claims,
          rawToken: token,
        })),
      ),
    ),
  );

/** @internal */
export const mintUnsigned = (options: {
  readonly projectId: string;
  readonly uid: string;
  readonly claims?: Readonly<Record<string, unknown>> | undefined;
}): Effect.Effect<string> =>
  Effect.map(nowInSeconds, (now) => {
    const header = { alg: "none", typ: "JWT" };
    const claims = {
      ...options.claims,
      iss: issuerOf(options.projectId),
      aud: options.projectId,
      sub: options.uid,
      user_id: options.uid,
      auth_time: now,
      iat: now,
      exp: now + 3600,
      firebase: { identities: {}, sign_in_provider: "custom" },
    };
    return `${Base64Url.encode(JSON.stringify(header))}.${Base64Url.encode(JSON.stringify(claims))}.`;
  });
