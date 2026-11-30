/**
 * Pre-existing, from Ward Signal (aonami.io): the closed category list and the
 * city-to-language table. The model may only return ids that exist here; anything
 * else is rejected, never repaired.
 */
export const CATEGORIES = [
  { id: "traffic", label: "Roads and traffic", color: "#D2603C" },
  { id: "water", label: "Water supply", color: "#3C8FD6" },
  { id: "power", label: "Power and street lights", color: "#D9922A" },
  { id: "waste", label: "Garbage and drains", color: "#4E9E70" },
  { id: "other", label: "Something else", color: "#8A6BC8" },
] as const;
export type CategoryId = (typeof CATEGORIES)[number]["id"];
export const CATEGORY_IDS = CATEGORIES.map((c) => c.id) as CategoryId[];
export const isCategory = (v: unknown): v is CategoryId => typeof v === "string" && (CATEGORY_IDS as string[]).includes(v);
export const categoryOf = (id: string) => CATEGORIES.find((c) => c.id === id);

/** Default city to language map. Remote Config key `city_languages` (JSON) overrides it. */
export const CITIES: Record<string, { name: string; language: string; code: string }> = {
  bengaluru: { name: "Bengaluru", language: "Kannada", code: "kn" },
  kolkata: { name: "Kolkata", language: "Bengali", code: "bn" },
  chennai: { name: "Chennai", language: "Tamil", code: "ta" },
  pune: { name: "Pune", language: "Marathi", code: "mr" },
  delhi: { name: "Delhi", language: "Hindi", code: "hi" },
  hyderabad: { name: "Hyderabad", language: "Telugu", code: "te" },
};

/**
 * Pre-existing, from Ward Signal: deterministic keyword rules (English subset), used
 * as an offline cross-check against the model's category. No model involved.
 */
const RULES: [CategoryId, RegExp][] = [
  ["traffic", /pothole|traffic|footpath|road (repair|work|damage|closed)|bad roads?|speed breaker|signal not working/i],
  ["power", /power (cut|outage|supply)|street ?lights?|transformer|electric|wire/i],
  ["water", /water (supply|shortage|cut|leak)|pipeline|tanker|borewell|drinking water|no water/i],
  ["waste", /garbage|waste|sewage|sewer|drain|flood|waterlog|dump|trash/i],
];
export function classify(text: string): CategoryId {
  for (const [id, re] of RULES) if (re.test(text)) return id;
  return "other";
}
