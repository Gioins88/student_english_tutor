const test = require("node:test");
const assert = require("node:assert/strict");

const SYNC = require("../assets/js/sync.js");
const LZString = require("../assets/vendor/share/lz-string.min.js");

test("mergeProgress performs lossless union, SRS latest-wins, examHistory dedup, and commutativity", () => {
  const local = {
    xp: 120,
    stars: 8,
    streak: 3,
    lastActiveDay: "2026-12-13",
    remembered: { "u1:v1": true },
    review: { "u1:v1": true, "u1:v2": true },
    answered: { "u1:q1": true },
    lego: { "u1:g1": true },
    voice: { "voice:u1:v1": { day: "2026-12-13", stars: 2, score: 0.72 } },
    mistakes: {
      "u1:q2": { lessonId: "u1", itemId: "q2", lastReview: 1000, reviewCount: 1, wrongCount: 1 }
    },
    sections: {
      "u1:vocab": { solved: { v1: true }, done: 1, total: 10, completed: false, updatedAt: 1000 }
    },
    examHistory: [
      { exam_id: "exam_math_midterm_01", subject: "math", scorePct: 71, completedAt: 1000 }
    ],
    pet: { fed: 4, level: 2 },
    shields: 1,
    activeSubject: "math"
  };

  const remote = {
    xp: 95,
    stars: 10,
    streak: 4,
    lastActiveDay: "2026-12-14",
    remembered: { "u1:v3": true },
    review: { "u1:v3": true },
    answered: { "u2:q5": true },
    lego: {},
    voice: { "voice:u1:v1": { day: "2026-12-13", stars: 3, score: 0.91 } },
    mistakes: {
      "u1:q2": { lessonId: "u1", itemId: "q2", lastReview: 2000, reviewCount: 2, wrongCount: 1 }
    },
    sections: {
      "u1:vocab": { solved: { v3: true }, done: 2, total: 10, completed: false, updatedAt: 2000 },
      "m1:math-theory": { solved: { t1: true }, done: 10, total: 10, completed: true, updatedAt: 2500 }
    },
    examHistory: [
      { exam_id: "exam_math_midterm_01", subject: "math", scorePct: 71, completedAt: 1000 },
      { exam_id: "exam_eng_midterm_01", subject: "english", scorePct: 88, completedAt: 2000 }
    ],
    pet: { fed: 6, level: 3 },
    shields: 0,
    activeSubject: "english"
  };

  const m1 = SYNC.mergeProgress(local, remote);
  const m2 = SYNC.mergeProgress(remote, local);

  assert.equal(SYNC.canonicalSnapshot(m1), SYNC.canonicalSnapshot(m2));
  assert.equal(m1.xp, 120);
  assert.equal(m1.stars, 10);
  assert.equal(m1.streak, 4);
  assert.equal(m1.lastActiveDay, "2026-12-14");
  assert.equal(m1.remembered["u1:v1"], true);
  assert.equal(m1.remembered["u1:v3"], true);
  // remembered items are cleared from review
  assert.equal(m1.review["u1:v1"], undefined);
  assert.equal(m1.review["u1:v3"], undefined);
  assert.equal(m1.review["u1:v2"], true);
  assert.equal(m1.voice["voice:u1:v1"].stars, 3);
  assert.equal(m1.mistakes["u1:q2"].lastReview, 2000);
  assert.equal(Object.keys(m1.sections["u1:vocab"].solved).length, 2);
  assert.equal(m1.sections["m1:math-theory"].completed, true);
  assert.equal(m1.examHistory.length, 2);
  assert.equal(m1.pet.fed, 6);
  assert.equal(m1.activeSubject, "math");
});

test("syncNow pulls remote, applies merge locally, and skips push if remote already matches", async () => {
  const remoteData = {
    xp: 200,
    stars: 12,
    streak: 5,
    lastActiveDay: "2026-12-14",
    remembered: { "u1:v1": true },
    review: {},
    answered: {},
    voice: {},
    lego: {},
    mistakes: {},
    games: {},
    stickers: {},
    sections: {},
    pet: { fed: 0, level: 1 },
    shields: 0,
    shieldGrantedFor: 0,
    examHistory: []
  };
  let localState = { xp: 50, stars: 2, answered: { "u9:q1": true } };
  const calls = [];
  const fakeFetch = async (_url, init) => {
    const body = JSON.parse(init.body);
    calls.push(body);
    if (body.action === "pull") {
      return { ok: true, status: 200, json: async () => ({ ok: true, exists: true, data: remoteData }) };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true, updated_at: "2026-12-14T14:30:00Z" }) };
  };

  const res = await SYNC.syncNow({
    configOverride: { enabled: true, endpointUrl: "https://script.google.com/macros/s/test/exec", familyToken: "secret123" },
    getLocal: () => localState,
    applyMerged: (merged) => { localState = merged; },
    fetchImpl: fakeFetch
  });

  assert.equal(res.ok, true);
  assert.equal(localState.xp, 200);
  assert.equal(localState.answered["u9:q1"], true);
  assert.equal(res.pushed, true);
  assert.equal(calls.map((c) => c.action).join(","), "pull,push");
  assert.equal(calls[0].token, "secret123");

  // Second run when local and remote already match -> pull only!
  const calls2 = [];
  const fakeFetchSame = async (_url, init) => {
    const body = JSON.parse(init.body);
    calls2.push(body);
    return { ok: true, status: 200, json: async () => ({ ok: true, exists: true, data: localState }) };
  };
  const res2 = await SYNC.syncNow({
    configOverride: { enabled: true, endpointUrl: "https://script.google.com/macros/s/test/exec", familyToken: "secret123" },
    getLocal: () => localState,
    applyMerged: () => { throw new Error("Should not overwrite identical local"); },
    fetchImpl: fakeFetchSame
  });
  assert.equal(res2.ok, true);
  assert.equal(res2.pushed, false);
  assert.deepEqual(calls2.map((c) => c.action), ["pull"]);
});

test("buildPairingUrl and parsePairingData round-trip safely via LZString", () => {
  const url = SYNC.buildPairingUrl(
    "https://gioins88.github.io/student_english_tutor/#/parent",
    "https://script.google.com/macros/s/abc123/exec",
    "bongcorn-secret-2026",
    LZString
  );
  assert.ok(url.startsWith("https://gioins88.github.io/student_english_tutor/#/pair?data="));
  const encoded = url.split("?data=")[1];
  const decoded = SYNC.parsePairingData(encoded, LZString);
  assert.deepEqual(decoded, {
    endpointUrl: "https://script.google.com/macros/s/abc123/exec",
    familyToken: "bongcorn-secret-2026"
  });
});

test("mergeProgress respects newer _resetAt by clearing stale learning status while keeping XP and stars", () => {
  const staleRemote = {
    xp: 11252,
    stars: 536,
    sections: { "u1:vocab": { done: 10, total: 10, completed: true } },
    remembered: { "u1:v1": true },
    answered: { "u1:q1": true },
    mistakes: { "u1:q2": { wrongCount: 2, dueAt: 100 } },
    examHistory: [{ exam_id: "exam_math_midterm_01", completedAt: 1000, scorePct: 80 }],
    stickers: { first_star: "2026-11-15" },
    pet: { fed: 4, level: 2 },
    _resetAt: 0
  };
  const resetLocal = {
    xp: 11252,
    stars: 536,
    sections: {},
    remembered: {},
    answered: {},
    mistakes: {},
    examHistory: [],
    stickers: { first_star: "2026-11-15" },
    pet: { fed: 4, level: 2 },
    _resetAt: 1797605329919
  };

  const merged = SYNC.mergeProgress(resetLocal, staleRemote);
  assert.equal(merged.xp, 11252);
  assert.equal(merged.stars, 536);
  assert.equal(merged.pet.fed, 4);
  assert.equal(merged.stickers.first_star, "2026-11-15");
  assert.deepEqual(merged.sections, {});
  assert.deepEqual(merged.remembered, {});
  assert.deepEqual(merged.answered, {});
  assert.deepEqual(merged.mistakes, {});
  assert.deepEqual(merged.examHistory, []);
  assert.equal(merged._resetAt, 1797605329919);

  // Reverse direction (stale device pulls reset from Drive)
  const mergedReverse = SYNC.mergeProgress(staleRemote, resetLocal);
  assert.equal(mergedReverse.xp, 11252);
  assert.equal(mergedReverse.stars, 536);
  assert.deepEqual(mergedReverse.sections, {});
  assert.equal(mergedReverse._resetAt, 1797605329919);
});
