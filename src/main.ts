import { CATEGORIES, categoryOf, classify, type CategoryId } from "./domain";
import { configured, remoteSettings, saveReport } from "./firebase";
import { deviceState, triage, runTriage, runComplaint, type Triage, type DeviceState } from "./ai";

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));

const SAMPLES = [
  { id: "pothole", label: "Pothole", img: "/samples/pothole.jpg", text: "Huge pothole on 5th Main near the bus stop, two bikes fell yesterday. My name is Ravi Kumar, call me on 98450 12345 if you need more details." },
  { id: "garbage", label: "Garbage", img: "/samples/garbage.jpg", text: "Garbage has not been picked up for 10 days next to house no. 27/3, it is spilling into the drain. Neighbour Anita Rao has also complained, her email is anita.rao@example.com." },
  { id: "light", label: "Street light", img: "/samples/streetlight.jpg", text: "Street light broken outside the park gate for a week, very dark at night. A car KA 05 MN 4321 hit the pole. Reach me at +91-9876543210." },
];

const state = {
  device: "unsupported" as DeviceState,
  ready: false, downloading: 0,
  sample: "", photo: null as Blob | null, photoUrl: "", text: "", city: "bengaluru", ward: "",
  triage: null as Triage | null, category: null as CategoryId | null, redacted: "", summary: "",
  complaint: null as { local: string; en: string; source: string; sent: unknown } | null,
  busy: "", error: "", savedId: "",
  settings: { prompt: "", cities: {} as Record<string, { name: string; language: string; code: string }> },
};

const badge = (src: string) => src === "on_device" ? `<span class="pill ok">Ran on this device</span>` : `<span class="pill cloud">Ran in the cloud</span>`;

function deviceLabel() {
  const el = $("#device");
  const m: Record<DeviceState, [string, string]> = {
    available: ["ok", "Gemini Nano ready on this device"],
    downloadable: ["warn", "On-device model can be downloaded"],
    downloading: ["warn", "On-device model downloading"],
    unavailable: ["cloud", "No on-device model here: cloud path with local redaction"],
    unsupported: ["cloud", "This browser has no on-device model: cloud path with local redaction"],
  };
  const [cls, txt] = m[state.device];
  el.className = "pill " + cls; el.textContent = state.ready && state.device !== "unavailable" && state.device !== "unsupported" ? "Gemini Nano ready on this device" : txt;
}

function render() {
  deviceLabel();
  const cities = Object.entries(state.settings.cities);
  const onDevicePossible = state.device === "available" || state.device === "downloadable" || state.device === "downloading";
  const t = state.triage;
  $("#app").innerHTML = `
  ${configured ? "" : `<section class="card notice"><h2>Firebase is not configured</h2><p class="sub">Copy <code>.env.example</code> to <code>.env.local</code> and add your Firebase web app config (AI Logic with the Gemini Developer API enabled) to run the AI steps.</p></section>`}
  <section class="card">
    <h2><span class="step">1</span>Your report</h2>
    <p class="sub">Add a photo and a few words. Your text is read on this device first; personal details are removed before anything is sent.</p>
    <label>Try a sample</label>
    <div class="samples">${SAMPLES.map((s) => `<button class="sample ${state.sample === s.id ? "on" : ""}" data-sample="${s.id}"><img src="${s.img}" alt=""><span>${s.label}</span></button>`).join("")}</div>
    <div class="row">
      <div class="grow"><label for="text">What is the problem?</label><textarea id="text" placeholder="Describe the problem">${esc(state.text)}</textarea></div>
      <div class="grow"><label for="photo">Photo</label>${state.photoUrl ? `<img class="photo" src="${state.photoUrl}" alt="Report photo">` : ""}<input type="file" id="photo" accept="image/*" capture="environment"></div>
    </div>
    <div class="row" style="margin-top:12px">
      <div class="grow"><label for="city">City</label><select id="city">${cities.map(([id, c]) => `<option value="${id}" ${id === state.city ? "selected" : ""}>${c.name} (${c.language})</option>`).join("")}</select></div>
      <div class="grow"><label for="ward">Ward or area (no house number)</label><input type="text" id="ward" value="${esc(state.ward)}" placeholder="e.g. Jayanagar"></div>
    </div>
    <div class="actions">
      ${onDevicePossible && !state.ready ? `<button class="btn ghost" id="init">Get the on-device model</button>${state.downloading ? `<div class="bar"><i style="width:${Math.round(state.downloading * 100)}%"></i></div>` : ""}` : ""}
      <button class="btn" id="read" ${!state.text.trim() || state.busy || !configured ? "disabled" : ""}>${state.busy === "triage" ? "Reading…" : "Read report"}</button>
      <span class="note">${onDevicePossible ? "Reading runs on this device." : "Reading runs in the cloud, after local redaction."}</span>
    </div>
  </section>

  ${t ? `<section class="card">
    <h2><span class="step">2</span>What will be shared ${badge(t.source)}</h2>
    <p class="sub">Check and edit before anything goes further. Only the text below leaves this device in the next step.</p>
    <label>Category</label>
    <div class="chips">${CATEGORIES.map((c) => `<button class="chip ${state.category === c.id ? "on" : ""}" data-cat="${c.id}" style="${state.category === c.id ? `background:${c.color}` : ""}">${c.label}</button>`).join("")}</div>
    ${t.category ? "" : `<p class="err">The model's category was not one of the five, so it was rejected. Pick a category.</p>`}
    ${t.category && classify(state.text) !== t.category ? `<p class="note">Keyword cross-check suggests "${categoryOf(classify(state.text))?.label}".</p>` : ""}
    <div style="margin-top:12px"><label for="summary">Summary</label><input type="text" id="summary" value="${esc(state.summary)}"></div>
    <div style="margin-top:12px"><label for="redacted">Description, personal details removed</label><textarea id="redacted">${esc(state.redacted)}</textarea></div>
    <div class="tags" style="margin-top:8px">${t.removedLocally.length ? t.removedLocally.map((r) => `<span class="tag">removed: ${r}</span>`).join("") : `<span class="tag">nothing personal found</span>`}</div>
    <div class="actions"><button class="btn" id="write" ${!state.category || state.busy ? "disabled" : ""}>${state.busy === "complaint" ? "Writing…" : `Write complaint in ${state.settings.cities[state.city]?.language ?? "local language"}`}</button></div>
  </section>` : ""}

  ${state.complaint ? `<section class="card">
    <h2><span class="step">3</span>Complaint ${badge(state.complaint.source)}</h2>
    <p class="sub">Written in the cloud from the redacted fields only. Machine draft: please read before sending.</p>
    <div class="row"><div class="grow"><label>${state.settings.cities[state.city]?.language}</label><div class="out">${esc(state.complaint.local)}</div></div>
    <div class="grow"><label>English</label><div class="out">${esc(state.complaint.en)}</div></div></div>
    <div style="margin-top:12px"><label>Exactly what was sent to the cloud</label><div class="sent">${esc(JSON.stringify(state.complaint.sent, null, 2))}</div></div>
    <div class="actions"><button class="btn" id="save" ${state.savedId || state.busy ? "disabled" : ""}>${state.savedId ? "Saved" : "Save report"}</button>${state.savedId ? `<span class="note">Saved as ${state.savedId}. Stored: category, city, ward, summary, redacted text, complaint. No name, phone, photo or exact location.</span>` : ""}</div>
  </section>` : ""}
  ${state.error ? `<section class="card"><p class="err">${esc(state.error)}</p></section>` : ""}`;
  bind();
}

function bind() {
  document.querySelectorAll<HTMLButtonElement>("[data-sample]").forEach((b) => b.onclick = async () => {
    const s = SAMPLES.find((x) => x.id === b.dataset.sample)!;
    state.sample = s.id; state.text = s.text; state.photoUrl = s.img; state.photo = await (await fetch(s.img)).blob();
    state.ward = state.ward || "Jayanagar"; state.triage = null; state.complaint = null; state.savedId = ""; render();
  });
  const text = $("#text") as HTMLTextAreaElement; text.oninput = () => { state.text = text.value; ($("#read") as HTMLButtonElement).disabled = !text.value.trim() || !configured; };
  ($("#photo") as HTMLInputElement).onchange = (e) => {
    const f = (e.target as HTMLInputElement).files?.[0]; if (!f) return; state.photo = f; state.photoUrl = URL.createObjectURL(f); state.sample = ""; render();
  };
  ($("#city") as HTMLSelectElement).onchange = (e) => { state.city = (e.target as HTMLSelectElement).value; render(); };
  ($("#ward") as HTMLInputElement).oninput = (e) => { state.ward = (e.target as HTMLInputElement).value; };
  const init = document.querySelector<HTMLButtonElement>("#init");
  if (init) init.onclick = async () => {
    try { await triage().initializeDeviceModel((p) => { state.downloading = p; render(); }); state.ready = true; state.device = await deviceState(); }
    catch (e) { state.error = "Could not prepare the on-device model: " + (e as Error).message; }
    render();
  };
  const read = document.querySelector<HTMLButtonElement>("#read");
  if (read) read.onclick = async () => {
    state.busy = "triage"; state.error = ""; render();
    try {
      const onDevice = state.device === "available" || state.ready;
      const t = await runTriage(state.text, state.photo, onDevice);
      state.triage = t; state.category = t.category; state.redacted = t.redacted_text; state.summary = t.summary; state.complaint = null; state.savedId = "";
    } catch (e) { state.error = "Reading failed: " + (e as Error).message; }
    state.busy = ""; render();
  };
  document.querySelectorAll<HTMLButtonElement>("[data-cat]").forEach((b) => b.onclick = () => { state.category = b.dataset.cat as CategoryId; render(); });
  const sum = document.querySelector<HTMLInputElement>("#summary"); if (sum) sum.oninput = () => { state.summary = sum.value; };
  const red = document.querySelector<HTMLTextAreaElement>("#redacted"); if (red) red.oninput = () => { state.redacted = red.value; };
  const write = document.querySelector<HTMLButtonElement>("#write");
  if (write) write.onclick = async () => {
    state.busy = "complaint"; state.error = ""; render();
    try {
      const city = state.settings.cities[state.city];
      state.complaint = await runComplaint(state.category!, state.summary, state.redacted, `${state.ward || "not given"}, ${city.name}`, city.language, state.settings.prompt);
    } catch (e) { state.error = (e as Error).message; }
    state.busy = ""; render();
  };
  const save = document.querySelector<HTMLButtonElement>("#save");
  if (save) save.onclick = async () => {
    state.busy = "save"; render();
    try {
      state.savedId = await saveReport({ category: state.category!, city: state.city, ward: state.ward, summary: state.summary, redacted_text: state.redacted, complaint_local: state.complaint!.local, complaint_en: state.complaint!.en, sources: { triage: state.triage!.source, complaint: state.complaint!.source } });
    } catch (e) { state.error = "Save failed: " + (e as Error).message; }
    state.busy = ""; render();
  };
}

(async () => {
  state.device = await deviceState();
  state.settings = await remoteSettings();
  render();
})();
