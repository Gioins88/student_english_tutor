/* Space Explorer · Examination Engine (Option A: manual curated exams)
   UMD: window.SET_EXAM in browser, module.exports in Node for tests. */
(function (root, factory) {
  var lib = factory(root);
  if (typeof module === "object" && module.exports) module.exports = lib;
  if (root) root.SET_EXAM = lib;
})(typeof window !== "undefined" ? window : null, function (root) {
  "use strict";

  var SKILL_META = {
    // English (6)
    vocabulary: { label_vi: "Từ vựng", subject: "english" },
    grammar: { label_vi: "Ngữ pháp", subject: "english" },
    reading: { label_vi: "Đọc hiểu", subject: "english" },
    listening: { label_vi: "Nghe hiểu", subject: "english" },
    writing: { label_vi: "Viết chính tả", subject: "english" },
    speaking: { label_vi: "Nói & Phát âm", subject: "english" },
    // Science (4)
    concept: { label_vi: "Khái niệm cốt lõi", subject: "science" },
    classification: { label_vi: "Phân loại", subject: "science" },
    sequencing: { label_vi: "Trình tự & Chu trình", subject: "science" },
    reasoning: { label_vi: "Suy luận thí nghiệm", subject: "science" },
    // Math (4)
    theory: { label_vi: "Lý thuyết & Quy tắc", subject: "math" },
    computation: { label_vi: "Tính toán", subject: "math" },
    geometry: { label_vi: "Hình học & Góc", subject: "math" },
    word_problem: { label_vi: "Toán có lời văn", subject: "math" }
  };

  var SUBJECT_SKILLS = {
    english: ["vocabulary", "grammar", "reading", "listening", "writing", "speaking"],
    science: ["concept", "classification", "sequencing", "reasoning"],
    math: ["theory", "computation", "geometry", "word_problem"]
  };

  function normalizeText(value) {
    return String(value == null ? "" : value)
      .toLowerCase()
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[.,!?;:"'()\[\]{}]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function shuffleArray(list) {
    var copy = (list || []).slice();
    for (var i = copy.length - 1; i > 0; i -= 1) {
      var j = Math.floor(Math.random() * (i + 1));
      var tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }

  function shuffleQuestionOptions(q) {
    if (!q || !Array.isArray(q.options) || q.options.length < 2) return q;
    var order = q.options.map(function (_, idx) { return idx; });
    order = shuffleArray(order);
    var newOpts = order.map(function (origIdx) { return q.options[origIdx]; });
    var newAns = order.indexOf(q.answer_index);
    return Object.assign({}, q, {
      options: newOpts,
      answer_index: newAns >= 0 ? newAns : 0
    });
  }

  function gcd(a, b) {
    a = Math.abs(Math.trunc(a));
    b = Math.abs(Math.trunc(b));
    while (b !== 0) {
      var t = a % b;
      a = b;
      b = t;
    }
    return a || 1;
  }

  function fallbackCheckNumeric(raw, expectedNum, tolerance) {
    var s = String(raw == null ? "" : raw).trim().replace(/\s+/g, "").replace(",", ".");
    if (!s) return { ok: false, reason: "empty" };
    var val = Number(s);
    if (!Number.isFinite(val)) return { ok: false, reason: "invalid" };
    var tol = typeof tolerance === "number" ? tolerance : 0.001;
    return { ok: Math.abs(val - Number(expectedNum)) <= tol, value: val };
  }

  function fallbackCheckFraction(numRaw, denRaw, expected) {
    var n = Number(String(numRaw == null ? "" : numRaw).trim());
    var d = Number(String(denRaw == null ? "" : denRaw).trim());
    if (!Number.isInteger(n) || !Number.isInteger(d) || d <= 0) {
      return { ok: false, reason: "invalid" };
    }
    var g1 = gcd(n, d);
    var g2 = gcd(expected.num, expected.den);
    return {
      ok: (n / g1) === (expected.num / g2) && (d / g1) === (expected.den / g2)
    };
  }

  function isResponseAnswered(q, response) {
    if (!response) return false;
    if (q.type === "mcq" || q.type === "listening_mcq") {
      return typeof response.selectedIndex === "number" && response.selectedIndex >= 0;
    }
    if (q.type === "typing") {
      return normalizeText(response.text || "").length > 0;
    }
    if (q.type === "speaking") {
      return Boolean(response.skipped) || (typeof response.similarity === "number" && Boolean(response.transcript));
    }
    if (q.type === "sort") {
      var map = response.assignments || {};
      return (q.items || []).length > 0 && (q.items || []).every(function (it) { return Boolean(map[it.id]); });
    }
    if (q.type === "sequence") {
      return Boolean(response.touched) && Array.isArray(response.order) && response.order.length === (q.steps || []).length;
    }
    if (q.type === "math_input") {
      if (q.input_mode === "fraction") {
        return String(response.num || "").trim() !== "" && String(response.den || "").trim() !== "";
      }
      return String(response.text || "").trim() !== "";
    }
    return false;
  }

  function gradeQuestion(q, response, helpers) {
    helpers = helpers || {};
    var checkNum = helpers.checkNumeric || (root && root.SET_MATH && root.SET_MATH.checkNumeric) || fallbackCheckNumeric;
    var checkFrac = helpers.checkFraction || (root && root.SET_MATH && root.SET_MATH.checkFraction) || fallbackCheckFraction;

    var base = {
      id: q.id,
      skill: q.skill,
      lesson_id: q.lesson_id,
      type: q.type,
      prompt_vi: q.prompt_vi || "",
      prompt_en: q.prompt_en || "",
      explanation_vi: q.explanation_vi || "",
      status: "unanswered",
      correct: false,
      excluded: false,
      userText: "Chưa trả lời",
      expectedText: ""
    };

    if (q.type === "mcq" || q.type === "listening_mcq") {
      var opts = q.options || [];
      base.expectedText = opts[q.answer_index] || "";
      if (!response || typeof response.selectedIndex !== "number" || response.selectedIndex < 0) {
        return base;
      }
      base.userText = opts[response.selectedIndex] || "";
      base.correct = response.selectedIndex === q.answer_index;
      base.status = base.correct ? "correct" : "wrong";
      return base;
    }

    if (q.type === "typing") {
      var accepted = (q.accepted_answers || []).map(normalizeText);
      base.expectedText = (q.accepted_answers || [])[0] || "";
      var raw = response && response.text ? String(response.text).trim() : "";
      if (!raw) return base;
      base.userText = raw;
      base.correct = accepted.indexOf(normalizeText(raw)) !== -1;
      base.status = base.correct ? "correct" : "wrong";
      return base;
    }

    if (q.type === "speaking") {
      base.expectedText = q.target_text || "";
      if (response && response.skipped) {
        base.status = "skipped";
        base.excluded = true;
        base.userText = "Đã bỏ qua (không tính điểm)";
        return base;
      }
      if (!response || typeof response.similarity !== "number") {
        return base;
      }
      var pctMatch = Math.round(response.similarity * 100);
      base.userText = (response.transcript || "") + " (" + pctMatch + "%)";
      var threshold = typeof q.min_similarity === "number" ? q.min_similarity : 0.65;
      base.correct = response.similarity >= threshold;
      base.status = base.correct ? "correct" : "wrong";
      return base;
    }

    if (q.type === "sort") {
      var catsById = {};
      (q.categories || []).forEach(function (c) { catsById[c.id] = c.label_vi || c.id; });
      var items = q.items || [];
      base.expectedText = items.map(function (it) {
        return it.label_vi + " -> " + (catsById[it.category_id] || it.category_id);
      }).join(" | ");
      var map = (response && response.assignments) || {};
      var assignedCount = items.filter(function (it) { return Boolean(map[it.id]); }).length;
      if (assignedCount === 0) return base;
      base.userText = items.map(function (it) {
        return it.label_vi + " -> " + (map[it.id] ? (catsById[map[it.id]] || map[it.id]) : "?");
      }).join(" | ");
      var allRight = assignedCount === items.length && items.every(function (it) {
        return map[it.id] === it.category_id;
      });
      base.correct = allRight;
      base.status = allRight ? "correct" : "wrong";
      return base;
    }

    if (q.type === "sequence") {
      var steps = q.steps || [];
      var stepLabels = {};
      steps.forEach(function (st) { stepLabels[st.id] = st.label_vi; });
      base.expectedText = steps.map(function (st, idx) { return (idx + 1) + ". " + st.label_vi; }).join(" -> ");
      if (!response || !response.touched || !Array.isArray(response.order)) {
        return base;
      }
      base.userText = response.order.map(function (sid, idx) {
        return (idx + 1) + ". " + (stepLabels[sid] || sid);
      }).join(" -> ");
      var match = response.order.length === steps.length && steps.every(function (st, idx) {
        return response.order[idx] === st.id;
      });
      base.correct = match;
      base.status = match ? "correct" : "wrong";
      return base;
    }

    if (q.type === "math_input") {
      var unit = q.unit_vi ? (" " + q.unit_vi) : "";
      if (q.input_mode === "fraction") {
        var expF = q.answer_fraction || { num: 0, den: 1 };
        base.expectedText = expF.num + "/" + expF.den + unit;
        if (!response || (String(response.num || "").trim() === "" && String(response.den || "").trim() === "")) {
          return base;
        }
        base.userText = String(response.num || "?") + "/" + String(response.den || "?") + unit;
        var fRes = checkFrac(response.num, response.den, expF);
        base.correct = Boolean(fRes && fRes.ok);
        base.status = base.correct ? "correct" : "wrong";
        return base;
      }
      base.expectedText = String(q.answer_num) + unit;
      var rawNum = response && response.text != null ? String(response.text).trim() : "";
      if (!rawNum) return base;
      base.userText = rawNum + unit;
      var nRes = checkNum(rawNum, q.answer_num, q.tolerance);
      base.correct = Boolean(nRes && nRes.ok);
      base.status = base.correct ? "correct" : "wrong";
      return base;
    }

    return base;
  }

  function gradeExam(exam, responses, meta) {
    responses = responses || {};
    meta = meta || {};
    var questions = (exam && Array.isArray(exam.questions)) ? exam.questions : [];
    var bySkill = {};
    var details = [];
    var wrongItems = [];
    var gradedCount = 0;
    var correctCount = 0;
    var skippedCount = 0;
    var unansweredCount = 0;

    questions.forEach(function (q) {
      var res = gradeQuestion(q, responses[q.id], meta.helpers);
      details.push(res);

      if (!bySkill[q.skill]) {
        bySkill[q.skill] = {
          skill: q.skill,
          label_vi: (SKILL_META[q.skill] && SKILL_META[q.skill].label_vi) || q.skill,
          correct: 0,
          total: 0,
          skipped: 0,
          pct: null
        };
      }
      var bucket = bySkill[q.skill];

      if (res.excluded) {
        skippedCount += 1;
        bucket.skipped += 1;
        return;
      }
      gradedCount += 1;
      bucket.total += 1;
      if (res.status === "unanswered") unansweredCount += 1;
      if (res.correct) {
        correctCount += 1;
        bucket.correct += 1;
      } else {
        wrongItems.push({
          id: q.id,
          skill: q.skill,
          lesson_id: q.lesson_id,
          prompt_vi: q.prompt_vi || "",
          prompt_en: q.prompt_en || "",
          expectedText: res.expectedText
        });
      }
    });

    Object.keys(bySkill).forEach(function (sk) {
      var b = bySkill[sk];
      b.pct = b.total > 0 ? Math.round((b.correct / b.total) * 100) : null;
    });

    var scorePct = gradedCount > 0 ? Math.round((correctCount / gradedCount) * 100) : 0;
    var passMark = (exam && typeof exam.pass_score_pct === "number") ? exam.pass_score_pct : 70;

    return {
      exam_id: exam ? exam.exam_id : "",
      subject: exam ? exam.subject : "",
      title: exam ? exam.title : "",
      totalQuestions: questions.length,
      gradedCount: gradedCount,
      correctCount: correctCount,
      skippedCount: skippedCount,
      unansweredCount: unansweredCount,
      scorePct: scorePct,
      passed: gradedCount > 0 && scorePct >= passMark,
      passMark: passMark,
      autoSubmitted: Boolean(meta.autoSubmitted),
      elapsedSec: Number(meta.elapsedSec || 0),
      completedAt: meta.completedAt || Date.now(),
      bySkill: bySkill,
      wrongItems: wrongItems,
      details: details
    };
  }

  /* ---------------- Browser UI: Exam Hub & Runner ---------------- */

  function formatMMSS(sec) {
    var s = Math.max(0, Math.floor(sec));
    var mm = Math.floor(s / 60);
    var ss = s % 60;
    return String(mm).padStart(2, "0") + ":" + String(ss).padStart(2, "0");
  }

  function renderExamHub(exams, progress, api) {
    var esc = api.esc;
    var icon = api.icon;
    var history = Array.isArray(progress && progress.examHistory) ? progress.examHistory : [];
    var subjectFilter = (progress && progress.activeSubject && ["english", "science", "math"].indexOf(progress.activeSubject) !== -1)
      ? "all"
      : "all";

    function attemptsFor(examId) {
      return history.filter(function (h) { return h && h.exam_id === examId; });
    }

    function draw() {
      var filtered = (exams || []).filter(function (ex) {
        return subjectFilter === "all" || ex.subject === subjectFilter;
      });

      var filterBar = ["all", "english", "science", "math", "ta_bgd", "toan_bgd", "tn_cn_bgd"].map(function (key) {
        var label = key === "all" ? "Tất cả môn" : ((api.subjectMeta && api.subjectMeta[key] && (api.subjectMeta[key].label || api.subjectMeta[key].title)) || key);
        var active = key === subjectFilter;
        return '<button class="btn btn--sm ' + (active ? "btn--primary" : "btn--outline") + '" type="button" data-exam-filter="' + key + '">' + esc(label) + "</button>";
      }).join("");

      var cardsHtml = filtered.map(function (ex) {
        var rawMeta = (api.subjectMeta && api.subjectMeta[ex.subject]) || {};
        var metaLabel = rawMeta.label || rawMeta.title || ex.subject;
        var attempts = attemptsFor(ex.exam_id);
        var bestPct = attempts.length ? Math.max.apply(null, attempts.map(function (a) { return Number(a.scorePct || 0); })) : null;
        var latest = attempts.length ? attempts[attempts.length - 1] : null;
        var skillsMap = {};
        (ex.questions || []).forEach(function (q) { skillsMap[q.skill] = (skillsMap[q.skill] || 0) + 1; });
        var skillChips = Object.keys(skillsMap).map(function (sk) {
          var lbl = (SKILL_META[sk] && SKILL_META[sk].label_vi) || sk;
          return '<span class="chip">' + esc(lbl) + " (" + skillsMap[sk] + ")</span>";
        }).join("");

        var statusPill = bestPct === null
          ? '<span class="status-pill status-pill--todo">Chưa thi</span>'
          : '<span class="status-pill ' + (bestPct >= (ex.pass_score_pct || 70) ? "status-pill--done" : "status-pill--progress") + '">Cao nhất: ' + bestPct + "%</span>";

        return '<article class="card exam-card">' +
          '<div class="exam-card__top">' +
          '<span class="chip chip--cyan">' + esc(metaLabel) + " · " + esc(ex.term) + "</span>" +
          statusPill +
          "</div>" +
          '<h2 class="exam-card__title">' + esc(ex.title) + "</h2>" +
          '<p class="exam-card__sub">' + esc(ex.subtitle) + "</p>" +
          '<div class="exam-card__stats">' +
          '<span>' + icon("gauge") + " " + ex.duration_minutes + " phút</span>" +
          '<span>' + icon("clipboard") + " " + (ex.questions || []).length + " câu</span>" +
          '<span>' + icon("book") + " " + (ex.covered_lessons || []).length + " bài/chương</span>" +
          (latest ? '<span>Lần gần nhất: ' + latest.scorePct + "%</span>" : "") +
          "</div>" +
          '<div class="exam-card__skills">' + skillChips + "</div>" +
          '<div class="exam-card__actions">' +
          '<a class="btn btn--primary" href="#/exam/' + encodeURIComponent(ex.exam_id) + '">' + icon("play") + (attempts.length ? "Thi lại đề này" : "Bắt đầu kiểm tra") + "</a>" +
          (attempts.length ? '<a class="btn btn--outline" href="#/assessment?subject=' + encodeURIComponent(ex.subject) + '">' + icon("chart") + "Xem đánh giá</a>" : "") +
          "</div></article>";
      }).join("");

      var recentHtml = history.slice(-5).reverse().map(function (att) {
        var dt = new Date(att.completedAt || Date.now());
        var dateStr = dt.getFullYear() + "-" + String(dt.getMonth() + 1).padStart(2, "0") + "-" + String(dt.getDate()).padStart(2, "0");
        return '<div class="exam-hist-row">' +
          '<div><strong>' + esc(att.title || att.exam_id) + '</strong><small> · ' + esc(dateStr) + (att.autoSubmitted ? " (hết giờ tự nộp)" : "") + "</small></div>" +
          '<div class="exam-hist-row__score ' + (att.passed ? "is-pass" : "is-warn") + '">' + att.scorePct + "% (" + att.correctCount + "/" + att.gradedCount + ")</div>" +
          "</div>";
      }).join("");

      var rootEl = api.setView(
        '<div class="hero">' +
        '<span class="hero__eyebrow">' + icon("clipboard") + " Examination Mode · Đánh giá đa kỹ năng</span>" +
        '<h1 class="hero__title" style="font-size:clamp(28px,4vw,42px)">Phòng Kiểm Tra Tổng Hợp</h1>' +
        '<p class="hero__sub">Đề kiểm tra tổng hợp đủ mọi kỹ năng của từng môn học (được biên soạn thủ công theo học kỳ). Trong khi thi có đồng hồ đếm ngược, hết giờ hệ thống tự động nộp bài và phân tích điểm yếu sang mục Đánh giá.</p>' +
        "</div>" +
        '<div class="exam-filter-bar">' + filterBar +
        '<a class="btn btn--outline btn--sm" href="#/assessment">' + icon("chart") + "Mở Báo cáo Đánh giá</a></div>" +
        (cardsHtml ? '<div class="exam-grid">' + cardsHtml + "</div>" : '<div class="card empty-state"><h2>Chưa có đề kiểm tra cho môn này</h2><p>Hãy yêu cầu biên soạn thêm đề kiểm tra thủ công khi sẵn sàng.</p></div>') +
        (recentHtml ? '<section class="card exam-hist-card"><h3>Lịch sử làm bài kiểm tra gần đây</h3><div class="exam-hist-list">' + recentHtml + "</div></section>" : "")
      );

      Array.prototype.forEach.call(rootEl.querySelectorAll("[data-exam-filter]"), function (btn) {
        btn.addEventListener("click", function () {
          subjectFilter = btn.getAttribute("data-exam-filter") || "all";
          draw();
        });
      });
    }

    draw();
  }

  function renderExamRunner(rawExam, progress, api) {
    var esc = api.esc;
    var icon = api.icon;
    var sttSupported = Boolean(api.stt && api.stt.supported);
    var ttsSupported = Boolean(api.tts && api.tts.supported);

    // Prepare shuffled session questions (options shuffled for MCQ, steps shuffled for sequence)
    var sessionQuestions = (rawExam.questions || []).map(function (q) {
      var copy = shuffleQuestionOptions(q);
      if (copy.type === "sequence" && Array.isArray(copy.steps)) {
        copy._initialOrder = shuffleArray(copy.steps.map(function (s) { return s.id; }));
        // Ensure initial random order is not already solved when possible
        if (copy.steps.length > 2 && copy._initialOrder.every(function (id, idx) { return id === copy.steps[idx].id; })) {
          var tmp = copy._initialOrder[0];
          copy._initialOrder[0] = copy._initialOrder[1];
          copy._initialOrder[1] = tmp;
        }
      }
      return copy;
    });
    var sessionExam = Object.assign({}, rawExam, { questions: sessionQuestions });

    var stage = "preflight"; // "preflight" | "active" | "result"
    var currentIdx = 0;
    var responses = {};
    var flagged = {};
    var totalSeconds = Math.max(60, Number(rawExam.duration_minutes || 15) * 60);
    var remainingSeconds = totalSeconds;
    var timerId = null;
    var resultSummary = null;
    var srsLogged = false;
    var scratchOpen = false;
    var hasMicStream = false;

    function stopTimersAndAudio() {
      if (timerId) {
        window.clearInterval(timerId);
        timerId = null;
      }
      if (api.tts && api.tts.stop) api.tts.stop();
      if (api.stt && api.stt.stop) api.stt.stop();
      hasMicStream = false;
    }

    if (api.onCleanup) api.onCleanup(stopTimersAndAudio);

    function submitExam(autoSubmitted) {
      if (stage === "result") return;
      stopTimersAndAudio();
      var elapsed = Math.max(1, totalSeconds - remainingSeconds);
      resultSummary = gradeExam(sessionExam, responses, {
        autoSubmitted: Boolean(autoSubmitted),
        elapsedSec: elapsed,
        completedAt: Date.now(),
        helpers: api.mathHelpers
      });

      if (api.saveExamResult) {
        api.saveExamResult({
          exam_id: resultSummary.exam_id,
          subject: resultSummary.subject,
          title: resultSummary.title,
          scorePct: resultSummary.scorePct,
          correctCount: resultSummary.correctCount,
          gradedCount: resultSummary.gradedCount,
          skippedCount: resultSummary.skippedCount,
          passed: resultSummary.passed,
          autoSubmitted: resultSummary.autoSubmitted,
          elapsedSec: resultSummary.elapsedSec,
          completedAt: resultSummary.completedAt,
          bySkill: resultSummary.bySkill,
          wrongLessonIds: Array.from(new Set(resultSummary.wrongItems.map(function (w) { return w.lesson_id; })))
        });
      }

      if (api.award && resultSummary.gradedCount > 0) {
        var xpGain = 20 + Math.round(resultSummary.scorePct / 4);
        var starsGain = resultSummary.scorePct >= 90 ? 3 : resultSummary.scorePct >= 70 ? 2 : resultSummary.scorePct >= 50 ? 1 : 0;
        api.award(xpGain, starsGain);
        if (resultSummary.passed && api.confetti) api.confetti();
      }
      if (autoSubmitted && api.toast) {
        api.toast("Đã hết thời gian — hệ thống đã tự động nộp bài!");
      }
      stage = "result";
      draw();
    }

    function startTimer() {
      stopTimersAndAudio();
      timerId = window.setInterval(function () {
        if (stage !== "active") {
          stopTimersAndAudio();
          return;
        }
        remainingSeconds -= 1;
        var timerBadge = document.getElementById("exam-timer-badge");
        if (timerBadge) {
          timerBadge.textContent = formatMMSS(remainingSeconds);
          timerBadge.classList.toggle("is-warn", remainingSeconds > 60 && remainingSeconds <= 180);
          timerBadge.classList.toggle("is-danger", remainingSeconds <= 60);
        }
        if (remainingSeconds <= 0) {
          remainingSeconds = 0;
          submitExam(true);
        }
      }, 1000);
    }

    function bindScratchpad(rootEl) {
      var canvas = rootEl.querySelector("#exam-pad-canvas");
      if (!canvas) return;
      var ctx = canvas.getContext("2d");
      if (!ctx) return;
      var drawing = false;
      ctx.lineWidth = 3;
      ctx.lineCap = "round";
      ctx.strokeStyle = "#0f172a";

      function pt(e) {
        var rect = canvas.getBoundingClientRect();
        var src = e.touches && e.touches[0] ? e.touches[0] : e;
        return {
          x: ((src.clientX - rect.left) / rect.width) * canvas.width,
          y: ((src.clientY - rect.top) / rect.height) * canvas.height
        };
      }
      function start(e) {
        drawing = true;
        var p = pt(e);
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
      }
      function move(e) {
        if (!drawing) return;
        e.preventDefault();
        var p = pt(e);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
      }
      function end() { drawing = false; }

      canvas.addEventListener("pointerdown", start);
      canvas.addEventListener("pointermove", move);
      window.addEventListener("pointerup", end, { once: false });

      var clearBtn = rootEl.querySelector("#exam-pad-clear");
      if (clearBtn) {
        clearBtn.addEventListener("click", function () {
          ctx.clearRect(0, 0, canvas.width, canvas.height);
        });
      }
    }

    function draw() {
      var rawSubjMeta = (api.subjectMeta && api.subjectMeta[rawExam.subject]) || {};
      var meta = { label: rawSubjMeta.label || rawSubjMeta.title || rawExam.subject };

      if (stage === "preflight") {
        var skillsMap = {};
        sessionQuestions.forEach(function (q) { skillsMap[q.skill] = (skillsMap[q.skill] || 0) + 1; });
        var skillListHtml = Object.keys(skillsMap).map(function (sk) {
          var lbl = (SKILL_META[sk] && SKILL_META[sk].label_vi) || sk;
          return '<div class="exam-pre-skill"><span>' + esc(lbl) + "</span><strong>" + skillsMap[sk] + " câu</strong></div>";
        }).join("");
        var hasSpeaking = sessionQuestions.some(function (q) { return q.type === "speaking"; });

        var preEl = api.setView(
          '<div class="card exam-preflight">' +
          '<div class="exam-card__top"><span class="chip chip--cyan">' + esc(meta.label) + " · " + esc(rawExam.term) + '</span><a class="btn btn--ghost btn--sm" href="#/exams">' + icon("arrow-left") + "Quay lại</a></div>" +
          '<h1 class="exam-preflight__title">' + esc(rawExam.title) + "</h1>" +
          '<p class="exam-preflight__sub">' + esc(rawExam.subtitle) + "</p>" +
          '<div class="exam-pre-rules">' +
          '<div class="exam-rule"><strong>' + rawExam.duration_minutes + ' phút</strong><span>Đồng hồ đếm ngược; hết giờ tự động nộp bài</span></div>' +
          '<div class="exam-rule"><strong>' + sessionQuestions.length + ' câu hỏi</strong><span>Đánh giá đủ các kỹ năng trọng tâm</span></div>' +
          '<div class="exam-rule"><strong>' + (rawExam.pass_score_pct || 70) + '%</strong><span>Mức điểm đạt chuẩn hoàn thành</span></div>' +
          "</div>" +
          '<h3 style="margin:18px 0 10px">Cấu trúc kỹ năng trong đề:</h3>' +
          '<div class="exam-pre-skills">' + skillListHtml + "</div>" +
          (hasSpeaking ? '<div class="feedback ' + (sttSupported ? "feedback--info" : "feedback--hint") + '" style="margin-top:16px">' + icon("mic") + '<div><span class="feedback__title">' + (sttSupported ? "Đề có phần Nói (Speaking)" : "Thiết bị chưa hỗ trợ nhận diện giọng nói") + '</span><span class="feedback__text">Nếu micro không khả dụng hoặc không muốn thu âm, con luôn có nút <strong>Bỏ qua (không tính điểm)</strong> ở câu Nói để không bị trừ điểm.</span></div></div>' : "") +
          '<div class="cta-row" style="margin-top:22px">' +
          '<button class="btn btn--primary" type="button" id="exam-start-btn">' + icon("play") + "Bắt đầu tính giờ & Làm bài</button>" +
          '<a class="btn btn--outline" href="#/exams">Hủy, về danh sách</a>' +
          "</div></div>"
        );
        var startBtn = preEl.querySelector("#exam-start-btn");
        if (startBtn) {
          startBtn.addEventListener("click", function () {
            stage = "active";
            remainingSeconds = totalSeconds;
            startTimer();
            draw();
          });
        }
        return;
      }

      if (stage === "result" && resultSummary) {
        var r = resultSummary;
        var skillRows = Object.keys(r.bySkill).map(function (k) { return r.bySkill[k]; }).sort(function (a, b) {
          var ap = a.pct === null ? 999 : a.pct;
          var bp = b.pct === null ? 999 : b.pct;
          return ap - bp;
        });

        var skillBarsHtml = skillRows.map(function (sk) {
          var pctText = sk.pct === null ? "Đã bỏ qua" : (sk.pct + "% (" + sk.correct + "/" + sk.total + ")");
          var fillCls = sk.pct === null ? "is-skip" : (sk.pct >= 80 ? "is-strong" : sk.pct >= 65 ? "is-mid" : "is-weak");
          return '<div class="exam-skill-bar">' +
            '<div class="exam-skill-bar__head"><span>' + esc(sk.label_vi) + "</span><strong>" + esc(pctText) + "</strong></div>" +
            '<div class="exam-skill-bar__track"><div class="exam-skill-bar__fill ' + fillCls + '" style="width:' + (sk.pct === null ? 0 : sk.pct) + '%"></div></div>' +
            "</div>";
        }).join("");

        var reviewListHtml = r.details.map(function (d, idx) {
          var badgeCls = d.status === "correct" ? "is-ok" : d.status === "skipped" ? "is-skip" : "is-bad";
          var badgeLbl = d.status === "correct" ? "Đúng" : d.status === "skipped" ? "Bỏ qua" : d.status === "unanswered" ? "Chưa trả lời" : "Chưa đúng";
          var skLbl = (SKILL_META[d.skill] && SKILL_META[d.skill].label_vi) || d.skill;
          return '<article class="exam-rev-item">' +
            '<div class="exam-rev-item__head">' +
            '<span><strong>Câu ' + (idx + 1) + "</strong> · " + esc(skLbl) + "</span>" +
            '<span class="exam-rev-badge ' + badgeCls + '">' + esc(badgeLbl) + "</span>" +
            "</div>" +
            '<p class="exam-rev-item__q">' + esc(d.prompt_vi || d.prompt_en) + "</p>" +
            '<div class="exam-rev-item__ans">' +
            '<div><small>Bài làm của con:</small> <span>' + esc(d.userText) + "</span></div>" +
            (d.status !== "correct" && d.status !== "skipped" ? '<div><small>Đáp án đúng:</small> <strong>' + esc(d.expectedText) + "</strong></div>" : "") +
            "</div>" +
            '<p class="exam-rev-item__exp">' + icon("info") + " " + esc(d.explanation_vi) + "</p>" +
            "</article>";
        }).join("");

        var resEl = api.setView(
          '<section class="card exam-result-hero">' +
          '<div class="exam-result-score ' + (r.passed ? "is-pass" : "is-retry") + '">' +
          '<span class="exam-result-score__num">' + r.scorePct + '%</span>' +
          '<span class="exam-result-score__sub">' + r.correctCount + " / " + r.gradedCount + " câu đúng</span>" +
          "</div>" +
          '<div class="exam-result-meta">' +
          '<span class="chip chip--cyan">' + esc(meta.label) + "</span>" +
          (r.autoSubmitted ? '<span class="chip" style="background:rgba(245,158,11,0.2);color:#92400e">Hết giờ — Tự động nộp</span>' : "") +
          (r.skippedCount ? '<span class="chip">Đã bỏ qua ' + r.skippedCount + " câu Nói</span>" : "") +
          "<h1>" + (r.passed ? "Hoàn thành xuất sắc!" : "Đã hoàn thành — Cần ôn thêm vài kỹ năng") + "</h1>" +
          "<p>Thời gian làm bài: <strong>" + formatMMSS(r.elapsedSec) + "</strong> · Mục tiêu đạt chuẩn: " + r.passMark + "%.</p>" +
          '<div class="exam-result-actions">' +
          (r.wrongItems.length ? '<button class="btn btn--primary" type="button" id="exam-send-srs"' + (srsLogged ? " disabled" : "") + ">" + icon("refresh") + (srsLogged ? "Đã nạp vào Kho báu ôn tập" : "Nạp " + r.wrongItems.length + " câu sai vào Kho báu (SRS)") + "</button>" : "") +
          '<a class="btn btn--outline" href="#/assessment?subject=' + encodeURIComponent(rawExam.subject) + '">' + icon("chart") + "Xem Đánh giá & Gợi ý</a>" +
          '<button class="btn btn--outline" type="button" id="exam-retry-btn">' + icon("refresh") + "Làm lại đề này</button>" +
          '<a class="btn btn--ghost" href="#/exams">Về danh sách Kiểm tra</a>' +
          "</div></div></section>" +
          '<section class="card exam-skill-breakdown"><h2>Phân tích điểm theo từng kỹ năng (yếu nhất xếp trước)</h2><div class="exam-skill-bars">' + skillBarsHtml + "</div></section>" +
          '<section class="card exam-review-list"><h2>Xem lại bài làm & Giải thích chi tiết</h2>' + reviewListHtml + "</section>"
        );

        var srsBtn = resEl.querySelector("#exam-send-srs");
        if (srsBtn && !srsLogged) {
          srsBtn.addEventListener("click", function () {
            srsLogged = true;
            if (api.recordMistakeByLesson) {
              r.wrongItems.forEach(function (w) {
                api.recordMistakeByLesson(w.lesson_id, {
                  id: w.id,
                  skill: w.skill,
                  prompt_en: w.prompt_en,
                  prompt_vi: w.prompt_vi
                });
              });
            }
            if (api.toast) api.toast("Đã đưa " + r.wrongItems.length + " câu sai vào Kho báu cần chinh phục!");
            draw();
          });
        }
        var retryBtn = resEl.querySelector("#exam-retry-btn");
        if (retryBtn) {
          retryBtn.addEventListener("click", function () {
            renderExamRunner(rawExam, progress, api);
          });
        }
        return;
      }

      // Active exam stage
      var q = sessionQuestions[currentIdx];
      var resp = responses[q.id] || {};
      var answeredCount = sessionQuestions.filter(function (item) {
        return isResponseAnswered(item, responses[item.id]);
      }).length;

      var paletteHtml = sessionQuestions.map(function (item, idx) {
        var rItem = responses[item.id];
        var isAns = isResponseAnswered(item, rItem);
        var isSkip = Boolean(rItem && rItem.skipped);
        var isFlag = Boolean(flagged[item.id]);
        var cls = "exam-pal-btn" +
          (idx === currentIdx ? " is-current" : "") +
          (isSkip ? " is-skipped" : isAns ? " is-answered" : "") +
          (isFlag ? " is-flagged" : "");
        return '<button class="' + cls + '" type="button" data-pal-idx="' + idx + '" aria-label="Câu ' + (idx + 1) + '">' + (idx + 1) + "</button>";
      }).join("");

      var passageHtml = "";
      if (q.passage) {
        var pBody = q.passage.text_en
          ? '<p class="exam-passage__en">' + esc(q.passage.text_en) + "</p>"
          : "";
        if (q.passage.text_vi && (!q.passage.text_en || rawExam.subject === "math" || rawExam.subject === "toan_bgd")) {
          pBody += '<p class="exam-passage__vi">' + esc(q.passage.text_vi) + "</p>";
        }
        passageHtml = '<div class="exam-passage"><h4>' + esc(q.passage.title || "Ngữ cảnh chung") + "</h4>" + pBody + "</div>";
      }

      var bodyHtml = "";
      if (q.type === "mcq" || q.type === "listening_mcq") {
        var listenCtrl = q.type === "listening_mcq"
          ? '<div class="exam-listen-bar">' +
            '<button class="btn btn--primary btn--sm" type="button" id="exam-tts-play">' + icon("play") + "Nghe câu hỏi (Tốc độ chuẩn)</button>" +
            '<button class="btn btn--outline btn--sm" type="button" id="exam-tts-slow">' + icon("gauge") + "Nghe chậm</button>" +
            (ttsSupported ? "" : '<span class="muted">Thiết bị chưa hỗ trợ TTS — nội dung: "' + esc(q.audio_text) + '"</span>') +
            "</div>"
          : "";
        var optsHtml = (q.options || []).map(function (opt, optIdx) {
          var sel = resp.selectedIndex === optIdx;
          return '<button class="answer ' + (sel ? "is-selected" : "") + '" type="button" data-exam-opt="' + optIdx + '">' +
            '<span class="answer__key">' + "ABCD".charAt(optIdx) + "</span>" +
            '<span class="answer__text">' + esc(opt) + "</span>" +
            '<span class="answer__mark" aria-hidden="true"></span></button>';
        }).join("");
        bodyHtml = passageHtml + listenCtrl + '<div class="answers" role="group">' + optsHtml + "</div>";
      } else if (q.type === "typing") {
        bodyHtml = passageHtml + '<div class="exam-typing-wrap">' +
          '<input class="exam-text-input" id="exam-typing-input" type="text" autocomplete="off" autocapitalize="none" spellcheck="false" value="' + esc(resp.text || "") + '" placeholder="' + esc(q.placeholder || "Nhập đáp án của con...") + '">' +
          "</div>";
      } else if (q.type === "speaking") {
        var isSkipped = Boolean(resp.skipped);
        bodyHtml = '<div class="exam-speaking-box">' +
          '<div class="exam-speaking-target">' + esc(q.target_text) + "</div>" +
          (!sttSupported ? '<div class="feedback feedback--hint"><div><span class="feedback__title">Thiết bị chưa hỗ trợ nhận diện giọng nói</span><span class="feedback__text">Con hãy bấm nút <strong>Bỏ qua (không tính điểm)</strong> bên dưới để không bị ảnh hưởng điểm số.</span></div></div>' : "") +
          '<div class="exam-speaking-controls">' +
          (sttSupported ? '<button class="btn btn--primary" type="button" id="exam-stt-btn">' + icon("mic") + (hasMicStream ? "Đang nghe... (Chạm để dừng)" : "Bấm & Đọc to câu trên") + "</button>" : "") +
          '<button class="btn ' + (isSkipped ? "btn--primary" : sttSupported ? "btn--outline" : "btn--primary") + '" type="button" id="exam-skip-speaking">' + icon("arrow-right") + (isSkipped ? "Đã chọn: Bỏ qua (không tính điểm)" : "Bỏ qua (không hỗ trợ mic — không tính điểm)") + "</button>" +
          "</div>" +
          (resp.transcript ? '<div class="feedback feedback--info"><div><span class="feedback__title">Hệ thống nghe được:</span><span class="feedback__text">"' + esc(resp.transcript) + '" · Độ khớp ' + Math.round((resp.similarity || 0) * 100) + "%</span></div></div>" : "") +
          "</div>";
      } else if (q.type === "sort") {
        var map = resp.assignments || {};
        bodyHtml = '<div class="exam-sort-list">' +
          (q.items || []).map(function (it) {
            var catBtns = (q.categories || []).map(function (cat) {
              var active = map[it.id] === cat.id;
              return '<button class="btn btn--sm ' + (active ? "btn--primary" : "btn--outline") + '" type="button" data-sort-item="' + esc(it.id) + '" data-sort-cat="' + esc(cat.id) + '">' + esc(cat.label_vi) + "</button>";
            }).join("");
            return '<div class="exam-sort-row"><div class="exam-sort-row__label">' + esc(it.label_vi) + '</div><div class="exam-sort-row__btns">' + catBtns + "</div></div>";
          }).join("") +
          "</div>";
      } else if (q.type === "sequence") {
        var order = Array.isArray(resp.order) ? resp.order : (q._initialOrder || (q.steps || []).map(function (s) { return s.id; }));
        var stepById = {};
        (q.steps || []).forEach(function (st) { stepById[st.id] = st; });
        bodyHtml = '<div class="exam-seq-list">' +
          order.map(function (sid, pos) {
            var st = stepById[sid] || { label_vi: sid };
            return '<div class="exam-seq-row">' +
              '<span class="exam-seq-num">' + (pos + 1) + "</span>" +
              '<span class="exam-seq-label">' + esc(st.label_vi) + "</span>" +
              '<div class="exam-seq-arrows">' +
              '<button class="btn btn--outline btn--sm" type="button" data-seq-move="-1" data-seq-pos="' + pos + '"' + (pos === 0 ? " disabled" : "") + " aria-label=\"Lên\">↑</button>" +
              '<button class="btn btn--outline btn--sm" type="button" data-seq-move="1" data-seq-pos="' + pos + '"' + (pos === order.length - 1 ? " disabled" : "") + " aria-label=\"Xuống\">↓</button>" +
              "</div></div>";
          }).join("") +
          (!resp.touched ? '<button class="btn btn--outline btn--sm" type="button" id="exam-seq-confirm" style="margin-top:10px">' + icon("check") + "Xác nhận giữ thứ tự hiện tại</button>" : '<span class="muted" style="display:inline-block;margin-top:8px">Đã ghi nhận thứ tự của con.</span>') +
          "</div>";
      } else if (q.type === "math_input") {
        var unitHtml = q.unit_vi ? '<span class="exam-math-unit">' + esc(q.unit_vi) + "</span>" : "";
        var inputsHtml = q.input_mode === "fraction"
          ? '<div class="exam-frac-wrap">' +
            '<input class="exam-num-input" id="exam-frac-num" type="text" inputmode="numeric" placeholder="Tử" value="' + esc(resp.num || "") + '">' +
            '<span class="exam-frac-slash">/</span>' +
            '<input class="exam-num-input" id="exam-frac-den" type="text" inputmode="numeric" placeholder="Mẫu" value="' + esc(resp.den || "") + '">' +
            unitHtml + "</div>"
          : '<div class="exam-num-wrap">' +
            '<input class="exam-num-input exam-num-input--wide" id="exam-num-input" type="text" inputmode="decimal" placeholder="Nhập đáp số..." value="' + esc(resp.text || "") + '">' +
            unitHtml + "</div>";
        bodyHtml = passageHtml + inputsHtml +
          '<div style="margin-top:14px">' +
          '<button class="btn btn--outline btn--sm" type="button" id="exam-pad-toggle">' + icon("pen") + (scratchOpen ? "Ẩn bảng nháp" : "Mở bảng nháp tính tay") + "</button>" +
          (scratchOpen ? '<div class="exam-pad-box"><canvas id="exam-pad-canvas" width="520" height="220"></canvas><div class="exam-pad-tools"><button class="btn btn--ghost btn--sm" type="button" id="exam-pad-clear">Xóa nháp</button></div></div>' : "") +
          "</div>";
      }

      var skLbl = (SKILL_META[q.skill] && SKILL_META[q.skill].label_vi) || q.skill;
      var timerCls = remainingSeconds <= 60 ? "is-danger" : remainingSeconds <= 180 ? "is-warn" : "";

      var activeEl = api.setView(
        '<div class="exam-sticky-bar">' +
        '<div class="exam-sticky-bar__title"><strong>' + esc(rawExam.title) + "</strong><span>Đã làm " + answeredCount + " / " + sessionQuestions.length + " câu</span></div>" +
        '<div class="exam-sticky-bar__right">' +
        '<div id="exam-timer-badge" class="exam-timer ' + timerCls + '" aria-live="polite">' + formatMMSS(remainingSeconds) + "</div>" +
        '<button class="btn btn--primary btn--sm" type="button" id="exam-submit-btn">' + icon("check") + "Nộp bài</button>" +
        "</div></div>" +
        '<div class="exam-shell">' +
        '<section class="card exam-q-card">' +
        '<div class="exam-q-card__head">' +
        '<div class="meta-row"><span class="chip chip--cyan">Câu ' + (currentIdx + 1) + " / " + sessionQuestions.length + '</span><span class="chip">' + esc(skLbl) + '</span><span class="chip">' + esc(q.difficulty) + "</span></div>" +
        '<button class="btn btn--ghost btn--sm ' + (flagged[q.id] ? "is-flagged" : "") + '" type="button" id="exam-flag-btn">' + (flagged[q.id] ? "★ Đã đánh dấu" : "☆ Đánh dấu xem lại") + "</button>" +
        "</div>" +
        (q.prompt_vi ? '<h2 class="exam-q-prompt">' + esc(q.prompt_vi) + "</h2>" : "") +
        (q.prompt_en ? '<p class="exam-q-prompt-en">' + esc(q.prompt_en) + "</p>" : "") +
        bodyHtml +
        '<div class="exam-q-nav">' +
        '<button class="btn btn--outline" type="button" id="exam-prev-btn"' + (currentIdx === 0 ? " disabled" : "") + ">" + icon("arrow-left") + "Câu trước</button>" +
        '<button class="btn btn--primary" type="button" id="exam-next-btn"' + (currentIdx >= sessionQuestions.length - 1 ? " disabled" : "") + ">Câu tiếp theo " + icon("arrow-right") + "</button>" +
        "</div></section>" +
        '<aside class="card exam-pal-card"><h3>Bảng câu hỏi</h3><div class="exam-pal-grid">' + paletteHtml + '</div><p class="exam-pal-legend">Xanh: đã làm · Vàng: đánh dấu · Xám gạch: bỏ qua</p></aside>' +
        "</div>"
      );

      // Bind navigation & palette
      Array.prototype.forEach.call(activeEl.querySelectorAll("[data-pal-idx]"), function (b) {
        b.addEventListener("click", function () {
          currentIdx = parseInt(b.getAttribute("data-pal-idx"), 10) || 0;
          draw();
        });
      });
      var prevBtn = activeEl.querySelector("#exam-prev-btn");
      if (prevBtn) prevBtn.addEventListener("click", function () { if (currentIdx > 0) { currentIdx -= 1; draw(); } });
      var nextBtn = activeEl.querySelector("#exam-next-btn");
      if (nextBtn) nextBtn.addEventListener("click", function () { if (currentIdx < sessionQuestions.length - 1) { currentIdx += 1; draw(); } });

      var flagBtn = activeEl.querySelector("#exam-flag-btn");
      if (flagBtn) flagBtn.addEventListener("click", function () { flagged[q.id] = !flagged[q.id]; draw(); });

      var submitBtn = activeEl.querySelector("#exam-submit-btn");
      if (submitBtn) {
        submitBtn.addEventListener("click", function () {
          var missing = sessionQuestions.length - answeredCount;
          if (missing > 0 && !window.confirm("Con còn " + missing + " câu chưa trả lời. Con có chắc chắn muốn nộp bài ngay bây giờ?")) {
            return;
          }
          submitExam(false);
        });
      }

      // Bind question interactions
      Array.prototype.forEach.call(activeEl.querySelectorAll("[data-exam-opt]"), function (b) {
        b.addEventListener("click", function () {
          responses[q.id] = { selectedIndex: parseInt(b.getAttribute("data-exam-opt"), 10) };
          draw();
        });
      });

      var ttsPlay = activeEl.querySelector("#exam-tts-play");
      if (ttsPlay && api.tts) ttsPlay.addEventListener("click", function () { api.tts.speak(q.audio_text, { rate: 1 }); });
      var ttsSlow = activeEl.querySelector("#exam-tts-slow");
      if (ttsSlow && api.tts) ttsSlow.addEventListener("click", function () { api.tts.speak(q.audio_text, { rate: 0.72 }); });

      var typingInput = activeEl.querySelector("#exam-typing-input");
      if (typingInput) {
        typingInput.addEventListener("input", function () {
          responses[q.id] = { text: typingInput.value };
          var countEl = activeEl.querySelector(".exam-sticky-bar__title span");
          if (countEl) {
            var nowCount = sessionQuestions.filter(function (it) { return isResponseAnswered(it, responses[it.id]); }).length;
            countEl.textContent = "Đã làm " + nowCount + " / " + sessionQuestions.length + " câu";
          }
        });
      }

      var skipSpk = activeEl.querySelector("#exam-skip-speaking");
      if (skipSpk) {
        skipSpk.addEventListener("click", function () {
          responses[q.id] = { skipped: true };
          draw();
        });
      }
      var sttBtn = activeEl.querySelector("#exam-stt-btn");
      if (sttBtn && api.stt) {
        sttBtn.addEventListener("click", function () {
          if (hasMicStream) {
            api.stt.stop();
            hasMicStream = false;
            draw();
            return;
          }
          hasMicStream = true;
          draw();
          api.stt.listen(q.target_text, {
            onResult: function (transcripts) {
              hasMicStream = false;
              var scored = api.stt.score(q.target_text, transcripts);
              responses[q.id] = {
                skipped: false,
                transcript: scored.transcript || (transcripts && transcripts[0]) || "",
                similarity: scored.score || 0
              };
              draw();
            },
            onError: function () {
              hasMicStream = false;
              if (api.toast) api.toast("Không nhận được âm thanh — con có thể thử lại hoặc bấm Bỏ qua.");
              draw();
            }
          });
        });
      }

      Array.prototype.forEach.call(activeEl.querySelectorAll("[data-sort-item]"), function (b) {
        b.addEventListener("click", function () {
          var itemId = b.getAttribute("data-sort-item");
          var catId = b.getAttribute("data-sort-cat");
          var cur = Object.assign({}, (responses[q.id] && responses[q.id].assignments) || {});
          cur[itemId] = catId;
          responses[q.id] = { assignments: cur };
          draw();
        });
      });

      Array.prototype.forEach.call(activeEl.querySelectorAll("[data-seq-move]"), function (b) {
        b.addEventListener("click", function () {
          var delta = parseInt(b.getAttribute("data-seq-move"), 10);
          var pos = parseInt(b.getAttribute("data-seq-pos"), 10);
          var curOrder = (responses[q.id] && Array.isArray(responses[q.id].order)
            ? responses[q.id].order
            : (q._initialOrder || (q.steps || []).map(function (s) { return s.id; }))).slice();
          var target = pos + delta;
          if (target < 0 || target >= curOrder.length) return;
          var tmp = curOrder[pos];
          curOrder[pos] = curOrder[target];
          curOrder[target] = tmp;
          responses[q.id] = { order: curOrder, touched: true };
          draw();
        });
      });
      var seqConfirm = activeEl.querySelector("#exam-seq-confirm");
      if (seqConfirm) {
        seqConfirm.addEventListener("click", function () {
          var curOrder = (responses[q.id] && Array.isArray(responses[q.id].order)
            ? responses[q.id].order
            : (q._initialOrder || (q.steps || []).map(function (s) { return s.id; }))).slice();
          responses[q.id] = { order: curOrder, touched: true };
          draw();
        });
      }

      var numInput = activeEl.querySelector("#exam-num-input");
      if (numInput) {
        numInput.addEventListener("input", function () {
          responses[q.id] = { text: numInput.value };
        });
      }
      var fracNum = activeEl.querySelector("#exam-frac-num");
      var fracDen = activeEl.querySelector("#exam-frac-den");
      if (fracNum && fracDen) {
        var syncFrac = function () {
          responses[q.id] = { num: fracNum.value, den: fracDen.value };
        };
        fracNum.addEventListener("input", syncFrac);
        fracDen.addEventListener("input", syncFrac);
      }
      var padToggle = activeEl.querySelector("#exam-pad-toggle");
      if (padToggle) {
        padToggle.addEventListener("click", function () {
          scratchOpen = !scratchOpen;
          draw();
        });
      }
      bindScratchpad(activeEl);
    }

    draw();
  }

  return {
    SKILL_META: SKILL_META,
    SUBJECT_SKILLS: SUBJECT_SKILLS,
    shuffleQuestionOptions: shuffleQuestionOptions,
    gradeQuestion: gradeQuestion,
    gradeExam: gradeExam,
    renderHub: renderExamHub,
    renderRunner: renderExamRunner
  };
});
