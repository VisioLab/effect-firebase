import { Effect } from "effect";

export const clear = (projectId: string) =>
  Effect.promise(() =>
    fetch(
      `http://${process.env["FIRESTORE_EMULATOR_HOST"]}/emulator/v1/projects/${projectId}/databases/(default)/documents`,
      { method: "DELETE" },
    ),
  ).pipe(
    Effect.flatMap((response) =>
      response.ok
        ? Effect.void
        : Effect.die(new Error(`Failed to clear ${projectId}: ${response.status}`)),
    ),
  );
