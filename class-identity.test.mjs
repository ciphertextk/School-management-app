import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const html = readFileSync(new URL("./index.html", import.meta.url), "utf8");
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
const names = ["num", "hasScore", "DEFAULT_SUBJECTS", "AUTO_REMARKS", "normName", "sortTerms", "isoDay", "addDays", "termRange", "inRange", "isArchivedTerm", "studentInTerm", "normClassName", "classLevelKey", "namesAliasedOnly", "cohortOverlap", "distinctCohorts", "subjectIsWork", "sameClassIdentity", "termRecordContent", "pupilHasTermContent", "classCreatedInTerm", "pupilCount", "canonicalClass", "classCreateDecision", "groupedClassIds", "classesForTerm", "matchFoldersByName", "teacherSeesClass", "teacherClasses", "pickTeacherClass", "assignTeacherToClass", "pupilNameSet", "planClassMerge", "applyClassMergePlan", "classRowTitle"];
const api = new Function(names.map(extractStatement).join("\n") + "\nreturn { " + names.join(", ") + " };")();

const TODAY = "2026-12-07";
const LAST = { id: "term-old", year_label: "2025/2026", term_label: "Term 3", starts_on: "2026-04-27", ends_on: "2026-09-04", is_current: false };
const CURRENT = { id: "term-new", year_label: "2026/2027", term_label: "Term 1", starts_on: "2026-09-01", ends_on: "2026-12-18", is_current: true };
const TERMS = [LAST, CURRENT];

const classes = [
  { id: "n1-old", class_name: "Nursery 1", branch: "techiman", created_at: "2026-06-27T00:00:00", teacher_name: "Ama Boateng", teacher_name_2: "", term_status: { [LAST.id]: "submitted" } },
  { id: "n1-new", class_name: "NURSERY 1", branch: "techiman", created_at: "2026-12-03T00:00:00", teacher_name: "", teacher_name_2: "", term_status: {} },
  { id: "p3", class_name: "Primary 3", branch: "kintampo", created_at: "2026-07-02T00:00:00", teacher_name: "Kwame Mensah", teacher_name_2: "", term_status: { [LAST.id]: "submitted" } },
  { id: "b3", class_name: "BASIC 3", branch: "kintampo", created_at: "2026-12-01T00:00:00", teacher_name: "", teacher_name_2: "", term_status: {} },
  { id: "p3y", class_name: "Primary 3 -26/27", branch: "kintampo", created_at: "2026-07-02T00:00:00", teacher_name: "Old Teacher", teacher_name_2: "", term_status: {} },
  { id: "b3y", class_name: "Basic 3 - 26/27", branch: "kintampo", created_at: "2026-12-01T00:00:00", teacher_name: "New Teacher", teacher_name_2: "", term_status: {} }
];
const pupils = [
  { id: "s1", name: "Ama Sample", class_id: "n1-old", attendance: { "2026-09-10": "present" }, term_records: { [LAST.id]: { subjects: [{ subject: "English Language", class_score: "20", exam_score: "30", marks: "50" }] } } },
  { id: "s2", name: "Kojo Sample", class_id: "n1-old", attendance: {}, term_records: { [LAST.id]: { subjects: [{ subject: "Mathematics", class_score: "10", exam_score: "10", marks: "20" }] } } },
  { id: "s3", name: "Esi One", class_id: "p3y", term_records: { [LAST.id]: { subjects: [{ subject: "Mathematics", marks: "70", class_score: "30", exam_score: "40" }] } } },
  { id: "s4", name: "Esi Two", class_id: "b3y", term_records: { [CURRENT.id]: { subjects: [{ subject: "Mathematics", marks: "60", class_score: "30", exam_score: "30" }] } } }
];
for (let i = 0; i < 6; i++) {
  pupils.push({ id: "old" + i, name: "Old Pupil " + i, class_id: "p3y", term_records: {} });
  pupils.push({ id: "new" + i, name: "New Pupil " + i, class_id: "b3y", term_records: {} });
}

test("blank default subjects are not term work", () => {
  const blank = { subjects: api.DEFAULT_SUBJECTS.map(subject => ({ subject, class_score: "", exam_score: "", marks: "", remarks: "" })), fee_total: 0, fee_paid: 0, meta: {} };
  assert.equal(api.termRecordContent(blank), false);
  const scored = { subjects: [{ subject: "English Language", class_score: "10", exam_score: "", marks: "10", remarks: "" }] };
  assert.equal(api.termRecordContent(scored), true);
});

test("a head assigns a teacher to Nursery 1 and the teacher sees one class with the pupils", () => {
  const assigned = api.assignTeacherToClass(classes, "n1-old", { name: "Efua Mensah", contact: "0241111111" });
  assert.equal(assigned.length, classes.length);
  const account = { first_name: "Efua", last_name: "Mensah", class_id: "n1-new", role: "teacher" };
  const seen = api.teacherClasses(assigned, pupils, account, CURRENT, TERMS, TODAY);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].id, "n1-old");
  const ids = api.groupedClassIds(assigned, seen[0]);
  const inClass = pupils.filter(p => ids.indexOf(p.class_id) >= 0);
  assert.equal(inClass.length, 2);
  assert.ok(inClass.some(p => p.name === "Ama Sample"));
});

test("NURSERY 1 is refused when Nursery 1 exists, and Basic stays distinct from Primary", () => {
  const nursery = api.classCreateDecision(classes, pupils, "NURSERY 1", "techiman");
  assert.equal(nursery.insert, false);
  assert.equal(nursery.classId, "n1-old");
  assert.notEqual(api.classLevelKey("Basic 3 - 26/27"), api.classLevelKey("Primary 3 -26/27"));
  assert.notEqual(api.classLevelKey("BASIC 4 -26/27"), api.classLevelKey("Primary 4- 26/27"));
  assert.equal(api.classLevelKey("Kindergarten 1"), api.classLevelKey("KG 1"));
  const basic = api.classCreateDecision(classes, pupils, "BASIC 3", "kintampo");
  assert.equal(basic.insert, false);
  assert.equal(basic.classId, "b3");
  const primary = api.classCreateDecision(classes, pupils, "Primary 3", "kintampo");
  assert.equal(primary.insert, false);
  assert.equal(primary.classId, "p3");
  assert.notEqual(basic.classId, primary.classId);
  const fresh = api.classCreateDecision(classes, pupils, "Primary 5", "techiman");
  assert.equal(fresh.insert, true);
});

test("current term shows each class once and old classes stay readable in the archive", () => {
  const current = api.classesForTerm(classes, pupils, CURRENT, TERMS, TODAY);
  const archive = api.classesForTerm(classes, pupils, LAST, TERMS, TODAY);
  const currentNames = current.map(c => api.classLevelKey(c.class_name));
  assert.equal(new Set(currentNames).size, currentNames.length);
  assert.ok(current.some(c => c.id === "n1-old"));
  assert.equal(current.some(c => c.id === "n1-new"), false);
  assert.ok(archive.some(c => c.id === "n1-old"));
  assert.equal(api.classRowTitle(archive.find(c => c.id === "n1-old"), LAST, true), "Nursery 1 · 2025/2026");
  const archivePupils = pupils.filter(p => api.groupedClassIds(classes, archive.find(c => c.id === "n1-old")).indexOf(p.class_id) >= 0);
  assert.ok(archivePupils.some(p => p.term_records[LAST.id]));
});

test("a teacher pinned to an empty copy lands on the pupil-rich class after the merge plan", () => {
  const accounts = [{ id: "acct", role: "teacher", class_id: "n1-new", first_name: "Efua", last_name: "Mensah" }];
  const plan = api.planClassMerge(classes, pupils, accounts);
  const nurseryMove = plan.merges.find(m => m.dropId === "n1-new");
  assert.ok(nurseryMove);
  assert.equal(nurseryMove.keepId, "n1-old");
  assert.equal(nurseryMove.pupilsMoved, 0);
  assert.equal(plan.flagged.some(f => f.keepId === "p3y" || f.leaveId === "p3y" || f.keepId === "b3y" || f.leaveId === "b3y"), false);
  assert.equal(plan.merges.some(m => m.dropId === "p3y" || m.dropId === "b3y" || m.keepId === "p3y" || m.keepId === "b3y"), false);
  assert.equal(plan.merges.some(m => m.dropId === "p3" || m.dropId === "b3" || m.keepId === "p3" || m.keepId === "b3"), false);
  assert.equal(plan.flagged.length, 0);
  const applied = api.applyClassMergePlan(classes, pupils, accounts, plan);
  assert.equal(applied.students.length, pupils.length);
  assert.equal(applied.accounts.find(a => a.id === "acct").class_id, "n1-old");
  assert.equal(applied.classes.some(c => c.id === "n1-old"), true);
  assert.equal(applied.classes.some(c => c.id === "n1-new"), false);
  assert.equal(applied.classes.some(c => c.id === "p3y"), true);
  assert.equal(applied.classes.some(c => c.id === "b3y"), true);
  const seen = api.teacherClasses(applied.classes, applied.students, applied.accounts[0], CURRENT, TERMS, TODAY);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].id, "n1-old");
  assert.equal(applied.students.filter(s => s.class_id === "n1-old").length, 2);
});
