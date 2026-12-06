"use client";

import { getApps, initializeApp } from "firebase/app";
import {
  connectAuthEmulator,
  getAuth,
  inMemoryPersistence,
  setPersistence,
  type Auth,
} from "firebase/auth";
import { publicConfigFromEnv } from "./firebase-config";

let auth: Auth | undefined;

/**
 * Browser Firebase Auth. Only public client configuration is used here. Sign-in state is not kept
 * in the browser: the ID token is exchanged once for an HTTP-only server session cookie.
 */
export async function clientAuth(): Promise<Auth> {
  if (auth) return auth;
  const cfg = publicConfigFromEnv();
  const app =
    getApps()[0] ??
    initializeApp({ apiKey: cfg.apiKey, authDomain: cfg.authDomain, projectId: cfg.projectId });
  auth = getAuth(app);
  if (cfg.emulatorHost)
    connectAuthEmulator(auth, `http://${cfg.emulatorHost}`, { disableWarnings: true });
  await setPersistence(auth, inMemoryPersistence);
  return auth;
}
