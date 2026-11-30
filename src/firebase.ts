import { initializeApp, type FirebaseApp } from "firebase/app";
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from "firebase/app-check";
import { getFirestore, addDoc, collection, serverTimestamp } from "firebase/firestore";
import { getRemoteConfig, fetchAndActivate, getValue } from "firebase/remote-config";
import { CITIES } from "./domain";

const env = import.meta.env;
export const config = {
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: env.VITE_FIREBASE_APP_ID,
};
export const configured = Boolean(config.apiKey && config.projectId && config.appId);

let app: FirebaseApp | null = null;
export function firebaseApp(): FirebaseApp {
  if (app) return app;
  app = initializeApp(config);
  // App Check protects the AI Logic and Firestore calls. On localhost a debug token
  // (set in .env.local, never committed) is used instead of reCAPTCHA.
  if (location.hostname === "localhost" && env.VITE_APPCHECK_DEBUG_TOKEN) {
    (self as unknown as { FIREBASE_APPCHECK_DEBUG_TOKEN: string }).FIREBASE_APPCHECK_DEBUG_TOKEN = env.VITE_APPCHECK_DEBUG_TOKEN;
  }
  if (env.VITE_RECAPTCHA_SITE_KEY) {
    initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(env.VITE_RECAPTCHA_SITE_KEY), isTokenAutoRefreshEnabled: true });
  }
  return app;
}

export const DEFAULT_COMPLAINT_PROMPT =
  "You write short, polite formal complaints to an Indian city's civic office. You receive a category, a one-line summary and a redacted description (personal details are already replaced by tags like [phone]; never guess them). Write 3 to 4 sentences in {language} and the same in English. Do not add facts, names, numbers or promises that are not in the input.";

export async function remoteSettings() {
  const fallback = { prompt: DEFAULT_COMPLAINT_PROMPT, cities: CITIES };
  if (!configured) return fallback;
  try {
    const rc = getRemoteConfig(firebaseApp());
    rc.settings.minimumFetchIntervalMillis = 3_600_000;
    rc.defaultConfig = { complaint_prompt: DEFAULT_COMPLAINT_PROMPT, city_languages: JSON.stringify(CITIES) };
    await fetchAndActivate(rc);
    const prompt = getValue(rc, "complaint_prompt").asString() || DEFAULT_COMPLAINT_PROMPT;
    let cities = CITIES;
    try { cities = JSON.parse(getValue(rc, "city_languages").asString()); } catch { /* keep defaults */ }
    return { prompt, cities };
  } catch {
    return fallback;
  }
}

export type SavedReport = {
  category: string; city: string; ward: string; summary: string; redacted_text: string;
  complaint_local: string; complaint_en: string; sources: { triage: string; complaint: string };
};
/** Saves only redacted fields: no name, phone, email, photo or exact location. */
export async function saveReport(r: SavedReport) {
  const db = getFirestore(firebaseApp());
  const ref = await addDoc(collection(db, "reports"), { ...r, created_at: serverTimestamp() });
  return ref.id;
}
