const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const EXAM = require("../assets/js/exam.js");
const ASSESSMENT = require("../assets/js/assessment.js");

const EXAMS_JSON = JSON.parse(
  fs.readFileSync(path.join(__dirname, "../assets/data/exams.json"), "utf8")
);
const LESSONS_JSON = JSON.parse(
  fs.readFileSync(path.join(__dirname, "../assets/data/lessons.json"), "utf8")
);
const SCIENCE_JSON = JSON.parse(
  fs.readFileSync(path.join(__dirname, "../assets/data/science.json"), "utf8")
);
const MATH_JSON = JSON.parse(
  fs.readFileSync(path.join(__dirname, "../assets/data/math.json"), "utf8")
);

test("gradeExam grades English multi-skill and excludes skipped speaking from denominator", () => {
  const engExam = EXAMS_JSON.exams.find((e) => e.subject === "english");
  assert.ok(engExam, "English exam must exist");

  const responses = {};
  engExam.questions.forEach((q) => {
    if (q.type === "mcq" || q.type === "listening_mcq") {
      responses[q.id] = { selectedIndex: q.answer_index };
    } else if (q.type === "typing") {
      responses[q.id] = { text: "  " + q.accepted_answers[0].toUpperCase() + ". " };
    } else if (q.type === "speaking") {
      responses[q.id] = { skipped: true };
    }
  });

  const res = EXAM.gradeExam(engExam, responses, { autoSubmitted: false, elapsedSec: 420 });
  assert.equal(res.skippedCount, 2);
  assert.equal(res.gradedCount, engExam.questions.length - 2);
  assert.equal(res.correctCount, res.gradedCount);
  assert.equal(res.scorePct, 100);
  assert.equal(res.passed, true);
  assert.equal(res.bySkill.speaking.total, 0);
  assert.equal(res.bySkill.speaking.skipped, 2);
  assert.equal(res.bySkill.speaking.pct, null);
});

test("gradeExam evaluates speaking similarity when not skipped and handles auto-submit unanswered", () => {
  const engExam = EXAMS_JSON.exams.find((e) => e.subject === "english");
  const responses = {
    eng_q15: { skipped: false, transcript: "I usually play basketball after school to keep fit", similarity: 0.92 },
    eng_q16: { skipped: false, transcript: "hello world", similarity: 0.2 }
  };
  const res = EXAM.gradeExam(engExam, responses, { autoSubmitted: true, elapsedSec: 1200 });
  assert.equal(res.autoSubmitted, true);
  assert.equal(res.bySkill.speaking.total, 2);
  assert.equal(res.bySkill.speaking.correct, 1);
  assert.equal(res.bySkill.speaking.pct, 50);
  assert.ok(res.unansweredCount >= 10);
  assert.equal(res.passed, false);
});

test("gradeExam accurately grades Science sort and sequence questions", () => {
  const sciExam = EXAMS_JSON.exams.find((e) => e.subject === "science");
  assert.ok(sciExam);
  const responses = {};
  sciExam.questions.forEach((q) => {
    if (q.type === "mcq") {
      responses[q.id] = { selectedIndex: q.answer_index };
    } else if (q.type === "sort") {
      const map = {};
      q.items.forEach((it) => { map[it.id] = it.category_id; });
      responses[q.id] = { assignments: map };
    } else if (q.type === "sequence") {
      responses[q.id] = { order: q.steps.map((s) => s.id), touched: true };
    }
  });
  const res = EXAM.gradeExam(sciExam, responses, { elapsedSec: 500 });
  assert.equal(res.scorePct, 100);
  assert.equal(res.bySkill.classification.pct, 100);
  assert.equal(res.bySkill.sequencing.pct, 100);
});

test("gradeExam grades Math numeric and fraction equivalence (e.g. 6/10 == 3/5)", () => {
  const mathExam = EXAMS_JSON.exams.find((e) => e.subject === "math");
  assert.ok(mathExam);
  const responses = {};
  mathExam.questions.forEach((q) => {
    if (q.type === "mcq") {
      responses[q.id] = { selectedIndex: q.answer_index };
    } else if (q.type === "math_input") {
      if (q.input_mode === "fraction") {
        responses[q.id] = { num: String(q.answer_fraction.num * 2), den: String(q.answer_fraction.den * 2) };
      } else {
        responses[q.id] = { text: String(q.answer_num) };
      }
    }
  });
  const res = EXAM.gradeExam(mathExam, responses, { elapsedSec: 800 });
  assert.equal(res.scorePct, 100);
  assert.equal(res.bySkill.computation.pct, 100);
  assert.equal(res.bySkill.word_problem.pct, 100);
});

test("computeAssessment handles empty progress without NaN and returns unassessed", () => {
  const allLessons = [
    ...LESSONS_JSON.lessons.map((l) => ({ ...l, id: l.lesson_id, subject: "english" })),
    ...SCIENCE_JSON.lessons.map((l) => ({ ...l, id: l.lesson_id, subject: "science" })),
    ...MATH_JSON.lessons.map((l) => ({ ...l, id: l.lesson_id, subject: "math" }))
  ];
  const report = ASSESSMENT.computeAssessment(allLessons, EXAMS_JSON.exams, {}, Date.now());
  assert.equal(report.readinessPct, null);
  assert.equal(report.readinessTier.id, "unassessed");
  assert.equal(report.totalExams, 0);
  assert.equal(report.bySubject.math.overallPct, null);
  assert.ok(report.bySubject.math.actions.length >= 1);
});

test("computeAssessment combines lesson sections, SRS due mistakes, and exam history and flags practice-vs-exam gap", () => {
  const allLessons = [
    ...LESSONS_JSON.lessons.map((l) => ({ ...l, id: l.lesson_id, subject: "english" })),
    ...SCIENCE_JSON.lessons.map((l) => ({ ...l, id: l.lesson_id, subject: "science" })),
    ...MATH_JSON.lessons.map((l) => ({ ...l, id: l.lesson_id, subject: "math" }))
  ];
  const now = 1_765_000_000_000;
  const progress = {
    sections: {
      "grade3_math_u1_numbers_sequences:math-theory": { done: 10, total: 10, completed: true },
      "grade3_math_u2_add_sub_symbols:math-practice": { done: 10, total: 10, completed: true },
      "grade3_math_u3_mult_factors:math-practice": { done: 10, total: 10, completed: true },
      "grade3_math_u4_fractions:math-word": { done: 10, total: 10, completed: true },
      "grade3_math_u5_rounding_division:math-practice": { done: 10, total: 10, completed: true },
      "grade3_math_u6_2d_symmetry:math-theory": { done: 10, total: 10, completed: true }
    },
    mistakes: {
      "grade3_math_u4_fractions:math_q13": {
        subject: "math",
        lessonId: "grade3_math_u4_fractions",
        itemId: "math_q13",
        skill: "word_problem",
        wrongCount: 2,
        reviewCount: 0,
        halfLife: 0.5,
        lastReview: now - 86400000,
        dueAt: now - 1000
      }
    },
    examHistory: [
      {
        exam_id: "exam_math_midterm_01",
        subject: "math",
        title: "Kiểm tra Toán",
        scorePct: 40,
        correctCount: 6,
        gradedCount: 14,
        passed: false,
        completedAt: now - 3600000,
        bySkill: {
          theory: { correct: 4, total: 4, skipped: 0, pct: 100 },
          computation: { correct: 1, total: 4, skipped: 0, pct: 25 },
          geometry: { correct: 1, total: 3, skipped: 0, pct: 33 },
          word_problem: { correct: 0, total: 3, skipped: 0, pct: 0 }
        },
        wrongLessonIds: ["grade3_math_u4_fractions"]
      }
    ]
  };

  const report = ASSESSMENT.computeAssessment(allLessons, EXAMS_JSON.exams, progress, now);
  const mathReport = report.bySubject.math;
  assert.equal(mathReport.examCount, 1);
  assert.equal(mathReport.dueMistakesCount, 1);
  assert.equal(mathReport.practiceVsExamGap, true);
  assert.ok(mathReport.strongSkills.some((s) => s.id === "theory"));
  assert.ok(mathReport.weakSkills.some((s) => s.id === "word_problem"));
  assert.ok(mathReport.actions.some((a) => a.href.includes("#/lesson/grade3_math_u4_fractions/review")));
  assert.ok(mathReport.actions.some((a) => a.kind === "exam_pacing"));
});
