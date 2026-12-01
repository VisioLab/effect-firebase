/**
 * Reads what the fixture records at the paths `@visiolab/functions-fixture/records`
 * exports: files of JSON lines that it appends to and never truncates.
 */
import { existsSync, readFileSync } from "node:fs";
import { Array, Data, type Duration, Effect, Option, Schedule, String, pipe } from "effect";

/** No line of the file at `path` matched yet. */
export class NoMatchingLine extends Data.TaggedError("NoMatchingLine")<{
  readonly path: string;
}> {}

/** Every line of the JSON-lines file at `path`, parsed. None when it doesn't exist yet. */
export const readLines = <A>(path: string): ReadonlyArray<A> =>
  existsSync(path)
    ? pipe(
        readFileSync(path, "utf8"),
        String.split("\n"),
        Array.filter(String.isNonEmpty),
        Array.map((line) => JSON.parse(line) as A),
      )
    : [];

/**
 * Waits for the first line of the file at `path` that `match` accepts, for
 * what the fixture records after the test's own request returns, such as the
 * events its triggers receive. Fails after `timeout`: the first event of a
 * trigger also starts its worker.
 */
export const waitForLine = <A>(
  path: string,
  match: (line: A) => boolean,
  timeout: Duration.Input = "20 seconds",
): Effect.Effect<A, NoMatchingLine> => waitForPick(path, Option.liftPredicate(match), timeout);

/**
 * Waits for the first line of the file at `path` that `pick` takes something
 * out of, as {@link waitForLine} waits for one it accepts, and returns what it
 * took.
 */
export const waitForPick = <A, B>(
  path: string,
  pick: (line: A) => Option.Option<B>,
  timeout: Duration.Input = "20 seconds",
): Effect.Effect<B, NoMatchingLine> =>
  Effect.suspend(() =>
    Effect.fromOption(
      Array.findFirst(readLines<A>(path), pick),
      () => new NoMatchingLine({ path }),
    ),
  ).pipe(
    Effect.retry({ schedule: Schedule.spaced("100 millis") }),
    Effect.timeoutOrElse({
      duration: timeout,
      orElse: () => Effect.fail(new NoMatchingLine({ path })),
    }),
  );
