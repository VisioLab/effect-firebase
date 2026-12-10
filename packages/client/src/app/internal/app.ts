import { Array, Effect } from "effect";
import { App as PortableApp } from "@visiolab/effect-firebase/app";
import * as Client from "firebase/app";
import type * as App from "../App.ts";

/** @internal */
export interface Initialized {
  readonly app: App.App;
  readonly owned: boolean;
}

/** @internal */
export const initialize = (options: Client.FirebaseOptions, name?: string): Initialized => {
  const owned = !Array.some(
    Client.getApps(),
    (app) => app.name === (name ?? PortableApp.defaultAppName),
  );
  return { app: Client.initializeApp(options, name), owned };
};

/** @internal */
export const release = ({ app, owned }: Initialized): Effect.Effect<void> =>
  owned
    ? Effect.tryPromise(() => Client.deleteApp(app)).pipe(
        Effect.ignore({
          log: "Warn",
          message: `Failed to delete the Firebase client SDK app "${app.name}"`,
        }),
      )
    : Effect.void;
