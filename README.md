# Ward Signal Lens

Report a civic problem with a photo. Personal details are removed **on your device** by Gemini Nano; only a clean report goes to the cloud, where Gemini writes the complaint in your city's language.

Built for #BuildHybridAI 2026 with **Firebase AI Logic hybrid inference**.

## How it works
1. **On device** (`InferenceMode.PREFER_ON_DEVICE`, Gemini Nano in Chrome): the photo and English description are read once. Structured output returns a category from Ward Signal's closed list (`traffic, water, power, waste, other`, an enum, so the model cannot invent one), a one-line summary, and the description with personal details replaced by tags (`[phone]`, `[name]`, `[email]`, `[plate]`, `[house]`).
2. The resident checks and edits the redacted text. A badge shows where the step ran, from the SDK's `inferenceSource`.
3. **In the cloud** (`InferenceMode.ONLY_IN_CLOUD`, Gemini 3.5 Flash-Lite): only the redacted summary, category and ward are sent. Gemini Nano does not write Indian languages, so this step needs the cloud. The app shows exactly what was sent.
4. **Saved** in Firestore: category, city, ward, summary, redacted text and complaint. No name, phone, email, photo or exact location.

**When there is no on-device model** (phones, other browsers), the SDK falls back to the cloud. A deterministic in-browser redactor (`src/redact.ts`) runs *before* that call, and again on every model output, so raw personal details never leave the browser on either path. A final gate refuses to call the cloud if anything personal still looks present.

## Firebase services
Firebase AI Logic (Gemini Developer API, hybrid), App Check (reCAPTCHA v3; debug token on localhost), Cloud Firestore (create-only rules that accept redacted fields only), Remote Config (`complaint_prompt`, `city_languages`), Hosting.

## Run it
```
npm install
cp .env.example .env.local   # add your Firebase web app config
npm run dev                  # http://localhost:5190
npm test                     # redactor and category tests
npm run build && firebase deploy --only hosting,firestore
```
For the on-device path use desktop Chrome 139+ with `chrome://flags/#prompt-api-for-gemini-nano-multimodal-input` enabled (needs a capable GPU or 16 GB RAM and about 22 GB free disk). Tap "Get the on-device model" once to download it.

## Pre-existing work (disclosed)
Ward Signal (aonami.io) existed before the submission period. Reused here: the five-category list, the city-to-language table and an English subset of its keyword classifier (`src/domain.ts`, marked in the file). Everything else in this repo was built during the submission period. The main Ward Signal code base is private and not included.

## Notes
Unofficial, not a government service. Sample photos are CC0 from Wikimedia Commons (`public/samples/CREDITS.md`); sample descriptions are fictional. Local-language complaints are machine drafts.

Licence: Apache-2.0.
