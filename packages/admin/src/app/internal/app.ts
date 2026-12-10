import { Array, Effect } from "effect";
import { App as PortableApp } from "@visiolab/effect-firebase/app";
import * as Admin from "firebase-admin/app";
import type * as App from "../App.ts";

/** @internal */
export interface Initialized {
  readonly app: App.App;
  readonly owned: boolean;
}

/** @internal */
export const initialize = (options?: Admin.AppOptions, name?: string): Initialized => {
  const owned = !Array.some(
    Admin.getApps(),
    (app) => app.name === (name ?? PortableApp.defaultAppName),
  );
  return { app: Admin.initializeApp(options, name), owned };
};

/** @internal */
export const release = ({ app, owned }: Initialized): Effect.Effect<void> =>
  owned
    ? Effect.tryPromise(() => Admin.deleteApp(app)).pipe(
        Effect.ignore({
          log: "Warn",
          message: `Failed to delete the Firebase Admin SDK app "${app.name}"`,
        }),
      )
    : Effect.void;
