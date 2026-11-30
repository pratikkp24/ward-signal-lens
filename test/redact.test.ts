import { test } from "node:test";
import assert from "node:assert/strict";
import { redact, looksPersonal } from "../src/redact.ts";
import { classify, isCategory } from "../src/domain.ts";

test("removes phone, email, plate, house number and name", () => {
  const r = redact("My name is Ravi Kumar, call 98450 12345 or ravi@example.com. Car KA 05 MN 4321 parked at house no. 27/3 near the pothole.");
  for (const bad of ["98450", "ravi@", "KA 05", "27/3", "Ravi Kumar"]) assert.ok(!r.text.includes(bad), bad + " leaked: " + r.text);
  for (const k of ["phone", "email", "plate", "house", "name"]) assert.ok((r.removed as string[]).includes(k), k);
});
test("leaves an ordinary report alone", () => {
  const t = "Big pothole on 5th Main near the bus stop, two bikes fell yesterday.";
  assert.equal(redact(t).text, t);
  assert.equal(looksPersonal(t), false);
});
test("+91 and Aadhaar formats", () => {
  assert.ok(!redact("reach me on +91-9876543210").text.includes("9876"));
  assert.ok(!redact("aadhaar 1234 5678 9012").text.includes("5678"));
});
test("closed categories and keyword cross-check", () => {
  assert.equal(classify("garbage dumped near the drain"), "waste");
  assert.equal(classify("street light not working for a week"), "power");
  assert.equal(isCategory("traffic"), true);
  assert.equal(isCategory("roads"), false);
});

test("ordinary words starting with h are not redacted", () => {
  const r = redact("Huge pothole near the house on 5th Main, it hurts.");
  assert.equal(r.text, "Huge pothole near the house on 5th Main, it hurts.");
});
test("house numbers are still redacted", () => {
  assert.match(redact("Flat 4B and house no. 12 and H.No 27/3").text, /\[house\] and \[house\] and \[house\]/);
});
test("the final gate ignores placeholder tags", () => {
  assert.equal(looksPersonal("[house] pothole, my name is [name], call [phone]"), false);
});
