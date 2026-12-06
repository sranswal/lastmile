/**
 * Firebase configuration shared by browser and server.
 *
 * Two modes, never mixed:
 *  - Emulator: the project id starts with "demo-" (Firebase's emulator-only convention, which cannot
 *    reach real Firebase resources) and an emulator host is set.
 *  - Real: a real project id and no emulator host.
 * Any other combination is rejected, so a real deployment cannot silently fall back to the emulator.
 */

export interface PublicFirebaseConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  /** "host:port" of the Auth Emulator, only in emulator mode. */
  emulatorHost: string | null;
}

export class FirebaseConfigError extends Error {}

export function resolvePublicConfig(env: {
  apiKey?: string;
  authDomain?: string;
  projectId?: string;
  emulatorHost?: string;
}): PublicFirebaseConfig {
  const projectId = env.projectId?.trim();
  if (!projectId) throw new FirebaseConfigError("NEXT_PUBLIC_FIREBASE_PROJECT_ID is not set");
  const emulatorHost = env.emulatorHost?.trim() || null;
  const isDemo = projectId.startsWith("demo-");
  if (emulatorHost && !isDemo) {
    throw new FirebaseConfigError("The Auth Emulator may only be used with a demo- project id");
  }
  if (!emulatorHost && isDemo) {
    throw new FirebaseConfigError("A demo- project id requires the Auth Emulator host to be set");
  }
  if (!emulatorHost && !env.apiKey?.trim()) {
    throw new FirebaseConfigError("NEXT_PUBLIC_FIREBASE_API_KEY is not set");
  }
  return {
    // The emulator accepts any API key value.
    apiKey: env.apiKey?.trim() || "emulator",
    authDomain: env.authDomain?.trim() || `${projectId}.firebaseapp.com`,
    projectId,
    emulatorHost,
  };
}

/** Next.js inlines NEXT_PUBLIC_ variables only when they are referenced literally. */
export function publicConfigFromEnv(): PublicFirebaseConfig {
  return resolvePublicConfig({
    apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
    authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
    projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    emulatorHost: process.env.NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST,
  });
}
