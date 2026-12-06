import { applicationDefault, cert, getApps, initializeApp, type App } from "firebase-admin/app";
import { getAuth, type Auth } from "firebase-admin/auth";
import { FirebaseConfigError, publicConfigFromEnv } from "../../lib/firebase-config";

let app: App | undefined;

/**
 * Server-side Firebase Admin. Credentials come only from server environment variables and are never
 * sent to the browser. In emulator mode the Admin SDK talks to FIREBASE_AUTH_EMULATOR_HOST and needs
 * no credentials.
 */
export function adminAuth(): Auth {
  if (!app) {
    const pub = publicConfigFromEnv();
    const serverEmulator = process.env.FIREBASE_AUTH_EMULATOR_HOST?.trim() || null;
    if (pub.emulatorHost) {
      if (serverEmulator !== pub.emulatorHost) {
        throw new FirebaseConfigError(
          "FIREBASE_AUTH_EMULATOR_HOST must match NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST",
        );
      }
      app = getApps()[0] ?? initializeApp({ projectId: pub.projectId });
    } else {
      if (serverEmulator)
        throw new FirebaseConfigError(
          "FIREBASE_AUTH_EMULATOR_HOST is set for a real Firebase project",
        );
      if (process.env.FIREBASE_ADMIN_USE_ADC === "true") {
        // Application Default Credentials, e.g. the Cloud Run service identity. It needs the
        // Firebase Authentication Admin role on this Firebase project; no key is stored anywhere.
        app =
          getApps()[0] ??
          initializeApp({ credential: applicationDefault(), projectId: pub.projectId });
        return getAuth(app);
      }
      const clientEmail = process.env.FIREBASE_CLIENT_EMAIL?.trim();
      // Private keys pasted into env files usually carry escaped newlines.
      const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n");
      if (!clientEmail || !privateKey) {
        throw new FirebaseConfigError(
          "FIREBASE_CLIENT_EMAIL and FIREBASE_PRIVATE_KEY are required for a real Firebase project (or set FIREBASE_ADMIN_USE_ADC=true on Google Cloud)",
        );
      }
      app =
        getApps()[0] ??
        initializeApp({
          credential: cert({ projectId: pub.projectId, clientEmail, privateKey }),
          projectId: pub.projectId,
        });
    }
  }
  return getAuth(app);
}
