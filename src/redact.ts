/**
 * Deterministic redactor. Runs before every cloud call and again on the on-device
 * model's output as a second check, so raw personal details never leave the browser
 * on either path. Pure function, tested in test/redact.test.ts.
 */
export type Removed = "phone" | "email" | "plate" | "house" | "aadhaar" | "name";
const PATTERNS: [Removed, RegExp][] = [
  ["email", /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g],
  // Aadhaar: 12 digits, often grouped 4-4-4
  ["aadhaar", /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g],
  // Indian mobile numbers with optional +91 / 0 prefix, spaces or dashes
  ["phone", /(?:\+?91[\s-]?|0)?[6-9]\d{2}[\s-]?\d{3}[\s-]?\d{4}\b|\b[6-9]\d{4}[\s-]?\d{5}\b/g],
  // Vehicle plates: KA 01 AB 1234, KA-05-MN-4321, DL3CAB1234
  ["plate", /\b[A-Z]{2}[\s-]?\d{1,2}[\s-]?[A-Z]{1,3}[\s-]?\d{3,4}\b/gi],
  // House numbers: "house no. 12", "flat 4B", "door no 27/3", "#45"
  // The number must start with a digit, so ordinary words ("Huge", "house") are never caught.
  ["house", /\b(?:house|flat|door|plot)\s*(?:no\.?|number|#)?\s*\d[\dA-Z]*(?:[/-][\dA-Z]+)?\b|\bh\.?\s?no\.?\s*\d[\dA-Z]*(?:[/-][\dA-Z]+)?\b|#\s?\d+[A-Z]?\b/gi],
  // "my name is X", "I am X" (one or two capitalised words)
  ["name", /\b(?:[Mm]y name is|[Ii] am|[Tt]his is|[Nn]eighbou?r|[Uu]ncle|[Aa]unty|Mr\.?|Mrs\.?|Ms\.?|Shri|Smt\.?)\s+([A-Z][a-z]+(?:\s[A-Z][a-z]+)?)/g],
];
export function redact(text: string): { text: string; removed: Removed[] } {
  let out = text;
  const removed = new Set<Removed>();
  for (const [kind, re] of PATTERNS) {
    out = out.replace(re, (m, g1?: string) => {
      removed.add(kind);
      if (kind === "name" && typeof g1 === "string") return m.replace(g1, "[name]");
      return `[${kind}]`;
    });
  }
  return { text: out, removed: [...removed] };
}
/** True if the text still contains something that looks personal. Used as a final gate before any cloud call. */
export const looksPersonal = (text: string) => redact(text.replace(/\[(?:phone|email|plate|house|aadhaar|name)\]/g, "")).removed.length > 0;
