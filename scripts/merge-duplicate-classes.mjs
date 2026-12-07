#!/usr/bin/env node
// One-time merge of duplicate class rows.
// Default is a dry run: it prints what it would do and writes nothing.
//
//   node scripts/merge-duplicate-classes.mjs --dry-run --file snapshot.json
//   SUPABASE_URL=... SUPABASE_SERVICE_KEY=... node scripts/merge-duplicate-classes.mjs --dry-run
//   SUPABASE_URL=... SUPABASE_SERVICE_KEY=... node scripts/merge-duplicate-classes.mjs --apply
//
// --apply writes a JSON backup in the current directory first, then points
// pupils and accounts at the pupil-rich class, copies a teacher name across
// when the kept class has none, and deletes only the empty duplicate class
// row. Pupil rows are never deleted. Primary/BASIC pairs that both have
// their own pupils are printed and skipped. The unique index is not created
// while any duplicate key remains.

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(join(root, "index.html"), "utf8");
const script = html.match(/<script>\s*([\s\S]*?)<\/script>\s*<\/body>/)[1];

function extractStatement(name) {
  const fnAt = script.indexOf("function " + name + "(");
  const constAt = script.indexOf("const " + name + " =");
  const start = fnAt >= 0 && (constAt < 0 || fnAt < constAt) ? fnAt : constAt;
  if (start < 0) throw new Error("missing " + name);
  let depth = 0, started = false;
  for (let i = start; i < script.length; i++) {
    const c = script[i];
    if (c === "{") { depth++; started = true; }
    else if (c === "}") {
      depth--;
      if (depth === 0 && started) return script.slice(start, script[i + 1] === ";" ? i + 2 : i + 1);
    } else if (c === ";" && depth === 0) return script.slice(start, i + 1);
  }
  throw new Error("unclosed " + name);
}
const names = ["normName", "normClassName", "classLevelKey", "namesAliasedOnly", "pupilCount", "pupilNameSet", "cohortOverlap", "distinctCohorts", "sameClassIdentity", "planClassMerge", "applyClassMergePlan", "canonicalClass"];
const api = new Function(names.map(extractStatement).join("\n") + "\nreturn { planClassMerge, applyClassMergePlan, classLevelKey };")();

function arg(flag) {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? process.argv[i + 1] : "";
}
const apply = process.argv.includes("--apply");
const file = arg("--file");

async function loadLive() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_ANON_KEY;
  if (!url || !key) {
    console.error("Set SUPABASE_URL and SUPABASE_SERVICE_KEY, or pass --file snapshot.json");
    process.exit(1);
  }
  const headers = { apikey: key, Authorization: "Bearer " + key, Accept: "application/json" };
  async function get(path) {
    const res = await fetch(url.replace(/\/$/, "") + "/rest/v1/" + path, { headers });
    if (!res.ok) throw new Error(path + " " + res.status + " " + await res.text());
    return res.json();
  }
  const classes = await get("classes?select=id,class_name,branch,created_at,teacher_name,teacher_name_2,teacher_contact,teacher_contact_2");
  const students = await get("students?select=id,name,class_id");
  const accounts = await get("accounts?select=id,role,class_id,first_name,last_name");
  return { classes, students, accounts };
}

function report(plan) {
  console.log("Would merge " + plan.merges.length + " duplicate class row(s). The pupil-rich class is kept.");
  plan.merges.forEach(m => {
    console.log("MERGE " + (m.branch || "(no branch)") + ": keep \"" + m.keepName + "\" (" + m.keepId + ", " + m.keepPupils + " pupils) <- drop \"" + m.dropName + "\" (" + m.dropId + ", move " + m.pupilsMoved + " pupils, " + m.accountsMoved.length + " accounts)");
  });
  console.log("Flagged " + plan.flagged.length + " pair(s). These are NOT merged.");
  plan.flagged.forEach(f => {
    console.log("FLAG " + (f.branch || "(no branch)") + ": \"" + f.keepName + "\" (" + f.keepPupils + " pupils) and \"" + f.leaveName + "\" (" + f.leavePupils + " pupils), shared names " + f.overlap + ". " + f.reason);
  });
  if (plan.flagged.length) console.log("Unique index NOT applied: flagged pairs still share an identity key.");
  else if (plan.merges.length) console.log("After --apply, run the unique-index statement at the bottom of scripts/class-identity.sql.");
  else console.log("No duplicate keys. The unique index can be created.");
}

async function main() {
  const data = file ? JSON.parse(readFileSync(file, "utf8")) : await loadLive();
  const plan = api.planClassMerge(data.classes || [], data.students || [], data.accounts || []);
  report(plan);
  if (!apply) {
    console.log("Dry run only. Nothing was written.");
    return;
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const backup = "class-merge-backup-" + stamp + ".json";
  writeFileSync(backup, JSON.stringify(data, null, 2));
  console.log("Backup written to " + backup);
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY;
  if (!url || !key) {
    console.error("--apply against a database needs SUPABASE_SERVICE_KEY. The backup file is the only thing written.");
    process.exit(1);
  }
  const headers = { apikey: key, Authorization: "Bearer " + key, Accept: "application/json", "Content-Type": "application/json", Prefer: "return=minimal" };
  const base = url.replace(/\/$/, "") + "/rest/v1/";
  const applied = api.applyClassMergePlan(data.classes, data.students, data.accounts, plan);
  for (const m of plan.merges) {
    const movedStudents = (data.students || []).filter(s => s.class_id === m.dropId);
    for (const s of movedStudents) {
      const res = await fetch(base + "students?id=eq." + s.id, { method: "PATCH", headers, body: JSON.stringify({ class_id: m.keepId }) });
      if (!res.ok) throw new Error("student " + s.id + " " + await res.text());
    }
    for (const id of m.accountsMoved) {
      const res = await fetch(base + "accounts?id=eq." + id, { method: "PATCH", headers, body: JSON.stringify({ class_id: m.keepId }) });
      if (!res.ok) throw new Error("account " + id + " " + await res.text());
    }
    const keep = applied.classes.find(c => c.id === m.keepId);
    if (keep) {
      const res = await fetch(base + "classes?id=eq." + m.keepId, { method: "PATCH", headers, body: JSON.stringify({ teacher_name: keep.teacher_name || "", teacher_name_2: keep.teacher_name_2 || "" }) });
      if (!res.ok) throw new Error("class teacher " + m.keepId + " " + await res.text());
    }
    const still = await fetch(base + "students?class_id=eq." + m.dropId + "&select=id", { headers });
    const rows = await still.json();
    if (rows.length) throw new Error("refusing to remove class " + m.dropId + ": " + rows.length + " pupils still point at it");
    const del = await fetch(base + "classes?id=eq." + m.dropId, { method: "DELETE", headers });
    if (!del.ok) throw new Error("remove class " + m.dropId + " " + await del.text());
  }
  console.log("Applied " + plan.merges.length + " merges. Pupil rows were not deleted. Flagged pairs were left in place.");
}

main().catch(err => { console.error(err); process.exit(1); });
