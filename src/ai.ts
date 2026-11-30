import { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode, Schema, type GenerativeModel, type Part } from "firebase/ai";
import { firebaseApp } from "./firebase";
import { CATEGORY_IDS, isCategory, type CategoryId } from "./domain";
import { redact, looksPersonal } from "./redact";

const CLOUD_MODEL = "gemini-3.5-flash-lite";

/** JSON schema for triage. `category` is an enum of Ward Signal's closed list, so the model cannot invent one. */
const TRIAGE_JSON = {
  type: "object",
  properties: {
    category: { type: "string", enum: CATEGORY_IDS },
    summary: { type: "string", description: "One line in English, no personal details" },
    redacted_text: { type: "string", description: "The description with personal details replaced by [phone], [name], [email], [plate], [house]" },
  },
  required: ["category", "summary", "redacted_text"],
};
const TRIAGE_SCHEMA = Schema.object({
  properties: {
    category: Schema.enumString({ enum: [...CATEGORY_IDS] }),
    summary: Schema.string(),
    redacted_text: Schema.string(),
  },
});
const TRIAGE_PROMPT =
  "You triage civic problem reports for an Indian city. Look at the photo and read the description. Return JSON only. " +
  `category must be one of: ${CATEGORY_IDS.join(", ")}. summary is one short English line describing the problem only. ` +
  "redacted_text is the description with every personal detail replaced: phone numbers by [phone], people's names by [name], emails by [email], vehicle plates by [plate], house or flat numbers by [house]. Keep everything else as written.";

let triageModel: GenerativeModel | null = null;
let cloudModel: GenerativeModel | null = null;

function ai() { return getAI(firebaseApp(), { backend: new GoogleAIBackend() }); }

/** Hybrid model: Gemini Nano in Chrome when available, Gemini in the cloud otherwise. */
export function triage(): GenerativeModel {
  if (triageModel) return triageModel;
  triageModel = getGenerativeModel(ai(), {
    mode: InferenceMode.PREFER_ON_DEVICE,
    onDeviceParams: {
      createOptions: { expectedInputs: [{ type: "image" }, { type: "text", languages: ["en"] }] },
      promptOptions: { responseConstraint: TRIAGE_JSON },
    },
    inCloudParams: { model: CLOUD_MODEL, generationConfig: { responseMimeType: "application/json", responseSchema: TRIAGE_SCHEMA } },
  });
  return triageModel;
}
/** Cloud-only model: writes the complaint in the city's language, which Gemini Nano does not support. */
function complaintModel(): GenerativeModel {
  if (cloudModel) return cloudModel;
  cloudModel = getGenerativeModel(ai(), {
    mode: InferenceMode.ONLY_IN_CLOUD,
    inCloudParams: {
      model: CLOUD_MODEL,
      generationConfig: {
        responseMimeType: "application/json",
        responseSchema: Schema.object({ properties: { complaint_local: Schema.string(), complaint_en: Schema.string() } }),
      },
    },
  });
  return cloudModel;
}

export type DeviceState = "available" | "downloadable" | "downloading" | "unavailable" | "unsupported";
/** Chrome's Prompt API availability for image + English input. */
export async function deviceState(): Promise<DeviceState> {
  const LM = (self as unknown as { LanguageModel?: { availability: (o: unknown) => Promise<string> } }).LanguageModel;
  if (!LM) return "unsupported";
  try {
    const a = await LM.availability({ expectedInputs: [{ type: "image" }, { type: "text", languages: ["en"] }] });
    return (["available", "downloadable", "downloading", "unavailable"].includes(a) ? a : "unavailable") as DeviceState;
  } catch { return "unavailable"; }
}

export type Triage = { category: CategoryId | null; summary: string; redacted_text: string; source: string; removedLocally: string[]; raw: string };

async function imagePart(file: Blob): Promise<Part> {
  const b64 = await new Promise<string>((res, rej) => {
    const r = new FileReader(); r.onload = () => res(String(r.result).split(",")[1]); r.onerror = rej; r.readAsDataURL(file);
  });
  return { type: "inlineData", inlineData: { mimeType: file.type || "image/jpeg", data: b64 } } as Part;
}

/**
 * Step 1. On device when possible. If the SDK falls back to the cloud (phones, other
 * browsers), the deterministic redactor runs FIRST so the cloud never sees raw text.
 * The output is redacted again either way.
 */
export async function runTriage(text: string, photo: Blob | null, onDevice: boolean): Promise<Triage> {
  const pre = redact(text);
  const input = onDevice ? text : pre.text; // raw text only ever goes to the on-device model
  const parts: Array<string | Part> = [TRIAGE_PROMPT + "\n\nDescription: " + input];
  if (photo) parts.push(await imagePart(photo));
  const res = await triage().generateContent(parts);
  const raw = res.response.text();
  const source = res.response.inferenceSource ?? (onDevice ? "on_device" : "in_cloud");
  let obj: Record<string, unknown> = {};
  try { obj = JSON.parse(raw); } catch { /* rejected below */ }
  const second = redact(String(obj.redacted_text ?? ""));
  return {
    category: isCategory(obj.category) ? obj.category : null, // outside the enum: rejected, never repaired
    summary: redact(String(obj.summary ?? "")).text,
    redacted_text: second.text,
    source,
    removedLocally: [...new Set([...pre.removed, ...second.removed])],
    raw,
  };
}

/** Step 2. Cloud only, and only redacted fields cross over. */
export async function runComplaint(category: string, summary: string, redacted: string, ward: string, language: string, prompt: string) {
  const payload = { category, summary, description: redacted, ward };
  if (looksPersonal(JSON.stringify(payload))) throw new Error("Personal details still present; edit the text before sending.");
  const res = await complaintModel().generateContent(prompt.replace("{language}", language) + "\n\nInput JSON:\n" + JSON.stringify(payload));
  const obj = JSON.parse(res.response.text());
  return { local: String(obj.complaint_local ?? ""), en: String(obj.complaint_en ?? ""), source: res.response.inferenceSource ?? "in_cloud", sent: payload };
}
