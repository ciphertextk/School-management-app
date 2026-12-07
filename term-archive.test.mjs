import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// The app is one HTML file and has no test runner of its own. These checks
// load the term rules from that file so they stay tied to the real code.
const html = readFileSync(new URL("./index.html", import.meta.url), "utf8");
const scriptMatch = html.match(/<script>\s*([\s\S]*?)<\/script>\s*<\/body>/);
if (!scriptMatch) throw new Error("Could not find the app script in index.html");
const script = scriptMatch[1];

function extractStatement(name) {
  const fnAt = script.indexOf("function " + name + "(");
  const constAt = script.indexOf("const " + name + " =");
  const start = fnAt >= 0 && (constAt < 0 || fnAt < constAt) ? fnAt : constAt;
  if (start < 0) throw new Error("missing " + name);
  let depth = 0;
  let started = false;
  for (let i = start; i < script.length; i++) {
    const c = script[i];
    if (c === "{") { depth++; started = true; }
    else if (c === "}") {
      depth--;
      if (depth === 0 && started) {
        const end = script[i + 1] === ";" ? i + 2 : i + 1;
        return script.slice(start, end);
      }
    } else if (c === ";" && depth === 0) return script.slice(start, i + 1);
  }
  throw new Error("unclosed " + name);
}

const names = ["num", "hasScore", "DEFAULT_SUBJECTS", "AUTO_REMARKS", "sortTerms", "isoDay", "addDays", "termRange", "inRange", "isArchivedTerm", "studentInTerm", "newStudentPayload", "freshTermRec", "normClassName", "classLevelKey", "namesAliasedOnly", "cohortOverlap", "distinctCohorts", "pupilNameSet", "subjectIsWork", "sameClassIdentity", "termRecordContent", "pupilHasTermContent", "classCreatedInTerm", "pupilCount", "canonicalClass", "classCreateDecision", "addPupilToClass", "groupedClassIds", "classesForTerm"];
const src = names.map(extractStatement).join("\n");
const api = new Function(src + "\nreturn { sortTerms, isoDay, addDays, termRange, inRange, isArchivedTerm, studentInTerm, newStudentPayload, freshTermRec, normClassName, canonicalClass, classCreateDecision, addPupilToClass, classesForTerm, groupedClassIds };")();

const TODAY = "2026-12-02";
const LAST = { id: "term-2025-3", year_label: "2025/2026", term_label: "Term 3", starts_on: "2026-04-27", ends_on: "2026-09-04", is_current: false };
const CURRENT = { id: "term-2026-1", year_label: "2026/2027", term_label: "Term 1", starts_on: "2026-09-01", ends_on: "2026-12-18", is_current: true };
const FUTURE = { id: "term-2026-2", year_label: "2026/2027", term_label: "Term 2", starts_on: "2027-01-11", ends_on: "2027-04-08", is_current: false };
const LEGACY = { id: "legacy", year_label: "", term_label: "This term", starts_on: "2026-09-05", ends_on: null, is_current: true, virtual: true };
const TERMS = [LAST, CURRENT];

const oldGrades = {
  subjects: [{ subject: "Mathematics", class_score: "40", exam_score: "40", marks: "80", grade: "1", remarks: "Excellent" }],
  meta: { teacher_remarks: "Promoted" },
  extra_fields: [],
  fee_total: 400,
  fee_paid: 200
};

test("last semester is archived and the current term is not", () => {
  assert.equal(api.isArchivedTerm(LAST, TERMS, TODAY), true);
  assert.equal(api.isArchivedTerm(CURRENT, TERMS, TODAY), false);
  assert.equal(api.isArchivedTerm(FUTURE, [LAST, CURRENT, FUTURE], TODAY), false);
  assert.equal(api.isArchivedTerm(LEGACY, [LEGACY], TODAY), false);
  assert.equal(api.isArchivedTerm(LAST, [LAST], TODAY), false);
});

test("the archive lists pupils who were in that term, and the working term lists the whole class", () => {
  const fromLastYear = { id: "s1", term_records: { [LAST.id]: oldGrades }, attendance: { "2026-07-06": "present" } };
  const joinedThisYear = { id: "s2", term_records: { [CURRENT.id]: { subjects: [] } }, attendance: {} };
  const attendanceOnly = { id: "s3", term_records: {}, attendance: { "2026-08-01": "absent", "2026-10-01": "present" } };

  assert.equal(api.studentInTerm(fromLastYear, LAST, TERMS, TODAY), true);
  assert.equal(api.studentInTerm(joinedThisYear, LAST, TERMS, TODAY), false);
  assert.equal(api.studentInTerm(attendanceOnly, LAST, TERMS, TODAY), true);
  assert.equal(api.studentInTerm(joinedThisYear, CURRENT, TERMS, TODAY), true);
  assert.equal(api.studentInTerm(fromLastYear, CURRENT, TERMS, TODAY), true);
});

test("a new 2026/2027 record keeps the name and class and drops grades, fees and attendance", () => {
  const prior = {
    name: "Kofi Demo",
    class_id: "basic-4",
    photo_url: null,
    attendance: { "2026-07-06": "present" },
    subjects: oldGrades.subjects,
    fee_total: 400,
    fee_paid: 200,
    term_records: { [LAST.id]: oldGrades }
  };
  const blankForm = api.freshTermRec({
    subjects: [{ subject: "English Language", class_score: "", exam_score: "", marks: "", grade: "", remarks: "" }],
    meta: {},
    extra_fields: [],
    fee_total: prior.fee_total,
    fee_paid: prior.fee_paid,
    attendance: prior.attendance
  });
  const payload = api.newStudentPayload(CURRENT, { name: prior.name, class_id: prior.class_id, photo_url: prior.photo_url }, blankForm);

  assert.equal(payload.name, "Kofi Demo");
  assert.equal(payload.class_id, "basic-4");
  assert.equal(payload.attendance, undefined);
  assert.equal(payload.fee_total, undefined);
  assert.equal(payload.fee_paid, undefined);
  assert.equal(payload.subjects, undefined);
  assert.deepEqual(Object.keys(payload.term_records), [CURRENT.id]);
  assert.equal(payload.term_records[CURRENT.id].fee_total, undefined);
  assert.equal(payload.term_records[CURRENT.id].fee_paid, undefined);
  assert.equal(payload.term_records[CURRENT.id].subjects[0].class_score, "");
  assert.equal(payload.term_records[CURRENT.id].subjects[0].exam_score, "");
  assert.equal(payload.term_records[CURRENT.id].subjects[0].marks, "");
  assert.equal(payload.term_records[LAST.id], undefined);
  assert.equal(prior.term_records[LAST.id].fee_paid, 200);
  assert.equal(prior.term_records[LAST.id].subjects[0].marks, "80");
});

const schoolClasses = [
  { id: "n1-old", class_name: "Nursery 1", branch: "techiman", created_at: "2026-06-27T00:19:48", status: "submitted" },
  { id: "n1-new", class_name: "NURSERY 1", branch: "techiman", created_at: "2026-12-03T21:34:08", status: "in_progress" },
  { id: "p3-old", class_name: "Primary 3", branch: "kintampo", created_at: "2026-07-02T01:35:34", status: "submitted" },
  { id: "b3-new", class_name: "BASIC 3", branch: "kintampo", created_at: "2026-12-01T11:58:27", status: "in_progress" }
];
const schoolPupils = [
  { id: "p-n1", class_id: "n1-old", name: "Ama Sample", attendance: { "2026-09-10": "present" }, term_records: { [LAST.id]: { subjects: [{ subject: "English Language", class_score: "20", exam_score: "30", marks: "50" }], fee_total: 100, fee_paid: 50 }, [CURRENT.id]: { fee_total: 0, fee_paid: 0 } } },
  { id: "p-p3", class_id: "p3-old", name: "Kojo Sample", attendance: { "2026-07-06": "present" }, term_records: { [LAST.id]: { subjects: [{ subject: "Mathematics", class_score: "40", exam_score: "40", marks: "80" }] } } },
  { id: "p-b3", class_id: "b3-new", name: "Esi Sample", attendance: {}, term_records: { [CURRENT.id]: { subjects: [{ subject: "English Language", class_score: "10", exam_score: "20", marks: "30" }] } } }
];
const namesOf = rows => rows.map(c => c.class_name).sort();

test("current class list has no duplicates when old-term data exists", () => {
  const current = api.classesForTerm(schoolClasses, schoolPupils, CURRENT, TERMS, TODAY);
  const archive = api.classesForTerm(schoolClasses, schoolPupils, LAST, TERMS, TODAY);
  assert.deepEqual(namesOf(current), ["BASIC 3", "Nursery 1"]);
  assert.equal(current.filter(c => api.normClassName(c.class_name) === "nursery 1").length, 1);
  assert.equal(current.find(c => api.normClassName(c.class_name) === "nursery 1").id, "n1-old");
  assert.equal(current.some(c => c.id === "p3-old"), false);
  assert.deepEqual(namesOf(archive), ["Nursery 1", "Primary 3"]);
  assert.equal(archive.some(c => c.id === "b3-new" || c.id === "n1-new"), false);
});

test("adding a new-term pupil does not create a class", () => {
  const before = schoolClasses.length;
  const decision = api.classCreateDecision(schoolClasses, schoolPupils, "NURSERY 1", "techiman");
  assert.equal(decision.insert, false);
  assert.equal(decision.classId, "n1-old");
  const added = api.addPupilToClass(schoolClasses, schoolPupils, "b3-new", {
    name: "Efua Sample",
    rec: { subjects: [{ subject: "English Language", class_score: "", exam_score: "", marks: "", grade: "", remarks: "" }], meta: {}, extra_fields: [] }
  }, CURRENT);
  assert.equal(added.createdClass, false);
  assert.equal(added.classes.length, before);
  assert.equal(added.classes, schoolClasses);
  assert.equal(added.students.length, schoolPupils.length + 1);
  assert.equal(added.students[added.students.length - 1].class_id, "b3-new");
  assert.equal(added.students[added.students.length - 1].fee_total, undefined);
  assert.equal(added.students[added.students.length - 1].term_records[CURRENT.id].subjects[0].marks, "");
  assert.equal(added.students[added.students.length - 1].term_records[LAST.id], undefined);
  const fresh = api.classCreateDecision(schoolClasses, schoolPupils, "Primary 4", "techiman");
  assert.equal(fresh.insert, true);
});
