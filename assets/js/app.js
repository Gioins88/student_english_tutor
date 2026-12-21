/* Space Explorer · PRJ-09 M1 prototype
   Offline-first, touch-first lesson player. No external dependencies. */
(function () {
  "use strict";

  var view = document.getElementById("view");
  var routeStatus = document.getElementById("route-status");
  var toastEl = document.getElementById("toast");
  var confettiLayer = document.getElementById("confetti-layer");
  var ttsBanner = document.getElementById("tts-banner");
  var wordTip = document.getElementById("word-tip");
  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  var GAME_LABEL = {
    balloon_pop: "Bóng bay",
    boss_battle: "Đấu Boss",
    memory_match: "Ghép cặp",
    detective_cloze: "Thám tử",
    listen_tap: "Nghe & chạm",
    word_typing: "Tự nhập từ",
    voice_challenge: "Đọc to"
  };
  var SKILL_LABEL = {
    vocabulary: "Từ vựng",
    grammar: "Ngữ pháp",
    reading: "Đọc hiểu",
    listening: "Nghe"
  };
  var POS_LABEL = {
    noun: "danh từ",
    verb: "động từ",
    adjective: "tính từ",
    adverb: "trạng từ",
    preposition: "giới từ",
    pronoun: "đại từ",
    conjunction: "liên từ",
    determiner: "từ hạn định",
    interjection: "thán từ",
    phrase: "cụm từ"
  };
  var STORE_KEY = "set.prj09.progress.v1";

  function $(sel, root) {
    return (root || document).querySelector(sel);
  }
  function $$(sel, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(sel));
  }
  function esc(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (ch) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
    });
  }
  function icon(name, cls) {
    return '<svg class="icon ' + (cls || "") + '" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-' + name + '"></use></svg>';
  }
  function clamp(n, min, max) {
    return Math.max(min, Math.min(max, n));
  }
  function normWord(value) {
    return String(value || "")
      .toLowerCase()
      .replace(/[^a-z\u00c0-\u024f' -]/g, "")
      .trim();
  }
  function todayKey() {
    var d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  function yesterdayKey() {
    var d = new Date();
    d.setDate(d.getDate() - 1);
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  function pct(part, total) {
    if (!total) return 0;
    return Math.round((part / total) * 100);
  }

  /* ---------------- progress store ---------------- */

  function defaultProgress() {
    return {
      xp: 0,
      stars: 0,
      streak: 0,
      lastActiveDay: null,
      remembered: {},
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
      examHistory: [],
      lastLesson: null,
      activeSubject: "english",
      bilingual: false,
      _resetAt: 0
    };
  }

  function loadProgress() {
    try {
      var raw = window.localStorage.getItem(STORE_KEY);
      if (!raw) return defaultProgress();
      var parsed = JSON.parse(raw);
      var base = defaultProgress();
      Object.keys(base).forEach(function (key) {
        if (typeof parsed[key] === typeof base[key] || (base[key] === null && parsed[key] !== undefined)) {
          base[key] = parsed[key] == null && base[key] !== null ? base[key] : parsed[key];
        }
      });
      ["remembered", "review", "answered", "voice", "lego", "mistakes", "games", "stickers", "sections"].forEach(function (key) {
        if (!base[key] || typeof base[key] !== "object") base[key] = {};
      });
      if (!Array.isArray(base.examHistory)) base.examHistory = [];
      return base;
    } catch (err) {
      return defaultProgress();
    }
  }

  var progress = loadProgress();

  function writeProgressRaw() {
    try {
      window.localStorage.setItem(STORE_KEY, JSON.stringify(progress));
    } catch (err) {
      toast("Không lưu được tiến độ trên thiết bị này.");
    }
  }

  function updateSyncFooter(st) {
    var el = document.getElementById("sync-footer-status");
    if (!el) return;
    if (!window.SET_SYNC) { el.textContent = ""; return; }
    var cfg = window.SET_SYNC.loadConfig();
    if (!cfg.enabled) { el.textContent = ""; return; }
    if (st && st.status === "syncing") {
      el.textContent = " · Drive: đang đồng bộ…";
    } else if (cfg.lastStatus === "error") {
      el.textContent = " · Drive: lỗi đồng bộ";
    } else if (cfg.lastSyncedAt) {
      el.textContent = " · Drive: đã đồng bộ";
    } else {
      el.textContent = " · Drive: sẵn sàng";
    }
  }

  function runCloudSync(force) {
    if (!window.SET_SYNC) return Promise.resolve({ skipped: true });
    return window.SET_SYNC.syncNow({
      force: Boolean(force),
      getLocal: function () { return progress; },
      applyMerged: applySyncedProgress,
      onStatus: updateSyncFooter
    });
  }

  function applySyncedProgress(merged) {
    if (!merged || typeof merged !== "object") return;
    var base = defaultProgress();
    Object.keys(base).forEach(function (key) {
      if (merged[key] !== undefined) base[key] = merged[key];
    });
    ["remembered", "review", "answered", "voice", "lego", "mistakes", "games", "stickers", "sections"].forEach(function (key) {
      if (!base[key] || typeof base[key] !== "object" || Array.isArray(base[key])) base[key] = {};
    });
    if (!Array.isArray(base.examHistory)) base.examHistory = [];
    progress = base;
    writeProgressRaw();
    var parts = parseHash();
    var path = parts[0] || "home";
    if (path === "home" || path === "rewards" || path === "exams" || path === "assessment") {
      currentRoute = null;
      route();
    }
  }

  function saveProgress() {
    writeProgressRaw();
    if (window.SET_SYNC) {
      window.SET_SYNC.scheduleSync({
        getLocal: function () { return progress; },
        applyMerged: applySyncedProgress,
        onStatus: updateSyncFooter
      }, 4000);
    }
  }

  function touchStreak() {
    var today = todayKey();
    if (progress.lastActiveDay === today) return;
    progress.streak = progress.lastActiveDay === yesterdayKey() ? (progress.streak || 0) + 1 : 1;
    progress.lastActiveDay = today;
  }

  function award(xp, stars) {
    touchStreak();
    progress.xp += xp || 0;
    progress.stars += stars || 0;
    saveProgress();
  }

  /* ---------------- toast / confetti ---------------- */

  var toastTimer = null;
  function toast(message) {
    if (!toastEl) return;
    toastEl.textContent = message;
    toastEl.classList.add("is-visible");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () {
      toastEl.classList.remove("is-visible");
    }, 2400);
  }

  function burstConfetti() {
    if (!confettiLayer || reduceMotion) return;
    var colors = ["#06b6d4", "#fbbf24", "#f97316", "#22c55e", "#fb7185", "#a5f3fc"];
    for (var i = 0; i < 26; i += 1) {
      var piece = document.createElement("span");
      piece.className = "confetti";
      piece.style.setProperty("--x", 42 + Math.random() * 16 + "%");
      piece.style.setProperty("--c", colors[i % colors.length]);
      piece.style.setProperty("--delay", (Math.random() * 0.14).toFixed(2) + "s");
      piece.style.setProperty("--rot", Math.round(Math.random() * 180) + "deg");
      piece.style.setProperty("--drift", Math.round((Math.random() - 0.5) * 220) + "px");
      confettiLayer.appendChild(piece);
      window.setTimeout(function (node) {
        return function () {
          if (node.parentNode) node.parentNode.removeChild(node);
        };
      }(piece), 1500);
    }
  }

  /* ---------------- speech ---------------- */

  var TTS = window.SETSpeech.tts;
  var STT = window.SETSpeech.stt;

  function showBanner() {
    if (ttsBanner) ttsBanner.hidden = false;
  }
  if (!TTS.supported && ttsBanner) ttsBanner.hidden = false;

  /* ---------------- data ---------------- */

  var SUBJECT_FILES = {
    english: "assets/data/lessons.json",
    science: "assets/data/science.json",
    math: "assets/data/math.json",
    ta_bgd: "assets/data/ta_bgd.json",
    toan_bgd: "assets/data/toan_bgd.json",
    tn_cn_bgd: "assets/data/tn_cn_bgd.json"
  };

  var SUBJECT_ORDER = ["english", "science", "math", "ta_bgd", "toan_bgd", "tn_cn_bgd"];

  function subjectKind(subject) {
    if (subject === "science" || subject === "tn_cn_bgd") return "science";
    if (subject === "math" || subject === "toan_bgd") return "math";
    return "english";
  }

  var MODEL = {
    lessons: [],
    bySubject: { english: [], science: [], math: [], ta_bgd: [], toan_bgd: [], tn_cn_bgd: [] },
    loaded: { english: false, science: false, math: false, ta_bgd: false, toan_bgd: false, tn_cn_bgd: false },
    exams: [],
    examsLoaded: false,
    idbLessons: [],
    source: "loading"
  };

  function normalizeLesson(raw) {
    if (!raw || typeof raw !== "object") return null;
    var vocab = Array.isArray(raw.vocabulary) ? raw.vocabulary : [];
    var grammar = Array.isArray(raw.grammar_patterns) ? raw.grammar_patterns : [];
    var readings = Array.isArray(raw.reading_dialogues) ? raw.reading_dialogues : [];
    var quiz = Array.isArray(raw.quiz_bank) ? raw.quiz_bank : [];
    var objectives = (raw.learning_objectives || []).map(function (item) {
      if (typeof item === "string") return item;
      return item.text_vi || item.text_en || "";
    }).filter(Boolean);
    var subject = SUBJECT_FILES[raw.subject] ? raw.subject : "english";
    var kind = subjectKind(subject);

    return {
      id: raw.lesson_id || raw.id || "lesson",
      subject: subject,
      contentLang: raw.content_lang || (kind === "english" ? "en" : "bilingual"),
      grade: raw.grade_level || (subject === "english" ? 4 : 3),
      cefr: raw.cefr || "A1",
      unit: raw.unit || "",
      title: raw.title || "Lesson",
      titleVi: raw.title_vi || raw.subtitle_vi || "",
      subtitleVi: raw.subtitle_vi || raw.title_vi || "",
      minutes: raw.estimated_minutes || 15,
      sourcePdf: raw.source_pdf || null,
      objectives: objectives,
      vocabulary: vocab,
      grammar: grammar,
      readings: readings,
      quiz: quiz,
      scienceBlocks: raw.science_blocks || null,
      mathBlocks: raw.math_blocks || null,
      metadata: raw.metadata || {}
    };
  }

  function extractLessonArray(payload) {
    if (Array.isArray(payload)) return payload;
    if (payload && Array.isArray(payload.lessons)) return payload.lessons;
    if (payload && (payload.lesson_id || payload.id)) return [payload];
    return [];
  }

  function rebuildLessonsPool() {
    var byId = {};
    var order = [];
    function put(item) {
      if (!item || !item.id) return;
      if (!byId[item.id]) order.push(item.id);
      byId[item.id] = item;
    }
    SUBJECT_ORDER.forEach(function (subj) {
      (MODEL.bySubject[subj] || []).forEach(put);
    });
    readCustomLessons().concat(MODEL.idbLessons || []).forEach(function (raw) {
      var norm = normalizeLesson(raw);
      if (norm) put(norm);
    });
    MODEL.lessons = order.map(function (id) { return byId[id]; });
  }

  function fallbackForSubject(subject) {
    if (subject === "science") return window.SET_FALLBACK_SCIENCE || null;
    if (subject === "math") return window.SET_FALLBACK_MATH || null;
    return window.SET_FALLBACK_DATA || null;
  }

  function setSubjectData(subject, payload, source) {
    var list = extractLessonArray(payload).map(normalizeLesson).filter(Boolean);
    MODEL.bySubject[subject] = list;
    MODEL.loaded[subject] = true;
    MODEL.source = source;
    rebuildLessonsPool();
  }

  function loadSubjectData(subject) {
    subject = SUBJECT_FILES[subject] ? subject : "english";
    if (MODEL.loaded[subject]) return Promise.resolve(MODEL.bySubject[subject]);
    var fb = fallbackForSubject(subject);
    if (!/^https?:$/.test(window.location.protocol) && fb) {
      setSubjectData(subject, fb, "embedded");
      return Promise.resolve(MODEL.bySubject[subject]);
    }
    return fetch(SUBJECT_FILES[subject], { cache: "no-cache" })
      .then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      })
      .then(function (payload) {
        setSubjectData(subject, payload, "json");
        return MODEL.bySubject[subject];
      })
      .catch(function () {
        if (fb) {
          setSubjectData(subject, fb, "embedded");
        } else {
          MODEL.loaded[subject] = true;
          rebuildLessonsPool();
        }
        return MODEL.bySubject[subject];
      });
  }

  function loadData() {
    var initial = progress.activeSubject || "english";
    var tasks = [loadSubjectData("english"), loadIdbLessons()];
    if (initial !== "english") tasks.push(loadSubjectData(initial));
    return Promise.all(tasks).then(function () {
      rebuildLessonsPool();
    });
  }

  function loadExamsData() {
    if (MODEL.examsLoaded) return Promise.resolve(MODEL.exams);
    if (!/^https?:$/.test(window.location.protocol)) {
      MODEL.examsLoaded = true;
      return Promise.resolve(MODEL.exams);
    }
    return fetch("assets/data/exams.json", { cache: "no-cache" })
      .then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      })
      .then(function (payload) {
        MODEL.exams = Array.isArray(payload && payload.exams) ? payload.exams : [];
        MODEL.examsLoaded = true;
        return MODEL.exams;
      })
      .catch(function () {
        MODEL.examsLoaded = true;
        return MODEL.exams;
      });
  }

  function examById(id) {
    return MODEL.exams.filter(function (ex) { return ex && ex.exam_id === id; })[0] || null;
  }

  function lessonById(id) {
    return MODEL.lessons.filter(function (lesson) {
      return lesson.id === id;
    })[0] || null;
  }

  function countRemembered(lesson) {
    return lesson.vocabulary.filter(function (item) {
      return !!progress.remembered[lesson.id + ":" + item.id];
    }).length;
  }

  function getComprehensionQuestions(lesson) {
    if (!lesson) return [];
    var all = Array.isArray(lesson.quiz) ? lesson.quiz : [];
    var rq = all.filter(function (q) { return q && q.skill === "reading"; });
    var target = Math.min(10, all.length);
    if (rq.length >= target) return rq;
    var out = rq.slice();
    var seen = {};
    out.forEach(function (q) { if (q && q.id) seen[q.id] = true; });
    all.forEach(function (q) {
      if (out.length < target && q && (!q.id || !seen[q.id])) {
        out.push(q);
        if (q.id) seen[q.id] = true;
      }
    });
    return out;
  }

  function shuffleQuestionOptions(item) {
    if (!item || !Array.isArray(item.options) || item.options.length < 2) return item;
    var order = item.options.map(function (_, idx) { return idx; });
    for (var i = order.length - 1; i > 0; i -= 1) {
      var j = Math.floor(Math.random() * (i + 1));
      var tmp = order[i];
      order[i] = order[j];
      order[j] = tmp;
    }
    var newOpts = order.map(function (origIdx) { return item.options[origIdx]; });
    var newAnswerIndex = order.indexOf(item.answer_index);
    return Object.assign({}, item, {
      options: newOpts,
      answer_index: newAnswerIndex >= 0 ? newAnswerIndex : 0
    });
  }

  function markSectionProgress(lessonId, sectionKey, itemId, totalCount) {
    if (!lessonId || !sectionKey) return;
    if (!progress.sections || typeof progress.sections !== "object") progress.sections = {};
    var key = lessonId + ":" + sectionKey;
    var rec = progress.sections[key] || { solved: {}, total: totalCount || 0, updatedAt: 0 };
    if (itemId) rec.solved[String(itemId)] = true;
    var done = Object.keys(rec.solved).length;
    rec.total = Math.max(rec.total || 0, totalCount || 0, done);
    rec.done = done;
    rec.completed = rec.total > 0 && done >= rec.total;
    rec.updatedAt = Date.now();
    progress.sections[key] = rec;
    saveProgress();
  }

  function subjectGamesOrder(subject) {
    var kind = subjectKind(subject);
    if (kind === "science") return ["boss", "balloon", "memory", "detective"];
    if (kind === "math") return ["boss", "balloon", "detective"];
    return ["balloon", "boss", "memory", "detective", "listen", "typing", "speak"];
  }

  function getLessonSections(lesson) {
    if (!lesson) return [];
    var dueCount = dueMistakes(lesson.id).length;
    var roundCap = window.SET_GAMES && window.SET_GAMES.getRoundCount
      ? window.SET_GAMES.getRoundCount("boss", lesson, lesson.quiz)
      : Math.min(10, (lesson.quiz || []).length);

    var kind = subjectKind(lesson.subject);
    if (kind === "science") {
      var sb = lesson.scienceBlocks || {};
      var cards = Array.isArray(sb.concept_cards) ? sb.concept_cards : [];
      var sorts = Array.isArray(sb.sort_challenges) ? sb.sort_challenges : [];
      var seqs = Array.isArray(sb.sequence_challenges) ? sb.sequence_challenges : [];
      var compQs = getComprehensionQuestions(lesson);
      return [
        { key: "science-concepts", shortLabel: "Khái niệm", icon: "flask", title: "Thẻ Khái niệm 3D", desc: "Lật thẻ nắm vững khái niệm và ví dụ thực tế (hỗ trợ song ngữ).", total: cards.length, meta: cards.length + " khái niệm" },
        { key: "comprehension", shortLabel: "Đọc hiểu", icon: "book", title: "Đọc hiểu Khoa học", desc: "Đọc giải thích hiện tượng và trả lời câu hỏi trắc nghiệm.", total: compQs.length, meta: compQs.length + " câu hỏi" },
        { key: "science-sort", shortLabel: "Phân loại", icon: "target", title: "Phân loại (Category Sorter)", desc: "Chạm xếp các vật/hiện tượng vào đúng giỏ thuộc tính.", total: sorts.length, meta: sorts.length + " thử thách" },
        { key: "science-seq", shortLabel: "Quy trình", icon: "refresh", title: "Xếp Quy trình (Sequencer)", desc: "Sắp xếp đúng thứ tự chu trình tự nhiên và thí nghiệm.", total: seqs.length, meta: seqs.length + " quy trình" },
        { key: "games", shortLabel: "Games", icon: "spark", title: "Mini-games Khoa học", desc: "Đấu Boss, Bóng bay, Lật thẻ khái niệm và Thám tử Khoa học.", total: subjectGamesOrder(lesson.subject).length, meta: roundCap + " câu/lượt · 4 game" },
        { key: "review", shortLabel: "Ôn tập", icon: "refresh", title: "Kho báu cần chinh phục", desc: "Ôn lại các câu hay nhầm theo lịch Spaced Repetition.", total: dueCount, meta: dueCount + " mục cần ôn" }
      ];
    }
    if (kind === "math") {
      var mb = lesson.mathBlocks || {};
      var puzzles = Array.isArray(mb.theory_puzzles) ? mb.theory_puzzles : [];
      var examples = Array.isArray(mb.worked_examples) ? mb.worked_examples : [];
      var allProbs = Array.isArray(mb.math_problems) ? mb.math_problems : [];
      var wordProbs = allProbs.filter(function (p) { return p && p.problem_type === "step_word_problem"; });
      var pracProbs = allProbs.filter(function (p) { return p && p.problem_type !== "step_word_problem"; });
      return [
        { key: "math-theory", shortLabel: "Lý thuyết", icon: "spark", title: "Giải đố Lý thuyết", desc: "Ôn quy tắc cốt lõi qua trò chơi phá giải hiểu nhầm kèm gợi ý từng bước.", total: puzzles.length, meta: puzzles.length + " câu đố" },
        { key: "math-examples", shortLabel: "Ví dụ mẫu", icon: "book", title: "Ví dụ mẫu từng bước", desc: "Mở từng bước giải để hiểu bản chất bài toán (có chế độ Song ngữ).", total: examples.length, meta: examples.length + " ví dụ" },
        { key: "math-practice", shortLabel: "Luyện tập", icon: "calc", title: "Luyện tập & Bảng nháp", desc: "Giải bài trên Math NumPad, phân số, so sánh kèm bảng vẽ nháp iPad.", total: pracProbs.length, meta: pracProbs.length + " bài toán" },
        { key: "math-word", shortLabel: "Toán đố", icon: "pen", title: "Toán có lời văn chia chặng", desc: "Giải từng bước nhỏ giúp trẻ không bị ngợp trước đề dài.", total: wordProbs.length, meta: wordProbs.length + " bài toán đố" },
        { key: "games", shortLabel: "Games", icon: "spark", title: "Speed Math & Boss Battle", desc: "Tính nhanh tiếp nhiên liệu tên lửa và hạ Boss Số học.", total: subjectGamesOrder(lesson.subject).length, meta: roundCap + " câu/lượt · 3 game" },
        { key: "review", shortLabel: "Ôn tập", icon: "refresh", title: "Kho báu cần chinh phục", desc: "Ôn lại bài toán từng làm sai đúng thời điểm.", total: dueCount, meta: dueCount + " mục cần ôn" }
      ];
    }
    var engCompQs = getComprehensionQuestions(lesson);
    return [
      { key: "vocab", shortLabel: "Từ vựng", icon: "book", title: "Flashcard 3D + Word Builder", desc: "Lật thẻ, nghe phát âm, ghép chữ và luyện đọc to.", total: lesson.vocabulary.length, meta: lesson.vocabulary.length + " thẻ" },
      { key: "grammar", shortLabel: "Ngữ pháp", icon: "target", title: "Sentence Lego", desc: "Xếp khối từ theo màu để lắp mẫu câu đúng.", total: lesson.grammar.length, meta: lesson.grammar.length + " mẫu câu" },
      { key: "read", shortLabel: "Đọc & Nghe", icon: "ear", title: "Đọc & Nghe", desc: "Chạm từng từ để nghe, nghe chậm từng câu và luyện micro.", total: lesson.readings.length, meta: lesson.readings.length + " đoạn hội thoại" },
      { key: "comprehension", shortLabel: "Đọc hiểu", icon: "book", title: "Đọc hiểu (Reading)", desc: "Đọc cả đoạn văn và trả lời danh sách câu hỏi trắc nghiệm.", total: engCompQs.length, meta: engCompQs.length + " câu hỏi" },
      { key: "games", shortLabel: "Games", icon: "spark", title: "7 Mini-games", desc: "Bóng bay, Boss, Kho báu, Thám tử, Nghe, Gõ từ và Đọc to.", total: subjectGamesOrder("english").length, meta: "7 trò chơi" },
      { key: "quiz", shortLabel: "Luyện nhanh", icon: "bolt", title: "Luyện nhanh", desc: "Thử nhanh một lượt câu hỏi trắc nghiệm.", total: lesson.quiz.length, meta: lesson.quiz.length + " câu hỏi" },
      { key: "review", shortLabel: "Ôn tập", icon: "refresh", title: "Kho báu cần chinh phục", desc: "Ôn lại đúng lúc con sắp quên theo Spaced Repetition.", total: dueCount, meta: dueCount + " mục cần ôn" }
    ];
  }

  function getSectionStatus(lesson, sectionKey, totalOverride) {
    if (!lesson) return { status: "not_started", done: 0, total: 0, label: "Chưa học" };
    var sec = (progress.sections || {})[lesson.id + ":" + sectionKey];
    var done = sec && sec.solved ? Object.keys(sec.solved).length : 0;
    var total = typeof totalOverride === "number" ? totalOverride : (sec ? sec.total || 0 : 0);

    if (sectionKey === "vocab") {
      total = lesson.vocabulary.length;
      done = Math.max(done, countRemembered(lesson));
    } else if (sectionKey === "grammar") {
      total = lesson.grammar.length;
      var legoDone = lesson.grammar.filter(function (p) { return !!progress.lego[lesson.id + ":" + p.id]; }).length;
      done = Math.max(done, legoDone);
    } else if (sectionKey === "games") {
      var order = subjectGamesOrder(lesson.subject);
      total = order.length;
      var played = order.filter(function (g) { return !!progress.games["game:" + lesson.id + ":" + g]; }).length;
      done = Math.max(done, played);
    } else if (sectionKey === "quiz") {
      total = lesson.quiz.length;
      var ans = lesson.quiz.filter(function (q) { return !!progress.answered[lesson.id + ":" + q.id]; }).length;
      done = Math.max(done, ans);
    } else if (sectionKey === "review") {
      var due = dueMistakes(lesson.id).length;
      if (done === 0) return { status: "not_started", done: 0, total: due, label: "Chưa học" };
      if (due > 0) return { status: "in_progress", done: done, total: done + due, label: "Đang học " + done + "/" + (done + due) };
      return { status: "done", done: done, total: done, label: "Đã học ✓" };
    }

    if (total > 0 && done >= total) return { status: "done", done: done, total: total, label: "Đã học ✓" };
    if (done > 0) return { status: "in_progress", done: done, total: total, label: total ? "Đang học " + done + "/" + total : "Đang học" };
    return { status: "not_started", done: 0, total: total, label: "Chưa học" };
  }

  function getLessonStatus(lesson) {
    var sections = getLessonSections(lesson).filter(function (s) { return s.key !== "review" && s.key !== "quiz"; });
    var completed = 0;
    var started = 0;
    sections.forEach(function (s) {
      var st = getSectionStatus(lesson, s.key, s.total);
      if (st.status === "done") {
        completed += 1;
        started += 1;
      } else if (st.status === "in_progress") {
        started += 1;
      }
    });
    if (sections.length && completed >= sections.length) {
      return { status: "done", done: completed, total: sections.length, label: "Đã học xong ✓" };
    }
    if (started > 0) {
      return { status: "in_progress", done: completed, total: sections.length, label: "Đang học (" + completed + "/" + sections.length + " phần)" };
    }
    return { status: "not_started", done: 0, total: sections.length, label: "Chưa học" };
  }

  function statusPillHtml(st) {
    var cls = st.status === "done" ? "status-pill--done" : st.status === "in_progress" ? "status-pill--progress" : "status-pill--todo";
    return '<span class="status-pill ' + cls + '">' + esc(st.label) + "</span>";
  }

  function tabDotHtml(st) {
    if (!st || st.status === "not_started") return "";
    return '<span class="tab-dot ' + (st.status === "done" ? "tab-dot--done" : "tab-dot--progress") + '" aria-hidden="true"></span>';
  }

  function findMeaning(lesson, word) {
    var key = normWord(word);
    if (!key) return null;
    for (var i = 0; i < lesson.vocabulary.length; i += 1) {
      var item = lesson.vocabulary[i];
      if (normWord(item.word) === key) return item;
    }
    for (var j = 0; j < lesson.vocabulary.length; j += 1) {
      var candidate = lesson.vocabulary[j];
      if (key.length > 3 && normWord(candidate.word).indexOf(key) !== -1) return candidate;
    }
    return null;
  }

  /* ---------------- practice module API ---------------- */

  function setupPracticeApi() {
    if (!window.SET_M2) return;
    window.SET_M2.setApi({
      esc: esc,
      icon: icon,
      toast: toast,
      confetti: burstConfetti,
      speak: TTS.speak,
      onWordComplete: function (lesson, item) {
        var key = lesson.id + ":" + item.id;
        var first = !progress.remembered[key];
        progress.remembered[key] = true;
        delete progress.review[key];
        award(first ? 8 : 2, first ? 1 : 0);
        maybeAwardLessonSticker(lesson);
        markSectionProgress(lesson.id, "vocab", item.id, lesson.vocabulary.length);
        saveProgress();
        toast(first ? "Ghép đúng! +8 XP và +1 Sao." : "Ghép lại đúng rồi! +2 XP.");
      },
      onLegoComplete: function (lesson, pattern) {
        var key = lesson.id + ":" + pattern.id;
        var first = !progress.lego[key];
        progress.lego[key] = true;
        award(first ? 8 : 2, first ? 1 : 0);
        markSectionProgress(lesson.id, "grammar", pattern.id, lesson.grammar.length);
        saveProgress();
        toast(first ? "Lắp câu đúng! +8 XP và +1 Sao." : "Lắp lại đúng rồi! +2 XP.");
      },
      onVoiceScore: function (payload) {
        var today = todayKey();
        var key = "voice:" + payload.key;
        var record = progress.voice[key];
        var best = record && record.day === today ? record.stars : 0;
        var improved = payload.stars > best;
        if (!record || record.day !== today || improved) {
          progress.voice[key] = {
            day: today,
            stars: Math.max(best, payload.stars),
            score: Math.round(payload.score * 100) / 100
          };
        }
        if (improved) {
          if (payload.stars >= 2) award(4, 1);
          else if (payload.stars === 1) award(1, 0);
        }
        saveProgress();
      }
    });
  }

  /* ---------------- M3 retention + games API ---------------- */

  var STICKER_LABELS = {
    sticker_balloon: "Bóng bay tinh nghịch",
    sticker_boss: "Hiệp sĩ diệt Boss",
    sticker_memory: "Nhà thám hiểm kho báu",
    sticker_detective: "Thám tử từ vựng",
    sticker_listen: "Tai thính vàng",
    sticker_typing: "Siêu sao Chính tả",
    sticker_speak: "Phi hành gia Phát âm",
    sticker_sci_sorter: "Nhà phân loại tài ba",
    sticker_sci_seq: "Bậc thầy quy trình",
    sticker_sci_boss: "Nhà khoa học nhí",
    sticker_math_pad: "Kiện tướng giải toán",
    sticker_math_word: "Thám tử toán đố",
    sticker_math_rocket: "Tên lửa tính nhẩm",
    sticker_lesson: "Ngôi sao bài học"
  };

  function maybeAwardLessonSticker(lesson) {
    if (!lesson || !progress || !progress.remembered) return;
    var all = lesson.vocabulary.length > 0 && lesson.vocabulary.every(function (item) {
      return !!progress.remembered[lesson.id + ":" + item.id];
    });
    if (all && !progress.stickers.sticker_lesson) {
      progress.stickers.sticker_lesson = {
        id: "sticker_lesson",
        label: STICKER_LABELS.sticker_lesson,
        lessonId: lesson.id,
        date: todayKey()
      };
      award(10, 2);
      toast("Con đã nhớ hết từ vựng! Mở Sticker Ngôi sao bài học.");
    }
  }

  function mistakeKey(lesson, item) {
    return lesson.id + ":" + item.id;
  }

  function recordMistake(lesson, item) {
    if (!window.SET_SRS || !lesson || !item) return;
    var key = mistakeKey(lesson, item);
    var record = progress.mistakes[key];
    var now = Date.now();
    if (!record) {
      record = window.SET_SRS.createRecord({
        subject: lesson.subject || "english",
        lessonId: lesson.id,
        itemId: item.id,
        quizId: item.id,
        skill: item.skill,
        section: "quiz_bank",
        now: now
      });
    }
    progress.mistakes[key] = window.SET_SRS.recordWrong(record, now);
    saveProgress();
  }

  function reviewItem(lesson, item, correct) {
    if (!window.SET_SRS || !lesson || !item) return;
    var key = mistakeKey(lesson, item);
    var record = progress.mistakes[key];
    if (!record) return;
    progress.mistakes[key] = window.SET_SRS.recordReview(record, correct, Date.now());
    saveProgress();
  }

  function resolveReviewItem(lesson, record) {
    if (!lesson || !record) return null;
    var targetId = record.quizId || record.itemId;
    if (!targetId) return null;

    var quizHit = (lesson.quiz || []).filter(function (item) {
      return item && (item.id === targetId || item.id === record.itemId);
    })[0];
    if (quizHit && Array.isArray(quizHit.options) && quizHit.options.length >= 2) {
      return quizHit;
    }

    var compQs = getComprehensionQuestions(lesson) || [];
    var compHit = compQs.filter(function (item) {
      return item && (item.id === targetId || item.id === record.itemId);
    })[0];
    if (compHit && Array.isArray(compHit.options) && compHit.options.length >= 2) {
      return {
        id: targetId,
        skill: compHit.skill || "reading",
        prompt_en: compHit.prompt_en || compHit.prompt_vi || "",
        prompt_vi: compHit.prompt_vi || "",
        options: compHit.options,
        answer_index: compHit.answer_index,
        hint_vi: compHit.hint_vi || "Đọc kỹ lại câu hỏi và đoạn văn.",
        explanation_vi: compHit.explanation_vi || ""
      };
    }

    var puzzles = (lesson.mathBlocks && Array.isArray(lesson.mathBlocks.theory_puzzles))
      ? lesson.mathBlocks.theory_puzzles
      : [];
    var puzzleHit = puzzles.filter(function (pz) {
      return pz && (pz.id === targetId || pz.id === record.itemId);
    })[0];
    if (puzzleHit && Array.isArray(puzzleHit.options) && puzzleHit.options.length >= 2) {
      return {
        id: targetId,
        skill: "math",
        prompt_en: puzzleHit.prompt_en || puzzleHit.prompt_vi || puzzleHit.title_vi || "",
        prompt_vi: puzzleHit.prompt_vi || puzzleHit.title_vi || "",
        options: puzzleHit.options,
        answer_index: puzzleHit.answer_index,
        hint_vi: (Array.isArray(puzzleHit.hints) && puzzleHit.hints[0]) || "Xem lại quy tắc lý thuyết.",
        explanation_vi: puzzleHit.explanation_vi || ""
      };
    }

    var vocabList = Array.isArray(lesson.vocabulary) ? lesson.vocabulary : [];
    var vocabHit = vocabList.filter(function (v) {
      return v && (v.id === targetId || v.id === record.itemId);
    })[0];
    if (vocabHit && vocabHit.word && vocabHit.meaning_vi) {
      var distractors = [];
      vocabList.forEach(function (v) {
        if (v && v.id !== vocabHit.id && v.meaning_vi && v.meaning_vi !== vocabHit.meaning_vi && distractors.indexOf(v.meaning_vi) === -1 && distractors.length < 3) {
          distractors.push(v.meaning_vi);
        }
      });
      if (distractors.length >= 1) {
        var opts = [vocabHit.meaning_vi].concat(distractors);
        var seed = targetId.split("").reduce(function (acc, ch) { return acc + ch.charCodeAt(0); }, 0);
        var pos = seed % opts.length;
        var shuffled = opts.slice(1);
        shuffled.splice(pos, 0, opts[0]);
        return {
          id: targetId,
          skill: "vocabulary",
          prompt_en: "What does \"" + vocabHit.word + "\" mean?",
          prompt_vi: "Từ \"" + vocabHit.word + "\" có nghĩa là gì?",
          options: shuffled,
          answer_index: pos,
          hint_vi: vocabHit.mnemonic_vi || (vocabHit.example_vi ? "Ví dụ: " + vocabHit.example_vi : "Xem lại thẻ từ vựng."),
          explanation_vi: vocabHit.word + (vocabHit.ipa ? " " + vocabHit.ipa : "") + " = " + vocabHit.meaning_vi
        };
      }
    }

    return null;
  }

  function dueMistakes(lessonId) {
    if (!window.SET_SRS) return [];
    var now = Date.now();
    var records = Object.keys(progress.mistakes).map(function (key) {
      return progress.mistakes[key];
    }).filter(function (record) {
      if (!record || (lessonId && record.lessonId !== lessonId)) return false;
      var l = lessonById(record.lessonId);
      return !!(l && resolveReviewItem(l, record));
    });
    return window.SET_SRS.prioritise(window.SET_SRS.dueRecords(records, now), now);
  }

  function makeGamesApi(lesson) {
    return {
      esc: esc,
      icon: icon,
      toast: toast,
      confetti: burstConfetti,
      speak: TTS.speak,
      recordMistake: function (item) {
        recordMistake(lesson, item);
      },
      completeGame: function (payload) {
        return completeGame(lesson, payload);
      }
    };
  }

  function completeGame(lesson, payload) {
    var key = "game:" + lesson.id + ":" + payload.type;
    var previous = progress.games[key];
    var first = !previous;
    var best = previous ? previous.bestStars || 0 : 0;
    progress.games[key] = {
      plays: previous ? (previous.plays || 0) + 1 : 1,
      bestStars: Math.max(best, payload.stars || 0),
      lastPlayed: Date.now()
    };
    var stickerId = payload.sticker;
    var newSticker = false;
    if (stickerId && !progress.stickers[stickerId]) {
      progress.stickers[stickerId] = {
        id: stickerId,
        label: STICKER_LABELS[stickerId] || "Sticker mới",
        lessonId: lesson.id,
        date: todayKey()
      };
      newSticker = true;
    }
    if (first) {
      award((payload.xp || 0) + 12, Math.max(1, payload.stars || 1));
    } else if ((payload.stars || 0) > best) {
      award(4, 1);
    } else {
      award(2, 0);
    }
    markSectionProgress(lesson.id, "games", payload.type, subjectGamesOrder(lesson.subject).length);
    saveProgress();
    return {
      newSticker: newSticker,
      stickerLabel: stickerId ? STICKER_LABELS[stickerId] : ""
    };
  }

  /* ---------------- IndexedDB + custom lessons / parent backup API ---------------- */

  var CUSTOM_LESSONS_KEY = "set.prj09.customLessons.v1";
  var IDB_NAME = "set_prj09_db";
  var IDB_STORE = "lessons";

  function openIdb() {
    return new Promise(function (resolve, reject) {
      if (!window.indexedDB) return reject(new Error("no-idb"));
      var req = window.indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: "lesson_id" });
        }
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error || new Error("idb-open-failed")); };
    });
  }

  function loadIdbLessons() {
    return openIdb().then(function (db) {
      return new Promise(function (resolve) {
        var tx = db.transaction(IDB_STORE, "readonly");
        var store = tx.objectStore(IDB_STORE);
        var req = store.getAll();
        req.onsuccess = function () {
          MODEL.idbLessons = Array.isArray(req.result) ? req.result : [];
          resolve(MODEL.idbLessons);
        };
        req.onerror = function () { resolve([]); };
      });
    }).catch(function () {
      return [];
    });
  }

  function saveIdbLesson(raw) {
    return openIdb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(IDB_STORE, "readwrite");
        tx.objectStore(IDB_STORE).put(raw);
        tx.oncomplete = function () { resolve(); };
        tx.onerror = function () { reject(tx.error); };
      });
    });
  }

  function readCustomLessons() {
    try {
      var raw = window.localStorage.getItem(CUSTOM_LESSONS_KEY);
      var list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list : [];
    } catch (err) {
      return [];
    }
  }

  function writeCustomLessons(list) {
    try {
      window.localStorage.setItem(CUSTOM_LESSONS_KEY, JSON.stringify(list));
    } catch (err) {
      toast("Không lưu được bài học mới trên thiết bị này.");
    }
  }

  function addLessonFromParent(raw) {
    if (!raw || typeof raw !== "object") throw new Error("Dữ liệu bài học không hợp lệ.");
    if (!raw.lesson_id || !raw.title) throw new Error("Bài học thiếu lesson_id hoặc title.");
    var subj = raw.subject === "science" || raw.subject === "math" ? raw.subject : "english";
    if (subj === "english") {
      if (!Array.isArray(raw.vocabulary) || !raw.vocabulary.length) throw new Error("Bài học chưa có vocabulary.");
      if (!Array.isArray(raw.grammar_patterns) || !raw.grammar_patterns.length) throw new Error("Bài học chưa có grammar_patterns.");
      if (!Array.isArray(raw.quiz_bank) || raw.quiz_bank.length < 5) throw new Error("Bài học cần ít nhất 5 quiz item.");
    } else if (subj === "science") {
      if (!raw.science_blocks && (!Array.isArray(raw.quiz_bank) || !raw.quiz_bank.length)) {
        throw new Error("Bài Khoa học cần có science_blocks hoặc quiz_bank.");
      }
    } else if (subj === "math") {
      if (!raw.math_blocks && (!Array.isArray(raw.quiz_bank) || !raw.quiz_bank.length)) {
        throw new Error("Bài Toán cần có math_blocks hoặc quiz_bank.");
      }
    }
    var normalized = normalizeLesson(raw);
    if (subj !== "english") {
      MODEL.idbLessons = (MODEL.idbLessons || []).filter(function (entry) {
        return entry && entry.lesson_id !== raw.lesson_id;
      }).concat([raw]);
      saveIdbLesson(raw).catch(function () {
        var custom = readCustomLessons().filter(function (entry) {
          return entry && entry.lesson_id !== raw.lesson_id;
        });
        custom.push(raw);
        writeCustomLessons(custom);
      });
    } else {
      var custom = readCustomLessons().filter(function (entry) {
        return entry && entry.lesson_id !== raw.lesson_id;
      });
      custom.push(raw);
      writeCustomLessons(custom);
    }
    rebuildLessonsPool();
    return normalized;
  }

  function exportBackup() {
    return {
      app: "student_english_tutor",
      project: "PRJ-09",
      exported_at: new Date().toISOString(),
      progress: progress,
      custom_lessons: readCustomLessons().concat(MODEL.idbLessons || [])
    };
  }

  function restoreBackup(payload) {
    if (!payload || typeof payload !== "object" || !payload.progress || typeof payload.progress !== "object") {
      throw new Error("Tệp sao lưu không đúng định dạng.");
    }
    var base = defaultProgress();
    Object.keys(base).forEach(function (key) {
      if (payload.progress[key] !== undefined) base[key] = payload.progress[key];
    });
    ["remembered", "review", "answered", "voice", "lego", "mistakes", "games", "stickers", "sections"].forEach(function (key) {
      if (!base[key] || typeof base[key] !== "object" || Array.isArray(base[key])) base[key] = {};
    });
    if (!Array.isArray(base.examHistory)) base.examHistory = [];
    progress = base;
    saveProgress();
    if (Array.isArray(payload.custom_lessons)) {
      var engList = [];
      payload.custom_lessons.forEach(function (item) {
        if (!item) return;
        if (item.subject === "science" || item.subject === "math") {
          saveIdbLesson(item).catch(function () {});
        } else {
          engList.push(item);
        }
      });
      writeCustomLessons(engList);
    }
  }

  function resetLearningKeepRewards() {
    var fresh = defaultProgress();
    fresh.xp = Number(progress.xp) || 0;
    fresh.stars = Number(progress.stars) || 0;
    fresh.streak = Number(progress.streak) || 0;
    fresh.lastActiveDay = progress.lastActiveDay || null;
    fresh.stickers = progress.stickers && typeof progress.stickers === "object" ? progress.stickers : {};
    fresh.pet = progress.pet && typeof progress.pet === "object" ? progress.pet : { fed: 0, level: 1 };
    fresh.shields = Number(progress.shields) || 0;
    fresh.shieldGrantedFor = Number(progress.shieldGrantedFor) || 0;
    fresh.activeSubject = progress.activeSubject || "english";
    fresh.bilingual = Boolean(progress.bilingual);
    fresh._resetAt = Date.now();
    progress = fresh;
    saveProgress();
    return progress;
  }

  function makeParentApi() {
    var parentApi = {
      esc: esc,
      icon: icon,
      toast: toast,
      confetti: burstConfetti,
      addLesson: addLessonFromParent,
      exportBackup: exportBackup,
      restoreBackup: restoreBackup,
      resetLearningKeepRewards: resetLearningKeepRewards,
      saveProgress: saveProgress,
      syncNow: runCloudSync,
      readCustomLessons: function () { return readCustomLessons().concat(MODEL.idbLessons || []); }
    };
    Object.defineProperty(parentApi, "lessons", { get: function () { return MODEL.lessons; } });
    Object.defineProperty(parentApi, "progress", { get: function () { return progress; } });
    return parentApi;
  }

  /* ---------------- shared lesson import ---------------- */

  function handleSharedImport() {
    var raw = window.location.hash || "";
    var query = raw.indexOf("?") !== -1 ? raw.slice(raw.indexOf("?") + 1) : "";
    var encoded = "";
    try {
      encoded = new URLSearchParams(query).get("data") || "";
    } catch (err) {
      encoded = "";
    }
    if (!encoded || !window.LZString) {
      setView('<div class="card empty-state">' + icon("globe", "icon--lg") + '<h2 class="empty-state__title">Link chia sẻ không hợp lệ</h2><p>Link thiếu dữ liệu bài học hoặc trình duyệt chưa tải thư viện giải nén.</p><a class="btn btn--primary" href="#/home">Về trang chủ</a></div>');
      return;
    }
    try {
      var json = window.LZString.decompressFromEncodedURIComponent(encoded);
      var lesson = addLessonFromParent(JSON.parse(json));
      toast("Đã thêm bài “" + lesson.title + "” từ link chia sẻ.");
      window.location.replace("#/lesson/" + encodeURIComponent(lesson.id));
    } catch (err) {
      setView('<div class="card empty-state">' + icon("globe", "icon--lg") + '<h2 class="empty-state__title">Không nhập được bài chia sẻ</h2><p>' + esc(err.message || "Dữ liệu bài học bị lỗi.") + '</p><a class="btn btn--primary" href="#/home">Về trang chủ</a></div>');
    }
  }

  function handleDevicePair() {
    var raw = window.location.hash || "";
    var query = raw.indexOf("?") !== -1 ? raw.slice(raw.indexOf("?") + 1) : "";
    var encoded = "";
    try {
      encoded = new URLSearchParams(query).get("data") || "";
    } catch (err) {
      encoded = "";
    }
    var pair = (window.SET_SYNC && encoded) ? window.SET_SYNC.parsePairingData(encoded) : null;
    if (!pair) {
      setView('<div class="card empty-state">' + icon("lock", "icon--lg") + '<h2 class="empty-state__title">Mã ghép đôi không hợp lệ</h2><p>Link ghép đôi bị thiếu hoặc hỏng dữ liệu. Hãy tạo lại QR từ mục Phụ huynh trên máy đã cài.</p><a class="btn btn--primary" href="#/home">Về trang chủ</a></div>');
      return;
    }
    var host = pair.endpointUrl.replace(/^https:\/\//, "").split("/")[0];
    var tailTok = pair.familyToken.length > 4 ? "•••" + pair.familyToken.slice(-4) : "••••";
    setView(
      '<div class="card" style="max-width:600px;margin:28px auto;padding:28px">' +
      '<div class="eyebrow">Ghép đôi thiết bị</div>' +
      '<h1 style="margin:8px 0 10px">Kích hoạt Đồng bộ Google Drive?</h1>' +
      '<p>Thiết bị này sẽ tự động đồng bộ tiến độ học (XP, bài học, Kho báu SRS, Điểm kiểm tra) qua Web App tại <code>' + esc(host) + '</code> (mã <code>' + esc(tailTok) + "</code>).</p>" +
      '<div class="cta-row" style="margin-top:20px">' +
      '<button class="btn btn--primary" type="button" id="confirm-pair-btn">' + icon("check") + "Xác nhận ghép đôi & Đồng bộ ngay</button>" +
      '<a class="btn btn--outline" href="#/home">Hủy</a>' +
      "</div>" +
      '<p class="dev-note" id="pair-status" role="status" aria-live="polite" style="margin-top:10px"></p>' +
      "</div>"
    );
    var confirmBtn = document.getElementById("confirm-pair-btn");
    var pairStatus = document.getElementById("pair-status");
    if (confirmBtn) {
      confirmBtn.addEventListener("click", function () {
        confirmBtn.disabled = true;
        if (pairStatus) pairStatus.textContent = "Đang kiểm tra kết nối và gộp tiến độ…";
        window.SET_SYNC.saveConfig({ endpointUrl: pair.endpointUrl, familyToken: pair.familyToken, lastStatus: "ok", lastError: "" });
        runCloudSync(true).then(function (res) {
          if (res && res.ok) {
            toast("Ghép đôi & đồng bộ Google Drive thành công!");
            window.location.replace("#/home");
          } else {
            confirmBtn.disabled = false;
            if (pairStatus) pairStatus.textContent = (res && res.error) || "Không kết nối được với máy chủ đồng bộ.";
          }
        });
      });
    }
  }

  /* ---------------- view lifecycle ---------------- */

  var cleanupTasks = [];
  var currentRoute = null;
  var ui = { vocabIndex: 0, readIndex: 0, quizIndex: 0, quizCorrect: 0, quizXp: 0, quizAnswered: false, readToken: 0 };

  function onCleanup(fn) {
    cleanupTasks.push(fn);
  }

  function cleanup() {
    TTS.stop();
    hideWordTip();
    cleanupTasks.forEach(function (fn) {
      try {
        fn();
      } catch (err) {
        /* noop */
      }
    });
    cleanupTasks = [];
  }

  function setView(html) {
    view.innerHTML = html;
  }

  function setTitle(title) {
    document.title = title ? title + " · Vũ trụ Khám phá" : "Vũ trụ Khám phá · Space Explorer";
  }

  function announce(text) {
    if (routeStatus) routeStatus.textContent = text;
  }

  /* ---------------- word tooltip ---------------- */

  function showWordTip(target, payload) {
    if (!wordTip) return;
    $(".word-tip__word", wordTip).textContent = payload.word;
    $(".word-tip__meaning", wordTip).textContent = payload.meaning;
    $(".word-tip__sub", wordTip).textContent = payload.sub || "";
    var rect = target.getBoundingClientRect();
    var below = rect.top < 110;
    wordTip.classList.toggle("word-tip--below", below);
    wordTip.style.left = clamp(rect.left + rect.width / 2, 150, window.innerWidth - 150) + "px";
    wordTip.style.top = (below ? rect.bottom + 12 : rect.top - 12) + "px";
    wordTip.hidden = false;
  }

  function hideWordTip() {
    if (wordTip) wordTip.hidden = true;
  }

  /* ---------------- starfield ---------------- */

  (function starfield() {
    var canvas = document.getElementById("starfield");
    if (!canvas) return;
    var ctx = canvas.getContext("2d");
    if (!ctx) return;
    var stars = [];
    var raf = null;

    function resize() {
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(window.innerWidth * dpr);
      canvas.height = Math.floor(window.innerHeight * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      var count = window.innerWidth < 700 ? 44 : 68;
      stars = [];
      for (var i = 0; i < count; i += 1) {
        stars.push({
          x: Math.random() * window.innerWidth,
          y: Math.random() * window.innerHeight,
          r: Math.random() * 1.6 + 0.4,
          a: Math.random() * 0.6 + 0.2,
          speed: Math.random() * 0.006 + 0.002,
          phase: Math.random() * Math.PI * 2
        });
      }
    }

    function draw(t) {
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      for (var i = 0; i < stars.length; i += 1) {
        var s = stars[i];
        var alpha = reduceMotion ? s.a : s.a + Math.sin(t * s.speed + s.phase) * 0.18;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(226, 232, 240, " + clamp(alpha, 0.08, 0.9).toFixed(3) + ")";
        ctx.fill();
      }
      if (!reduceMotion) raf = window.requestAnimationFrame(draw);
    }

    resize();
    draw(0);
    window.addEventListener("resize", function () {
      resize();
      draw(0);
    });
  })();

  /* ---------------- home ---------------- */

  var SUBJECT_META = {
    english: { key: "english", kind: "english", kicker: "Hành tinh Ngôn ngữ", title: "Tiếng Anh", icon: "globe", cls: "planet-card--english" },
    science: { key: "science", kind: "science", kicker: "Hành tinh Khám phá", title: "Khoa học", icon: "flask", cls: "planet-card--science" },
    math: { key: "math", kind: "math", kicker: "Hành tinh Số học", title: "Toán học", icon: "calc", cls: "planet-card--math" },
    ta_bgd: { key: "ta_bgd", kind: "english", kicker: "Global Success 3", title: "TA_BGD", icon: "globe", cls: "planet-card--ta_bgd" },
    toan_bgd: { key: "toan_bgd", kind: "math", kicker: "Toán 3 · KNTT", title: "Toan_BGD", icon: "calc", cls: "planet-card--toan_bgd" },
    tn_cn_bgd: { key: "tn_cn_bgd", kind: "science", kicker: "TNXH 3 & Công nghệ", title: "TN_CN_BGD", icon: "flask", cls: "planet-card--tn_cn_bgd" }
  };

  function subjectLessons(subject) {
    return MODEL.lessons.filter(function (lesson) {
      return (lesson.subject || "english") === subject;
    });
  }

  function renderHome() {
    setTitle("Bài học");
    var activeSubject = SUBJECT_META[progress.activeSubject] ? progress.activeSubject : "english";
    var list = subjectLessons(activeSubject);
    var bilingual = Boolean(progress.bilingual);

    var planetBar = '<div class="planet-bar" role="tablist" aria-label="Chọn môn học">' +
      SUBJECT_ORDER.map(function (key) {
        var m = SUBJECT_META[key];
        var active = key === activeSubject;
        var cnt = subjectLessons(key).length;
        var countLabel = MODEL.loaded[key] || cnt ? cnt + " bài học" : "Chạm để mở";
        return '<button class="planet-card ' + m.cls + (active ? " is-active" : "") + '" type="button" role="tab" aria-selected="' + active + '" data-subject-tab="' + key + '">' +
          '<span class="planet-card__orb">' + icon(m.icon, "icon--md") + "</span>" +
          '<span class="planet-card__meta">' +
          '<span class="planet-card__kicker">' + esc(m.kicker) + "</span>" +
          '<span class="planet-card__title">' + esc(m.title) + "</span>" +
          '<span class="planet-card__count">' + esc(countLabel) + "</span></span></button>";
      }).join("") + "</div>";

    var totalVocab = list.reduce(function (sum, lesson) {
      return sum + lesson.vocabulary.length;
    }, 0);
    var learned = list.reduce(function (sum, lesson) {
      return sum + countRemembered(lesson);
    }, 0);

    var cards = list.map(function (lesson) {
      var kind = subjectKind(lesson.subject);
      var isEng = kind === "english";
      var remembered = countRemembered(lesson);
      var lStatus = getLessonStatus(lesson);
      var totalItems = isEng
        ? lesson.vocabulary.length
        : kind === "science"
          ? ((lesson.scienceBlocks && lesson.scienceBlocks.concept_cards ? lesson.scienceBlocks.concept_cards.length : 0) || lesson.quiz.length)
          : ((lesson.mathBlocks && lesson.mathBlocks.math_problems ? lesson.mathBlocks.math_problems.length : 0) || lesson.quiz.length);
      var percent = isEng ? pct(remembered, Math.max(1, totalItems)) : pct(lStatus.done, Math.max(1, lStatus.total));
      var itemLabel = isEng ? lesson.vocabulary.length + " từ" : kind === "science" ? totalItems + " khái niệm" : totalItems + " bài tập";
      var emblem = kind === "science" ? "flask" : kind === "math" ? "calc" : "book";
      return (
        '<a class="card lesson-card" href="#/lesson/' + encodeURIComponent(lesson.id) + '">' +
        '<div class="lesson-card__topmeta">' + statusPillHtml(lStatus) +
        '<span class="chip">' + icon("bolt") + esc(lesson.minutes) + " phút</span></div>" +
        '<div class="lesson-card__head">' +
        '<span class="lesson-emblem">' + icon(emblem) + "</span>" +
        "<div>" +
        '<div class="lesson-card__unit">' + esc(lesson.unit || SUBJECT_META[lesson.subject].title) + "</div>" +
        '<h3 class="lesson-card__title">' + esc(lesson.title) + "</h3>" +
        '<p class="lesson-card__sub">' + esc(lesson.subtitleVi || "Cùng phi hành gia nhí khám phá kiến thức.") + "</p>" +
        "</div>" +
        "</div>" +
        '<div class="meta-row">' +
        '<span class="chip chip--cyan">' + icon("target") + "Lớp " + esc(lesson.grade) + "</span>" +
        (isEng ? '<span class="chip">' + esc(lesson.cefr) + "</span>" : '<span class="chip">' + (lesson.contentLang === "bilingual" ? "Song ngữ" : "Tiếng Việt") + "</span>") +
        '<span class="chip chip--star">' + icon("star") + esc(itemLabel) + "</span>" +
        "</div>" +
        (isEng
          ? '<div class="progress-line"><div class="progress-line__top"><span>Đã nhớ</span><strong>' + remembered + "/" + lesson.vocabulary.length + '</strong></div><div class="progress-track"><span class="progress-track__fill" style="width:' + percent + '%"></span></div></div>'
          : '<div class="progress-line"><div class="progress-line__top"><span>Tiến độ hoàn thành</span><strong>' + lStatus.done + "/" + lStatus.total + ' phần</strong></div><div class="progress-track"><span class="progress-track__fill" style="width:' + percent + '%"></span></div></div>') +
        '<div class="cta-row"><span class="btn btn--primary btn--wide">' + (lStatus.status === "done" ? "Ôn lại bài " : lStatus.status === "in_progress" ? "Học tiếp " : "Vào học ") + icon("arrow-right") + "</span></div>" +
        "</a>"
      );
    }).join("");

    if (!cards) {
      cards =
        '<div class="card empty-state">' + icon("compass", "icon--lg") +
        '<h2 class="empty-state__title">Đang chuẩn bị bài học</h2>' +
        "<p>Chưa có bài học nào trong hành tinh này. Bố mẹ có thể nạp PDF mới trong Góc Phụ Huynh.</p>" +
        '<a class="btn btn--primary" href="#/parent">Mở Góc Phụ huynh</a></div>';
    }

    var activeKind = subjectKind(activeSubject);
    var heroCopy = activeKind === "science"
      ? { title: "Khám phá Tri thức cùng Vũ trụ", sub: SUBJECT_META[activeSubject].title + " · Thẻ khái niệm, đọc hiểu hiện tượng, phân loại và xếp chu trình." }
      : activeKind === "math"
        ? { title: "Khám phá Tri thức cùng Vũ trụ", sub: SUBJECT_META[activeSubject].title + " · Giải đố lý thuyết, ví dụ từng bước, bảng nháp cảm ứng & toán có lời văn." }
        : { title: "Khám phá Tri thức cùng Vũ trụ", sub: SUBJECT_META[activeSubject].title + " · Chạm để lật thẻ, nghe phát âm, đọc hiểu và chơi mini-game." };

    setView(
      '<section class="hero">' +
      '<div class="hero__copy">' +
      '<div class="hero__badges"><span class="proto-badge">' + icon("rocket") + "SPACE ACADEMY · PRJ-09</span>" +
      '<span class="chip chip--cyan">6 Môn học</span><span class="chip chip--star">Touch-first</span>' +
      (activeKind !== "english" ? '<button class="bilingual-toggle" type="button" id="toggle-bilingual" aria-pressed="' + bilingual + '">' + icon("globe") + (bilingual ? "Song ngữ: BẬT (VI + EN)" : "Song ngữ: TẮT (Tiếng Việt)") + "</button>" : "") +
      "</div>" +
      '<h1 class="hero__title">' + esc(heroCopy.title) + "</h1>" +
      '<p class="hero__sub">' + esc(heroCopy.sub) + "</p>" +
      '<div class="btn-row"><a class="btn btn--primary" href="#/design">Xem Design System ' + icon("palette") + "</a>" +
      '<a class="btn btn--outline" href="#/rewards">Kho báu & Thú cưng ' + icon("star") + "</a></div>" +
      "</div>" +
      '<div class="hero__art" aria-hidden="true"><div class="planet"><span class="planet__icon">' + icon(SUBJECT_META[activeSubject].icon, "icon--lg") + "</span></div></div>" +
      "</section>" +
      planetBar +
      '<div class="stats">' +
      '<div class="stat"><span class="stat__icon stat__icon--star">' + icon("star") + '</span><span><span class="stat__value">' + progress.stars + '</span><span class="stat__label">Sao đã kiếm</span></span></div>' +
      '<div class="stat"><span class="stat__icon stat__icon--flame">' + icon("flame") + '</span><span><span class="stat__value">' + progress.streak + ' ngày</span><span class="stat__label">Chuỗi học tập</span></span></div>' +
      '<div class="stat"><span class="stat__icon">' + icon("bolt") + '</span><span><span class="stat__value">' + progress.xp + '</span><span class="stat__label">XP tích lũy</span></span></div>' +
      "</div>" +
      (function () {
        var due = dueMistakes(null).length;
        return '<a class="hint-card" href="#/rewards" style="text-decoration:none">' + icon("star") +
          "<div><strong>Kho báu cần chinh phục:</strong> " + (due ? due + " mục đang chờ con ôn lại. " : "hôm nay chưa có mục nào đến hạn. ") +
          "Mở Kho báu để xem Sao, Sticker và thú cưng.</div></a>";
      })() +
      '<section class="section"><div class="section__head"><div><div class="eyebrow">' + esc(SUBJECT_META[activeSubject].kicker) + '</div><h2 class="section__title">Bài học ' + esc(SUBJECT_META[activeSubject].title) + "</h2></div>" +
      '<span class="section__hint">' + (activeKind === "english" ? learned + "/" + totalVocab + " từ đã nhớ" : list.length + " bài học sẵn sàng") + "</span></div>" +
      '<div class="lesson-grid">' + cards + "</div></section>"
    );

    $$("[data-subject-tab]", view).forEach(function (btn) {
      btn.addEventListener("click", function () {
        var nextSubj = btn.getAttribute("data-subject-tab");
        if (!SUBJECT_META[nextSubj] || nextSubj === progress.activeSubject) return;
        progress.activeSubject = nextSubj;
        saveProgress();
        if (!MODEL.loaded[nextSubj]) {
          setView('<div class="loading"><span class="loading__dot"></span>Đang tải học liệu ' + esc(SUBJECT_META[nextSubj].title) + "…</div>");
          loadSubjectData(nextSubj).then(function () {
            renderHome();
          });
        } else {
          renderHome();
        }
      });
    });

    var biBtn = $("#toggle-bilingual", view);
    if (biBtn) {
      biBtn.addEventListener("click", function () {
        progress.bilingual = !progress.bilingual;
        saveProgress();
        toast(progress.bilingual ? "Đã bật chế độ Song ngữ (Việt + Anh)." : "Đã chuyển về chế độ Tiếng Việt.");
        renderHome();
      });
    }

    announce("Trang bài học " + SUBJECT_META[activeSubject].title + ", " + list.length + " bài có sẵn.");
  }

  /* ---------------- lesson hub ---------------- */

  function lessonTabs(lesson, active) {
    var base = "#/lesson/" + encodeURIComponent(lesson.id);
    var sections = getLessonSections(lesson);
    var tabs = [{ key: "hub", label: "Tổng quan", icon: "compass", href: base, status: null }]
      .concat(sections.filter(function (s) { return s.key !== "quiz"; }).map(function (s) {
        return {
          key: s.key,
          label: s.shortLabel,
          icon: s.icon,
          href: base + "/" + s.key,
          status: getSectionStatus(lesson, s.key, s.total)
        };
      }));
    return (
      '<div class="lesson-bar"><a class="backlink" href="#/home">' + icon("arrow-left") + "Bài học</a>" +
      '<nav class="lesson-tabs" aria-label="Các phần của bài học">' +
      tabs.map(function (tab) {
        return '<a class="tab-link" href="' + tab.href + '"' + (tab.key === active ? ' aria-current="page"' : "") + ">" + icon(tab.icon) + tab.label + tabDotHtml(tab.status) + "</a>";
      }).join("") +
      "</nav></div>"
    );
  }

  function moduleHeader(kicker, title, sub) {
    return '<header class="module-header"><div class="module-kicker">' + esc(kicker) + "</div>" +
      '<h1 class="module-title">' + esc(title) + "</h1>" +
      '<p class="module-sub">' + esc(sub) + "</p></header>";
  }

  function renderLessonHub(lesson) {
    setTitle(lesson.title);
    var remembered = countRemembered(lesson);
    var lStatus = getLessonStatus(lesson);
    var kind = subjectKind(lesson.subject);
    var isEng = kind === "english";
    var percent = isEng ? pct(remembered, Math.max(1, lesson.vocabulary.length)) : pct(lStatus.done, Math.max(1, lStatus.total));
    var modules = getLessonSections(lesson);
    var startHref = "#/lesson/" + encodeURIComponent(lesson.id) + "/" + (kind === "science" ? "science-concepts" : kind === "math" ? "math-theory" : "vocab");
    var objectiveHtml = lesson.objectives.map(function (text) {
      return '<li class="objective">' + icon("check") + "<span>" + esc(text) + "</span></li>";
    }).join("");

    setView(
      lessonTabs(lesson, "hub") +
      '<section class="surface lesson-head">' +
      '<div class="lesson-card__topmeta"><a class="backlink" href="#/home">' + icon("arrow-left") + "Về kho bài học</a>" + statusPillHtml(lStatus) + "</div>" +
      '<div><div class="eyebrow">' + esc(lesson.unit || "Bài học") + "</div>" +
      '<h1 class="lesson-head__title">' + esc(lesson.title) + "</h1>" +
      '<p class="lesson-head__vi">' + esc(lesson.subtitleVi || "") + "</p>" +
      '<p class="lesson-head__sub">Lớp ' + esc(lesson.grade) + (isEng ? " · " + esc(lesson.cefr) : "") + " · " + esc(lesson.minutes) + " phút" +
      (lesson.sourcePdf ? " · Nguồn: " + esc(lesson.sourcePdf) : "") + "</p></div>" +
      '<div class="progress-line"><div class="progress-line__top"><span>' + (isEng ? "Tiến độ từ vựng" : "Tiến độ chương") + '</span><strong>' + (isEng ? remembered + "/" + lesson.vocabulary.length : lStatus.done + "/" + lStatus.total + " phần") + "</strong></div>" +
      '<div class="progress-track"><span class="progress-track__fill" style="width:' + percent + '%"></span></div></div>' +
      "</section>" +
      '<section class="section"><div class="section__head"><div><div class="eyebrow">Mục tiêu</div><h2 class="section__title">Hôm nay con sẽ làm được gì?</h2></div></div>' +
      '<ul class="objectives">' + (objectiveHtml || '<li class="objective">Cùng học và chơi với bài học này nhé!</li>') + "</ul></section>" +
      '<section class="section"><div class="section__head"><div><div class="eyebrow">Hoạt động học</div><h2 class="section__title">Chọn hoạt động</h2></div>' +
      '<span class="section__hint">Tất cả đều thao tác bằng chạm</span></div><div class="module-grid">' +
      modules.map(function (mod) {
        var st = getSectionStatus(lesson, mod.key, mod.total);
        return '<a class="module-card" href="#/lesson/' + encodeURIComponent(lesson.id) + "/" + mod.key + '">' +
          '<div class="module-card__head-row"><span class="module-card__icon">' + icon(mod.icon, "icon--lg") + "</span>" + statusPillHtml(st) + "</div>" +
          '<span class="module-card__title">' + esc(mod.title) + "</span>" +
          '<span class="module-card__desc">' + esc(mod.desc) + "</span>" +
          '<span class="module-card__meta">' + esc(mod.meta) + "</span>" +
          "</a>";
      }).join("") + "</div></section>" +
      '<div class="cta-row" style="margin-top:24px"><a class="btn btn--primary" href="' + startHref + '">Bắt đầu học ' + icon("arrow-right") + "</a></div>"
    );
    announce("Tổng quan bài " + lesson.title + ".");
  }

  /* ---------------- vocabulary ---------------- */

  function renderVocab(lesson) {
    setTitle("Từ vựng · " + lesson.title);
    var items = lesson.vocabulary;
    if (!items.length) {
      setView(lessonTabs(lesson, "vocab") + '<div class="card empty-state">' + icon("book", "icon--lg") + '<h2 class="empty-state__title">Chưa có từ vựng</h2><p>Bài học này chưa có thẻ từ.</p></div>');
      return;
    }
    ui.vocabIndex = clamp(ui.vocabIndex, 0, items.length - 1);
    var item = items[ui.vocabIndex];
    var key = lesson.id + ":" + item.id;
    var remembered = !!progress.remembered[key];
    var needsReview = !!progress.review[key];
    var dots = items.map(function (entry, index) {
      var k = lesson.id + ":" + entry.id;
      var cls = index === ui.vocabIndex ? "dot is-active" : progress.remembered[k] ? "dot is-done" : "dot";
      return '<span class="' + cls + '"></span>';
    }).join("");

    setView(
      lessonTabs(lesson, "vocab") +
      moduleHeader("Phân hệ 1", "Flashcard 3D", "Chạm vào thẻ để lật mặt sau. Nghe phát âm rồi chọn Đã nhớ hoặc Cần ôn.") +
      '<div class="vocab-top"><div class="pager">' +
      '<button class="btn btn--ghost btn--sm" id="vocab-prev" type="button"' + (ui.vocabIndex === 0 ? " disabled" : "") + ">" + icon("arrow-left") + "Trước</button>" +
      '<span class="pager__label">' + (ui.vocabIndex + 1) + " / " + items.length + "</span>" +
      '<button class="btn btn--ghost btn--sm" id="vocab-next" type="button"' + (ui.vocabIndex === items.length - 1 ? " disabled" : "") + ">Sau " + icon("arrow-right") + "</button>" +
      '</div><button class="btn btn--outline btn--sm slow-toggle" id="slow-toggle" type="button" aria-pressed="false">' + icon("gauge") + "Đọc chậm</button></div>" +
      '<div class="vocab-progress"><div class="progress-dots" aria-hidden="true">' + dots + "</div></div>" +
      '<div class="flashcard-scene"><div class="flashcard" id="flashcard" data-flipped="false">' +
      '<div class="flashcard__face flashcard__front">' +
      '<span class="flashcard__tag">' + esc(POS_LABEL[item.pos] || item.pos || "từ mới") + "</span>" +
      (item.icon ? '<div style="font-size:56px;line-height:1" aria-hidden="true">' + esc(item.icon) + "</div>" : "") +
      '<div class="flashcard__word">' + esc(item.word) + "</div>" +
      (item.ipa ? '<div class="flashcard__ipa">' + esc(item.ipa) + "</div>" : "") +
      '<button class="btn btn--primary btn--icon flashcard__speaker" id="say-word" type="button" aria-label="Nghe phát âm ' + esc(item.word) + '">' + icon("speaker") + "</button>" +
      '<button class="flashcard__hint" id="flip-card" type="button">' + icon("refresh") + "Chạm thẻ hoặc bấm để xem nghĩa</button>" +
      "</div>" +
      '<div class="flashcard__face flashcard__back">' +
      '<span class="flashcard__tag">' + icon("check") + "Nghĩa tiếng Việt" + "</span>" +
      '<div class="flashcard__meaning">' + esc(item.meaning_vi) + "</div>" +
      '<p class="flashcard__example">' + esc(item.example_en) + (item.example_vi ? "<span>" + esc(item.example_vi) + "</span>" : "") + "</p>" +
      (item.mnemonic_vi ? '<div class="flashcard__mnemonic">' + icon("spark") + "<span>" + esc(item.mnemonic_vi) + "</span></div>" : "") +
      '<div class="meta-row" style="margin-top:10px"><span class="chip">Trang ' + esc(item.source_page || "?") + "</span>" +
      '<span class="chip">' + (item.source_type === "generated" ? "Bổ sung" : "Từ PDF") + "</span></div>" +
      "</div></div></div>" +
      '<div class="flash-actions">' +
      '<button class="btn btn--outline" id="mark-review" type="button" aria-pressed="' + needsReview + '">' + icon("refresh") + (needsReview ? "Đang cần ôn" : "Cần ôn thêm") + "</button>" +
      '<button class="btn btn--success" id="mark-known" type="button" aria-pressed="' + remembered + '">' + icon("check") + (remembered ? "Đã nhớ" : "Đã nhớ rồi") + "</button>" +
      "</div>" +
      '<div class="cta-row" style="margin-top:12px;justify-content:center">' +
      '<button class="btn btn--primary" id="open-word-builder" type="button">' + icon("target") + "Ghép chữ</button>" +
      '<button class="btn btn--outline mic-btn" id="mic-word" type="button">' + icon("mic") + "Đọc to</button>" +
      "</div>" +
      '<p class="vocab-note">Tiến độ được lưu trên thiết bị này. Chạm loa để nghe lại bất cứ lúc nào.</p>' +
      '<div class="cta-row" style="margin-top:18px"><a class="btn btn--outline" href="#/lesson/' + encodeURIComponent(lesson.id) + '/grammar">Học ngữ pháp ' + icon("arrow-right") + "</a></div>"
    );

    var card = $("#flashcard");
    var flipButton = $("#flip-card");
    function flip() {
      var flipped = card.classList.toggle("is-flipped");
      card.setAttribute("data-flipped", String(flipped));
      if (flipButton) {
        flipButton.innerHTML = icon("refresh") + (flipped ? "Bấm để lật lại mặt trước" : "Chạm thẻ hoặc bấm để xem nghĩa");
      }
    }
    card.addEventListener("click", flip);
    flipButton.addEventListener("click", function (event) {
      event.stopPropagation();
      flip();
    });
    $("#say-word").addEventListener("click", function (event) {
      event.stopPropagation();
      TTS.speak(item.word + ". " + (item.example_en || ""), {});
    });
    $("#vocab-prev").addEventListener("click", function () {
      if (ui.vocabIndex > 0) {
        ui.vocabIndex -= 1;
        renderVocab(lesson);
      }
    });
    $("#vocab-next").addEventListener("click", function () {
      if (ui.vocabIndex < items.length - 1) {
        ui.vocabIndex += 1;
        renderVocab(lesson);
      }
    });
    $("#slow-toggle").addEventListener("click", function (event) {
      var button = event.currentTarget;
      var slow = TTS.getRate() !== 0.75;
      TTS.setRate(slow ? 0.75 : 1);
      button.setAttribute("aria-pressed", String(slow));
      button.innerHTML = icon("gauge") + (slow ? "Đọc chậm" : "Đọc thường");
      TTS.speak(item.word, {});
    });
    $("#open-word-builder").addEventListener("click", function () {
      if (window.SET_M2) {
        window.SET_M2.openWordBuilder({ lesson: lesson, item: item });
      }
    });
    if (window.SET_M2) {
      window.SET_M2.attachMic($("#mic-word"), {
        target: item.word,
        key: lesson.id + ":" + item.id + ":vocab"
      });
    }
    $("#mark-known").addEventListener("click", function (event) {
      var was = !!progress.remembered[key];
      progress.remembered[key] = true;
      delete progress.review[key];
      if (!was) award(5, 1);
      maybeAwardLessonSticker(lesson);
      markSectionProgress(lesson.id, "vocab", item.id, lesson.vocabulary.length);
      saveProgress();
      event.currentTarget.setAttribute("aria-pressed", "true");
      event.currentTarget.innerHTML = icon("check") + "Đã nhớ";
      $("#mark-review").setAttribute("aria-pressed", "false");
      $("#mark-review").innerHTML = icon("refresh") + "Cần ôn thêm";
      toast(was ? "Từ này đã nằm trong bộ nhớ của con." : "Tuyệt vời! +5 XP và +1 Sao.");
      if (ui.vocabIndex < items.length - 1) {
        window.setTimeout(function () {
          ui.vocabIndex += 1;
          renderVocab(lesson);
        }, 520);
      }
    });
    $("#mark-review").addEventListener("click", function (event) {
      progress.review[key] = true;
      delete progress.remembered[key];
      saveProgress();
      event.currentTarget.setAttribute("aria-pressed", "true");
      event.currentTarget.innerHTML = icon("refresh") + "Đang cần ôn";
      $("#mark-known").setAttribute("aria-pressed", "false");
      $("#mark-known").innerHTML = icon("check") + "Đã nhớ rồi";
      toast("Đã thêm vào danh sách cần ôn. Mình sẽ gặp lại từ này nhé!");
    });
    announce("Thẻ từ " + (ui.vocabIndex + 1) + " trên " + items.length + ": " + item.word);
  }

  /* ---------------- grammar ---------------- */

  function textColorFor(hex) {
    var onWhite = contrastRatio("#ffffff", hex);
    var onInk = contrastRatio("#0f172a", hex);
    if (!isFinite(onWhite) || !isFinite(onInk)) return "#0f172a";
    return onWhite >= onInk ? "#ffffff" : "#0f172a";
  }

  function renderGrammar(lesson) {
    setTitle("Ngữ pháp · " + lesson.title);
    var patterns = lesson.grammar;
    if (!patterns.length) {
      setView(lessonTabs(lesson, "grammar") + '<div class="card empty-state">' + icon("target", "icon--lg") + '<h2 class="empty-state__title">Chưa có mẫu câu</h2><p>Bài học này chưa có mẫu ngữ pháp.</p></div>');
      return;
    }
    var cards = patterns.map(function (pattern, index) {
      var palette = ["#FFD700", "#ADFF2F", "#87CEEB", "#FFA07A", "#DDA0DD"];
      var normBlocks = (pattern.lego_blocks || []).map(function (block, bIdx) {
        if (typeof block === "string") return { text: block, role: "other", color: palette[bIdx % palette.length] };
        return block && block.text ? block : { text: String(block || ""), role: "other", color: palette[bIdx % palette.length] };
      });
      var sentence = normBlocks.map(function (block) {
        return block.text;
      }).join(" ");
      var blocks = normBlocks.map(function (block) {
        return '<button class="lego-block" type="button" data-speak="' + esc(block.text) + '" style="background:' + esc(block.color) + ";color:" + textColorFor(block.color) + '" aria-label="Nghe từ ' + esc(block.text) + '">' + esc(block.text) + "</button>";
      }).join("");
      return (
        '<article class="card pattern-card">' +
        '<div class="pattern-card__head"><span class="pattern-card__num">' + (index + 1) + "</span>" +
        '<div><h2 class="pattern-title pattern-en">' + esc(pattern.pattern) + "</h2>" +
        '<p class="pattern-trans">' + esc(pattern.explanation_vi) + "</p></div></div>" +
        '<div class="lego-zone"><div class="lego-label">Chạm từng khối để nghe, hoặc nghe cả câu:</div>' +
        '<div class="lego-row">' + blocks + "</div>" +
        '<div class="lego-sentence">' + esc(sentence) + "</div></div>" +
        '<div class="cta-row"><button class="btn btn--primary btn--sm" type="button" data-speak="' + esc(sentence) + '">' + icon("speaker") + "Nghe cả câu</button>" +
        '<button class="btn btn--outline btn--sm" type="button" data-build-pattern="' + esc(pattern.id) + '">' + icon("target") + "Lắp câu</button>" +
        '<span class="chip">Trang ' + esc(pattern.source_page || "?") + "</span>" +
        '<span class="chip">' + (pattern.source_type === "generated" ? "Bổ sung" : "Từ PDF") + "</span></div>" +
        "</article>"
      );
    }).join("");

    setView(
      lessonTabs(lesson, "grammar") +
      moduleHeader("Phân hệ 2", "Sentence Lego", "Mỗi khối màu là một phần của câu. Chạm để nghe, rồi đọc theo cả câu.") +
      '<div class="pattern-list">' + cards + "</div>" +
      '<div class="cta-row" style="margin-top:22px"><a class="btn btn--outline" href="#/lesson/' + encodeURIComponent(lesson.id) + '/read">Luyện đọc ' + icon("arrow-right") + "</a></div>"
    );

    $$("[data-speak]", view).forEach(function (button) {
      button.addEventListener("click", function () {
        TTS.speak(button.getAttribute("data-speak") || "", {});
      });
    });
    $$("[data-build-pattern]", view).forEach(function (button) {
      button.addEventListener("click", function () {
        var patternId = button.getAttribute("data-build-pattern");
        var pattern = patterns.filter(function (entry) { return entry.id === patternId; })[0];
        if (pattern && window.SET_M2) {
          window.SET_M2.openLego({ lesson: lesson, pattern: pattern });
        }
      });
    });
    announce(patterns.length + " mẫu ngữ pháp.");
  }

  /* ---------------- games hub ---------------- */

  function renderGamesHub(lesson) {
    setTitle("Mini-games · " + lesson.title);
    var meta = window.SET_GAMES ? window.SET_GAMES.meta : null;
    if (!meta) {
      setView(lessonTabs(lesson, "games") + '<div class="card empty-state">' + icon("spark", "icon--lg") + '<h2 class="empty-state__title">Mini-games chưa tải</h2><p>Hãy kiểm tra kết nối hoặc tải lại trang.</p></div>');
      return;
    }
    var order = subjectGamesOrder(lesson.subject);
    var cards = order.map(function (key) {
      var info = meta[key];
      if (!info) return "";
      var plays = progress.games["game:" + lesson.id + ":" + key];
      var cnt = window.SET_GAMES.getRoundCount
        ? window.SET_GAMES.getRoundCount(key, lesson, lesson.quiz)
        : Math.min(10, (lesson.quiz || []).length);
      var countText = key === "memory"
        ? cnt + " cặp thẻ"
        : key === "listen"
          ? cnt + " câu nghe"
          : key === "typing"
            ? cnt + " từ"
            : key === "speak"
              ? cnt + " câu đọc"
              : cnt + " câu";
      return '<button class="module-card" type="button" data-game="' + key + '">' +
        '<div class="module-card__head-row"><span class="module-card__icon">' + icon(info.icon, "icon--lg") + "</span>" +
        (plays ? '<span class="status-pill status-pill--done">Đã chơi ' + plays.plays + " lần ✓</span>" : '<span class="status-pill status-pill--todo">Chưa chơi</span>') + "</div>" +
        '<span class="module-card__title">' + esc(info.title) + "</span>" +
        '<span class="module-card__desc">' + esc(info.subtitle) + "</span>" +
        '<span class="module-card__meta">' + esc(countText) + (plays && plays.bestStars ? " · cao nhất " + plays.bestStars + "★" : "") + "</span>" +
        "</button>";
    }).join("");

    var kind = subjectKind(lesson.subject);
    var hubDesc = kind === "science"
      ? "Bốn trò chơi ôn tập khái niệm, ghép thẻ và kiến thức Khoa học."
      : kind === "math"
        ? "Ba trò chơi phản xạ, chiến đấu Boss và giải nhanh Toán học."
        : "Bảy trò chơi kiểm tra từ vựng, ngữ pháp, tự nhập từ, đọc to, đọc hiểu và nghe.";
    setView(
      lessonTabs(lesson, "games") +
      moduleHeader("Phân hệ 5", "Mini-games", hubDesc) +
      '<div class="module-grid">' + cards + "</div>" +
      '<div class="hint-card">' + icon("info") + "<div><strong>Mẹo nhỏ:</strong> mỗi mini-game thắng lần đầu sẽ mở một Sticker mới trong Kho báu. Trả lời sai sẽ được đưa vào Kho báu cần chinh phục để ôn lại đúng lúc.</div></div>" +
      '<div class="cta-row" style="margin-top:18px"><a class="btn btn--outline" href="#/lesson/' + encodeURIComponent(lesson.id) + '/review">' + icon("refresh") + "Ôn tập kho báu</a></div>"
    );

    $$("[data-game]", view).forEach(function (button) {
      button.addEventListener("click", function () {
        var key = button.getAttribute("data-game");
        window.SET_GAMES.open(key, {
          lesson: lesson,
          items: lesson.quiz,
          api: makeGamesApi(lesson)
        });
      });
    });
    announce("Bảy mini-game của bài " + lesson.title + ".");
  }

  /* ---------------- spaced repetition review ---------------- */

  function renderReview(lesson) {
    setTitle("Ôn tập · " + lesson.title);
    var records = dueMistakes(lesson.id);
    var items = records.map(function (record) {
      return resolveReviewItem(lesson, record);
    }).filter(Boolean);
    var bankSize = Object.keys(progress.mistakes).filter(function (key) {
      var record = progress.mistakes[key];
      return record && record.lessonId === lesson.id && !!resolveReviewItem(lesson, record);
    }).length;

    if (!items.length) {
      setView(
        lessonTabs(lesson, "review") +
        moduleHeader("Spaced Repetition", "Kho báu cần chinh phục", "Khi con trả lời sai, từ hoặc câu đó được cất vào kho báu và nhắc ôn lại đúng lúc con sắp quên.") +
        '<div class="card empty-state">' + icon("star", "icon--lg") + '<h2 class="empty-state__title">' + (bankSize ? "Hôm nay chưa có mục nào cần ôn" : "Kho báu đang trống") + "</h2>" +
        "<p>" + (bankSize ? "Con đã ôn đúng lịch. Quay lại sau nhé — hệ thống sẽ nhắc khi trí nhớ bắt đầu phai." : "Hãy chơi mini-game hoặc luyện nhanh; những câu sai sẽ tự động được đưa vào đây.") + "</p>" +
        '<a class="btn btn--primary" href="#/lesson/' + encodeURIComponent(lesson.id) + '/games">' + icon("spark") + "Chơi mini-game</a></div>"
      );
      announce("Kho báu chưa có mục cần ôn.");
      return;
    }

    setView(
      lessonTabs(lesson, "review") +
      moduleHeader("Spaced Repetition", "Kho báu cần chinh phục", "Ôn lại đúng thời điểm giúp con nhớ lâu hơn mà không phải học lại từ đầu.") +
      '<div class="quiz-wrap"><section class="card quiz-card" id="review-card"></section></div>'
    );

    var index = 0;
    var correct = 0;
    var card = $("#review-card");

    function renderQuestion() {
      if (index >= items.length) {
        card.classList.add("quiz-done");
        card.innerHTML = icon("star", "icon--lg") +
          '<h2 class="quiz-done__title">Đã ôn xong kho báu!</h2>' +
          "<p>Con đã ôn " + items.length + " mục và trả lời đúng " + correct + " câu. Hệ thống đã hẹn lịch nhắc lại.</p>" +
          '<div class="btn-row" style="width:100%;max-width:520px;margin-top:8px">' +
          '<a class="btn btn--primary" href="#/lesson/' + encodeURIComponent(lesson.id) + '/games">' + icon("spark") + "Chơi mini-game</a>" +
          '<a class="btn btn--outline" href="#/lesson/' + encodeURIComponent(lesson.id) + '">Về bài học</a></div>';
        burstConfetti();
        announce("Đã ôn xong " + items.length + " mục.");
        return;
      }
      var item = shuffleQuestionOptions(items[index]);
      var options = (item.options || []).map(function (option, optionIndex) {
        return '<button class="answer" type="button" data-review-option="' + optionIndex + '">' +
          '<span class="answer__key">' + "ABCD".charAt(optionIndex) + "</span>" +
          '<span class="answer__text">' + esc(option) + "</span>" +
          '<span class="answer__mark" aria-hidden="true"></span></button>';
      }).join("");
      card.classList.remove("quiz-done");
      card.innerHTML =
        '<div class="quiz-top"><span class="quiz-count">Mục ' + (index + 1) + " / " + items.length + "</span>" +
        '<span class="quiz-xp">' + icon("refresh") + " +5 XP</span></div>" +
        '<div class="meta-row"><span class="chip chip--cyan">' + esc(SKILL_LABEL[item.skill] || item.skill || "") + "</span>" +
        '<span class="chip">' + esc(item.difficulty || "easy") + "</span></div>" +
        '<h2 class="quiz-prompt">' + esc(item.prompt_en || "").replace(/_{2,}/g, '<span class="cloze-blank">____</span>') + "</h2>" +
        (item.prompt_vi ? '<p class="muted" style="color:var(--muted-on-card);font-size:16px">' + esc(item.prompt_vi) + "</p>" : "") +
        '<div class="answers" role="group" aria-label="Các đáp án">' + options + "</div>" +
        '<div class="feedback" id="review-feedback" role="status" aria-live="polite">' + icon("info") + '<div><span class="feedback__title">Ôn lại nào</span><span class="feedback__text">Chọn đáp án con nhớ được.</span></div></div>' +
        '<div class="quiz-footer"><button class="btn btn--primary" id="review-next" type="button" hidden>Tiếp tục ' + icon("arrow-right") + "</button></div>";

      var feedback = $("#review-feedback");
      var next = $("#review-next");
      $$("[data-review-option]", card).forEach(function (button) {
        button.addEventListener("click", function () {
          if (button.disabled) return;
          var choice = parseInt(button.getAttribute("data-review-option"), 10);
          if (choice === item.answer_index) {
            button.classList.add("is-correct");
            button.querySelector(".answer__mark").innerHTML = icon("check");
            $$("[data-review-option]", card).forEach(function (node) { node.disabled = true; });
            reviewItem(lesson, item, true);
            markSectionProgress(lesson.id, "review", item.id, items.length);
            correct += 1;
            award(5, 0);
            feedback.className = "feedback feedback--ok";
            feedback.innerHTML = icon("check") + '<div><span class="feedback__title">Nhớ lại chính xác! +5 XP</span><span class="feedback__text">' + esc(item.explanation_vi || "Con nhớ rất tốt.") + "</span></div>";
            next.hidden = false;
            next.focus({ preventScroll: true });
            burstConfetti();
          } else {
            button.classList.add("is-wrong");
            button.disabled = true;
            button.querySelector(".answer__mark").innerHTML = icon("x");
            reviewItem(lesson, item, false);
            feedback.className = "feedback feedback--hint";
            feedback.innerHTML = icon("spark") + '<div><span class="feedback__title">Chưa đúng, thử lại nhé</span><span class="feedback__text">' + esc(item.hint_vi || "Con đọc lại câu hỏi và chọn đáp án khác.") + "</span></div>";
          }
        });
      });
      next.addEventListener("click", function () {
        index += 1;
        renderQuestion();
      });
    }

    renderQuestion();
    onCleanup(function () {
      TTS.stop();
    });
    announce("Ôn tập " + items.length + " mục đến hạn.");
  }

  /* ---------------- read-along ---------------- */

  function renderRead(lesson) {
    setTitle("Đọc & Nghe · " + lesson.title);
    if (!lesson.readings.length) {
      setView(lessonTabs(lesson, "read") + '<div class="card empty-state">' + icon("ear", "icon--lg") + '<h2 class="empty-state__title">Chưa có bài đọc</h2><p>Bài học này chưa có đoạn hội thoại.</p></div>');
      return;
    }
    ui.readIndex = clamp(ui.readIndex || 0, 0, lesson.readings.length - 1);
    var dialogue = lesson.readings[ui.readIndex];
    var switcherHtml = lesson.readings.length > 1
      ? '<div class="read-switcher">' + lesson.readings.map(function (entry, idx) {
        return '<button class="btn ' + (idx === ui.readIndex ? "btn--primary" : "btn--outline") + ' btn--sm" type="button" data-read-switch="' + idx + '">' + esc(entry.title || "Đoạn " + (idx + 1)) + "</button>";
      }).join("") + "</div>"
      : "";
    var turns = dialogue.lines.map(function (line, index) {
      var words = String(line.en || "").split(/(\s+)/);
      var offset = 0;
      var wordButtons = words.map(function (chunk) {
        if (/^\s+$/.test(chunk)) {
          offset += chunk.length;
          return chunk.replace(/ /g, "&nbsp;");
        }
        var start = offset;
        offset += chunk.length;
        return '<button class="word-btn" type="button" data-word="' + esc(chunk) + '" data-start="' + start + '" data-turn="' + index + '" aria-label="Nghe từ ' + esc(chunk) + '">' + esc(chunk) + "</button>";
      }).join("");
      var initial = (line.speaker || "?").slice(0, 1).toUpperCase();
      return (
        '<div class="read-turn" data-turn="' + index + '">' +
        '<span class="read-turn__avatar" aria-hidden="true">' + esc(initial) + "</span>" +
        '<div class="read-turn__body">' +
        '<div class="read-turn__top"><span class="read-turn__speaker">' + esc(line.speaker || "Narrator") + "</span>" +
        '<div class="read-turn__actions">' +
        '<button class="btn btn--outline btn--sm" type="button" data-play-turn="' + index + '" aria-label="Nghe câu ' + (index + 1) + '">' + icon("speaker") + "Nghe</button>" +
        '<button class="btn btn--outline btn--sm" type="button" data-play-turn-slow="' + index + '" aria-label="Nghe chậm câu ' + (index + 1) + '">' + icon("gauge") + "Nghe chậm</button>" +
        "</div></div>" +
        '<div class="read-line">' + wordButtons + "</div>" +
        (line.vi ? '<p class="read-trans">' + esc(line.vi) + "</p>" : "") +
        '<div class="read-turn__voice"><button class="btn btn--outline btn--sm mic-btn" type="button" data-mic-turn="' + index + '" aria-label="Đọc to câu của ' + esc(line.speaker || "") + '">' + icon("mic") + "Đọc to</button></div>" +
        "</div></div>"
      );
    }).join("");

    setView(
      lessonTabs(lesson, "read") +
      moduleHeader("Phân hệ 4", dialogue.title || "Read-Along", "Chạm vào từng từ để nghe và xem nghĩa. Dùng “Nghe” hoặc “Nghe chậm” cho từng câu, hoặc bấm “Đọc to” để luyện micro.") +
      switcherHtml +
      '<div class="read-tools"><button class="btn btn--primary" id="play-all" type="button">' + icon("play") + "Nghe cả đoạn</button>" +
      '<button class="btn btn--outline" id="stop-read" type="button" disabled>' + icon("stop") + "Dừng</button>" +
      '<button class="btn btn--outline btn--sm slow-toggle" id="slow-toggle" type="button" aria-pressed="' + (TTS.getRate() === 0.75) + '">' + icon("gauge") + (TTS.getRate() === 0.75 ? "Đang chậm" : "Đọc chậm") + "</button>" +
      '<span class="read-status" id="read-status" role="status">Sẵn sàng nghe.</span></div>' +
      '<section class="card read-card">' + turns + "</section>" +
      '<div class="cta-row" style="margin-top:22px"><a class="btn btn--primary" href="#/lesson/' + encodeURIComponent(lesson.id) + '/comprehension">Sang Đọc hiểu ' + icon("arrow-right") + "</a></div>"
    );

    var status = $("#read-status");
    var playAllBtn = $("#play-all");
    var stopBtn = $("#stop-read");

    function clearHighlight() {
      $$(".word-btn.is-speaking", view).forEach(function (node) {
        node.classList.remove("is-speaking");
      });
      $$(".read-turn.is-speaking", view).forEach(function (node) {
        node.classList.remove("is-speaking");
      });
    }

    function wordButtonsFor(index) {
      return $$('.word-btn[data-turn="' + index + '"]', view);
    }

    function highlightWord(index, charIndex) {
      var buttons = wordButtonsFor(index);
      var active = null;
      buttons.forEach(function (button) {
        var start = parseInt(button.getAttribute("data-start"), 10);
        if (start <= charIndex) active = button;
      });
      buttons.forEach(function (button) {
        button.classList.toggle("is-speaking", button === active);
      });
    }

    function speakTurn(index, rateOverride) {
      var line = dialogue.lines[index];
      if (!line) return;
      ui.readToken += 1;
      stopBtn.disabled = true;
      playAllBtn.disabled = false;
      clearHighlight();
      var turn = $('.read-turn[data-turn="' + index + '"]', view);
      if (turn) turn.classList.add("is-speaking");
      status.textContent = rateOverride && rateOverride < 1 ? "Đang đọc chậm câu " + (index + 1) + "…" : "Đang đọc câu " + (index + 1) + "…";
      TTS.speak(line.en, {
        rate: rateOverride || TTS.getRate(),
        onBoundary: function (event) {
          highlightWord(index, event.charIndex || 0);
        },
        onEnd: function () {
          clearHighlight();
          status.textContent = "Sẵn sàng nghe.";
        },
        onError: clearHighlight
      });
    }

    function stopRead() {
      ui.readToken += 1;
      TTS.stop();
      clearHighlight();
      stopBtn.disabled = true;
      playAllBtn.disabled = false;
      status.textContent = "Đã dừng.";
    }

    function playAll() {
      if (!TTS.supported) {
        toast("Thiết bị này chưa hỗ trợ đọc tiếng Anh.");
        return;
      }
      var myToken = ++ui.readToken;
      var index = 0;
      playAllBtn.disabled = true;
      stopBtn.disabled = false;
      status.textContent = "Đang đọc đoạn hội thoại…";

      function next() {
        if (myToken !== ui.readToken) return;
        if (index >= dialogue.lines.length) {
          clearHighlight();
          status.textContent = "Đã đọc xong. Con đọc lại nhé!";
          playAllBtn.disabled = false;
          stopBtn.disabled = true;
          markSectionProgress(lesson.id, "read", dialogue.id || ("r_" + ui.readIndex), lesson.readings.length);
          return;
        }
        var line = dialogue.lines[index];
        var turn = $('.read-turn[data-turn="' + index + '"]', view);
        if (turn) {
          turn.scrollIntoView({ block: "center", behavior: reduceMotion ? "auto" : "smooth" });
          turn.classList.add("is-speaking");
        }
        TTS.speak(line.en, {
          onBoundary: function (event) {
            if (myToken !== ui.readToken) return;
            highlightWord(index, event.charIndex || 0);
          },
          onEnd: function () {
            if (myToken !== ui.readToken) return;
            if (turn) turn.classList.remove("is-speaking");
            index += 1;
            window.setTimeout(next, 220);
          },
          onError: function () {
            if (myToken !== ui.readToken) return;
            if (turn) turn.classList.remove("is-speaking");
            index += 1;
            window.setTimeout(next, 220);
          }
        });
        status.textContent = "Đang đọc câu " + (index + 1) + " / " + dialogue.lines.length + "…";
      }
      next();
    }

    $$("[data-read-switch]", view).forEach(function (button) {
      button.addEventListener("click", function () {
        ui.readToken += 1;
        TTS.stop();
        ui.readIndex = parseInt(button.getAttribute("data-read-switch"), 10) || 0;
        renderRead(lesson);
      });
    });
    playAllBtn.addEventListener("click", playAll);
    stopBtn.addEventListener("click", stopRead);
    $("#slow-toggle").addEventListener("click", function (event) {
      var slow = TTS.getRate() !== 0.75;
      TTS.setRate(slow ? 0.75 : 1);
      event.currentTarget.setAttribute("aria-pressed", String(slow));
      event.currentTarget.innerHTML = icon("gauge") + (slow ? "Đang chậm" : "Đọc chậm");
    });
    $$("[data-play-turn]", view).forEach(function (button) {
      button.addEventListener("click", function () {
        speakTurn(parseInt(button.getAttribute("data-play-turn"), 10) || 0, 1);
      });
    });
    $$("[data-play-turn-slow]", view).forEach(function (button) {
      button.addEventListener("click", function () {
        speakTurn(parseInt(button.getAttribute("data-play-turn-slow"), 10) || 0, 0.7);
      });
    });
    $$("[data-mic-turn]", view).forEach(function (button) {
      var index = parseInt(button.getAttribute("data-mic-turn"), 10) || 0;
      var line = dialogue.lines[index];
      if (line && window.SET_M2) {
        window.SET_M2.attachMic(button, {
          target: line.en,
          key: lesson.id + ":" + dialogue.id + ":" + index
        });
      }
    });
    $$(".word-btn", view).forEach(function (button) {
      button.addEventListener("click", function () {
        var word = button.getAttribute("data-word") || "";
        var turnIndex = parseInt(button.getAttribute("data-turn"), 10) || 0;
        var line = dialogue.lines[turnIndex] || {};
        TTS.speak(word, {});
        var match = findMeaning(lesson, word);
        showWordTip(button, {
          word: word,
          meaning: match ? match.meaning_vi : "Chạm để nghe phát âm",
          sub: line.vi || ""
        });
        window.clearTimeout(button.__tipTimer);
        button.__tipTimer = window.setTimeout(function () {
          hideWordTip();
        }, 2600);
      });
    });
    onCleanup(function () {
      ui.readToken += 1;
      TTS.stop();
      clearHighlight();
    });
    announce("Đoạn hội thoại " + dialogue.lines.length + " câu. Chạm từng từ để nghe.");
  }

  /* ---------------- reading comprehension ---------------- */

  function buildFallbackReading(lesson) {
    var lines = [];
    (lesson.vocabulary || []).slice(0, 6).forEach(function (v) {
      if (v && v.example_en) {
        lines.push({ speaker: "Narrator", en: v.example_en, vi: v.example_vi || v.meaning_vi || "" });
      }
    });
    if (!lines.length) {
      (lesson.grammar || []).slice(0, 5).forEach(function (g) {
        var sent = (g.lego_blocks || []).map(function (b) { return typeof b === "string" ? b : (b && b.text) || ""; }).join(" ").trim();
        if (sent) lines.push({ speaker: "Narrator", en: sent, vi: g.explanation_vi || "" });
      });
    }
    if (!lines.length) return null;
    return {
      id: "read_auto",
      title: "Đoạn tổng hợp: " + (lesson.title || "Bài đọc"),
      lines: lines
    };
  }

  function renderComprehension(lesson) {
    setTitle("Đọc hiểu · " + lesson.title);
    var readings = Array.isArray(lesson.readings) && lesson.readings.length ? lesson.readings.slice() : [];
    var autoPassage = false;
    if (!readings.length) {
      var synthetic = buildFallbackReading(lesson);
      if (synthetic) {
        readings.push(synthetic);
        autoPassage = true;
      }
    }
    if (!readings.length) {
      setView(lessonTabs(lesson, "comprehension") + '<div class="card empty-state">' + icon("book", "icon--lg") + '<h2 class="empty-state__title">Chưa có đoạn văn đọc hiểu</h2><p>Bài học này chưa có bài đọc hoặc câu ví dụ để tổng hợp.</p></div>');
      return;
    }
    ui.readIndex = clamp(ui.readIndex || 0, 0, readings.length - 1);
    var dialogue = readings[ui.readIndex];
    var hasDedicatedReading = (lesson.quiz || []).some(function (q) { return q && q.skill === "reading"; });
    var isFallback = !hasDedicatedReading || autoPassage;
    var questions = getComprehensionQuestions(lesson).map(shuffleQuestionOptions);
    var showVi = false;
    var solvedCount = 0;

    var switcherHtml = readings.length > 1
      ? '<div class="read-switcher">' + readings.map(function (entry, idx) {
        return '<button class="btn ' + (idx === ui.readIndex ? "btn--primary" : "btn--outline") + ' btn--sm" type="button" data-rc-switch="' + idx + '">' + esc(entry.title || "Đoạn " + (idx + 1)) + "</button>";
      }).join("") + "</div>"
      : "";

    var passageLines = dialogue.lines.map(function (line, index) {
      var words = String(line.en || "").split(/(\s+)/);
      var offset = 0;
      var wordButtons = words.map(function (chunk) {
        if (/^\s+$/.test(chunk)) {
          offset += chunk.length;
          return chunk.replace(/ /g, "&nbsp;");
        }
        var start = offset;
        offset += chunk.length;
        return '<button class="word-btn" type="button" data-rc-word="' + esc(chunk) + '" data-start="' + start + '" data-turn="' + index + '">' + esc(chunk) + "</button>";
      }).join("");
      var showSpeaker = line.speaker && line.speaker.toLowerCase() !== "narrator";
      return '<div class="rc-passage-line" data-rc-turn="' + index + '">' +
        (showSpeaker ? '<span class="rc-passage-speaker">' + esc(line.speaker) + "</span>" : "") +
        '<div class="read-line">' + wordButtons + "</div>" +
        (line.vi ? '<p class="read-trans rc-line-vi" hidden>' + esc(line.vi) + "</p>" : "") +
        "</div>";
    }).join("");

    var questionsHtml = questions.map(function (item, qIndex) {
      var opts = (item.options || []).map(function (opt, optIndex) {
        return '<button class="answer" type="button" data-rc-q="' + qIndex + '" data-rc-opt="' + optIndex + '">' +
          '<span class="answer__key">' + "ABCD".charAt(optIndex) + "</span>" +
          '<span class="answer__text">' + esc(opt) + "</span>" +
          '<span class="answer__mark" aria-hidden="true"></span></button>';
      }).join("");
      return '<article class="card rc-q-card" data-rc-card="' + qIndex + '">' +
        '<div class="rc-q-card__head"><span class="rc-q-card__num">Câu ' + (qIndex + 1) + " / " + questions.length + "</span>" +
        '<span class="chip">' + esc(item.difficulty || "easy") + "</span></div>" +
        '<h3 class="rc-q-prompt">' + esc(item.prompt_en || "") + "</h3>" +
        (item.prompt_vi ? '<p class="muted" style="color:var(--muted-on-card);font-size:15px">' + esc(item.prompt_vi) + "</p>" : "") +
        '<div class="rc-q-options" role="group" aria-label="Đáp án câu ' + (qIndex + 1) + '">' + opts + "</div>" +
        '<div class="feedback" data-rc-fb="' + qIndex + '" role="status" aria-live="polite" hidden></div>' +
        "</article>";
    }).join("");

    setView(
      lessonTabs(lesson, "comprehension") +
      moduleHeader("Đọc hiểu", "Reading Comprehension", "Đọc kỹ cả đoạn văn bên trái rồi trả lời toàn bộ danh sách câu hỏi bên dưới. Chạm vào từ bất kỳ để nghe và xem nghĩa.") +
      switcherHtml +
      '<div class="rc-layout">' +
      '<section class="card rc-passage" aria-label="Đoạn văn đọc hiểu">' +
      '<div class="rc-passage__head"><h2 class="rc-passage__title">' + esc(dialogue.title || "Bài đọc") + "</h2>" +
      '<div class="rc-passage__tools">' +
      '<button class="btn btn--primary btn--sm" type="button" id="rc-play-all">' + icon("play") + "Nghe cả đoạn</button>" +
      '<button class="btn btn--outline btn--sm" type="button" id="rc-play-slow">' + icon("gauge") + "Nghe chậm</button>" +
      '<button class="btn btn--outline btn--sm" type="button" id="rc-stop" disabled>' + icon("stop") + "Dừng</button>" +
      '<button class="btn btn--outline btn--sm" type="button" id="rc-toggle-vi" aria-pressed="false">' + icon("book") + "Hiện dịch</button>" +
      "</div></div>" +
      '<div class="rc-passage__body">' + passageLines + "</div>" +
      "</section>" +
      '<section class="rc-questions" aria-label="Danh sách câu hỏi đọc hiểu">' +
      '<div class="card rc-summary">' +
      '<div><strong id="rc-score-text">Đã đúng 0 / ' + questions.length + " câu</strong>" +
      (isFallback ? '<p style="font-size:14px;color:var(--muted-on-card)">Bài này chưa có câu hỏi đọc hiểu riêng — hiển thị câu hỏi ôn tập của bài.</p>' : "") +
      "</div>" +
      '<button class="btn btn--outline btn--sm" type="button" id="rc-reset">' + icon("refresh") + "Làm lại</button>" +
      "</div>" +
      (questionsHtml || '<div class="card empty-state"><p>Bài học này chưa có câu hỏi trắc nghiệm.</p></div>') +
      "</section>" +
      "</div>" +
      '<div class="cta-row" style="margin-top:22px"><a class="btn btn--primary" href="#/lesson/' + encodeURIComponent(lesson.id) + '/games">Chơi ' + subjectGamesOrder(lesson.subject).length + " Mini-games " + icon("spark") + "</a></div>"
    );

    var playBtn = $("#rc-play-all");
    var slowBtn = $("#rc-play-slow");
    var stopBtn = $("#rc-stop");
    var toggleViBtn = $("#rc-toggle-vi");

    function clearRcHighlight() {
      $$("[data-rc-word].is-speaking", view).forEach(function (node) { node.classList.remove("is-speaking"); });
    }

    function playPassage(rate) {
      if (!TTS.supported) {
        toast("Thiết bị này chưa hỗ trợ đọc tiếng Anh.");
        return;
      }
      var myToken = ++ui.readToken;
      var idx = 0;
      playBtn.disabled = true;
      slowBtn.disabled = true;
      stopBtn.disabled = false;

      function nextLine() {
        if (myToken !== ui.readToken) return;
        if (idx >= dialogue.lines.length) {
          clearRcHighlight();
          playBtn.disabled = false;
          slowBtn.disabled = false;
          stopBtn.disabled = true;
          return;
        }
        var line = dialogue.lines[idx];
        var btns = $$('[data-rc-word][data-turn="' + idx + '"]', view);
        TTS.speak(line.en, {
          rate: rate,
          onBoundary: function (event) {
            if (myToken !== ui.readToken) return;
            var active = null;
            btns.forEach(function (b) {
              if (parseInt(b.getAttribute("data-start"), 10) <= (event.charIndex || 0)) active = b;
            });
            btns.forEach(function (b) { b.classList.toggle("is-speaking", b === active); });
          },
          onEnd: function () {
            if (myToken !== ui.readToken) return;
            idx += 1;
            window.setTimeout(nextLine, 220);
          },
          onError: function () {
            if (myToken !== ui.readToken) return;
            idx += 1;
            window.setTimeout(nextLine, 220);
          }
        });
      }
      nextLine();
    }

    playBtn.addEventListener("click", function () { playPassage(1); });
    slowBtn.addEventListener("click", function () { playPassage(0.72); });
    stopBtn.addEventListener("click", function () {
      ui.readToken += 1;
      TTS.stop();
      clearRcHighlight();
      playBtn.disabled = false;
      slowBtn.disabled = false;
      stopBtn.disabled = true;
    });

    toggleViBtn.addEventListener("click", function () {
      showVi = !showVi;
      toggleViBtn.setAttribute("aria-pressed", String(showVi));
      toggleViBtn.innerHTML = icon("book") + (showVi ? "Ẩn dịch" : "Hiện dịch");
      $$(".rc-line-vi", view).forEach(function (node) { node.hidden = !showVi; });
    });

    $$("[data-rc-switch]", view).forEach(function (button) {
      button.addEventListener("click", function () {
        ui.readToken += 1;
        TTS.stop();
        ui.readIndex = parseInt(button.getAttribute("data-rc-switch"), 10) || 0;
        renderComprehension(lesson);
      });
    });

    $$("[data-rc-word]", view).forEach(function (button) {
      button.addEventListener("click", function () {
        var word = button.getAttribute("data-rc-word") || "";
        var turnIdx = parseInt(button.getAttribute("data-turn"), 10) || 0;
        var line = dialogue.lines[turnIdx] || {};
        TTS.speak(word, {});
        var match = findMeaning(lesson, word);
        showWordTip(button, {
          word: word,
          meaning: match ? match.meaning_vi : "Chạm để nghe phát âm",
          sub: showVi ? (line.vi || "") : ""
        });
        window.clearTimeout(button.__tipTimer);
        button.__tipTimer = window.setTimeout(hideWordTip, 2600);
      });
    });

    var solvedMap = {};
    $$("[data-rc-q]", view).forEach(function (button) {
      button.addEventListener("click", function () {
        if (button.disabled) return;
        var qIndex = parseInt(button.getAttribute("data-rc-q"), 10);
        var optIndex = parseInt(button.getAttribute("data-rc-opt"), 10);
        var item = questions[qIndex];
        if (!item || solvedMap[qIndex]) return;
        var card = $('[data-rc-card="' + qIndex + '"]', view);
        var fb = $('[data-rc-fb="' + qIndex + '"]', view);
        if (optIndex === item.answer_index) {
          solvedMap[qIndex] = true;
          solvedCount += 1;
          button.classList.add("is-correct");
          button.querySelector(".answer__mark").innerHTML = icon("check");
          $$('[data-rc-q="' + qIndex + '"]', card).forEach(function (n) { n.disabled = true; });
          reviewItem(lesson, item, true);
          var firstTime = !progress.answered[lesson.id + ":" + item.id];
          if (firstTime) {
            progress.answered[lesson.id + ":" + item.id] = true;
            award(10, 1);
          }
          markSectionProgress(lesson.id, "comprehension", item.id || ("q_" + qIndex), questions.length);
          fb.hidden = false;
          fb.className = "feedback feedback--ok";
          fb.innerHTML = icon("check") + '<div><span class="feedback__title">Chính xác!' + (firstTime ? " +10 XP" : "") + '</span><span class="feedback__text">' + esc(item.explanation_vi || item.hint_vi || "Con đọc hiểu rất tốt!") + "</span></div>";
          var scoreEl = $("#rc-score-text");
          if (scoreEl) scoreEl.textContent = "Đã đúng " + solvedCount + " / " + questions.length + " câu";
          if (solvedCount === questions.length) {
            burstConfetti();
            toast("Tuyệt vời! Con đã hoàn thành toàn bộ bài đọc hiểu.");
          }
        } else {
          button.classList.add("is-wrong");
          button.disabled = true;
          button.querySelector(".answer__mark").innerHTML = icon("x");
          recordMistake(lesson, item);
          fb.hidden = false;
          fb.className = "feedback feedback--hint";
          fb.innerHTML = icon("spark") + '<div><span class="feedback__title">Chưa đúng rồi</span><span class="feedback__text">' + esc(item.hint_vi || "Con đọc lại đoạn văn để tìm chi tiết gợi ý nhé.") + "</span></div>";
        }
      });
    });

    $("#rc-reset").addEventListener("click", function () {
      ui.readToken += 1;
      TTS.stop();
      renderComprehension(lesson);
    });

    onCleanup(function () {
      ui.readToken += 1;
      TTS.stop();
      clearRcHighlight();
    });
    announce("Đọc hiểu: " + (dialogue.title || "đoạn văn") + " với " + questions.length + " câu hỏi.");
  }

  /* ---------------- quiz ---------------- */

  function pickQuiz(lesson) {
    var byType = {};
    lesson.quiz.forEach(function (item) {
      if (!item || !item.game_type) return;
      byType[item.game_type] = byType[item.game_type] || [];
      byType[item.game_type].push(item);
    });
    var picked = [];
    Object.keys(byType).forEach(function (type) {
      picked = picked.concat(byType[type].slice(0, 2));
    });
    if (picked.length < 6) {
      picked = lesson.quiz.slice(0, 8);
    }
    return picked.slice(0, 10);
  }

  function renderQuiz(lesson) {
    setTitle("Thử thách · " + lesson.title);
    ui.quizIndex = 0;
    ui.quizCorrect = 0;
    ui.quizXp = 0;
    ui.quizAnswered = false;
    var pool = pickQuiz(lesson);
    if (!pool.length) {
      setView(lessonTabs(lesson, "quiz") + '<div class="card empty-state">' + icon("spark", "icon--lg") + '<h2 class="empty-state__title">Chưa có câu hỏi</h2><p>Bài học này chưa có câu hỏi luyện tập.</p></div>');
      return;
    }

    setView(
      lessonTabs(lesson, "quiz") +
      moduleHeader("Phân hệ 5", "Thử thách Thám tử", "Chọn đáp án đúng. Sai không sao — con sẽ nhận gợi ý nhẹ nhàng và thử lại.") +
      '<div class="quiz-wrap"><section class="card quiz-card" id="quiz-card"></section></div>'
    );

    function renderQuestion() {
      var card = $("#quiz-card");
      if (!card) return;
      if (ui.quizIndex >= pool.length) {
        renderDone(card);
        return;
      }
      var item = shuffleQuestionOptions(pool[ui.quizIndex]);
      var promptHtml = esc(item.prompt_en || "").replace(/_{2,}/g, '<span class="cloze-blank" aria-hidden="true">____</span>');
      var options = (item.options || []).map(function (option, index) {
        return '<button class="answer" type="button" data-index="' + index + '">' +
          '<span class="answer__key">' + "ABCD".charAt(index) + "</span>" +
          '<span class="answer__text">' + esc(option) + "</span>" +
          '<span class="answer__mark" aria-hidden="true"></span></button>';
      }).join("");

      card.innerHTML =
        '<div class="quiz-top"><span class="quiz-count">Câu ' + (ui.quizIndex + 1) + " / " + pool.length + "</span>" +
        '<span class="quiz-xp">' + icon("star") + " " + ui.quizXp + " XP</span></div>" +
        '<div class="meta-row"><span class="chip chip--cyan">' + esc(GAME_LABEL[item.game_type] || item.game_type) + "</span>" +
        '<span class="chip">' + esc(SKILL_LABEL[item.skill] || item.skill || "") + "</span>" +
        '<span class="chip">' + esc(item.difficulty || "easy") + "</span></div>" +
        '<h2 class="quiz-prompt">' + promptHtml + "</h2>" +
        (item.audio_text ? '<div class="quiz-audio"><button class="btn btn--outline btn--sm" type="button" id="say-prompt">' + icon("speaker") + "Nghe câu hỏi</button></div>" : "") +
        '<p class="muted" style="color:var(--muted-on-card);font-size:16px">' + esc(item.prompt_vi || "") + "</p>" +
        '<div class="answers" role="group" aria-label="Các đáp án">' + options + "</div>" +
        '<div class="feedback" id="quiz-feedback" role="status" aria-live="polite">' +
        icon("info") + "<div><span class=\"feedback__title\">Chọn một đáp án</span><span class=\"feedback__text\">Con có thể chạm thử, sai rồi thử lại nhé.</span></div></div>" +
        '<div class="quiz-footer"><button class="btn btn--primary" id="quiz-next" type="button" hidden>Tiếp tục ' + icon("arrow-right") + "</button></div>";

      ui.quizAnswered = false;
      var feedback = $("#quiz-feedback");
      var next = $("#quiz-next");
      var answeredThisItem = !!progress.answered[lesson.id + ":" + item.id];

      if (item.audio_text) {
        $("#say-prompt").addEventListener("click", function () {
          TTS.speak(item.audio_text, {});
        });
      }

      $$(".answer", card).forEach(function (button) {
        button.addEventListener("click", function () {
          if (button.disabled) return;
          var choice = parseInt(button.getAttribute("data-index"), 10);
          if (choice === item.answer_index) {
            button.classList.add("is-correct");
            button.querySelector(".answer__mark").innerHTML = icon("check");
            if (!ui.quizAnswered) {
              ui.quizAnswered = true;
              ui.quizCorrect += 1;
              if (!answeredThisItem) {
                ui.quizXp += 12;
                progress.answered[lesson.id + ":" + item.id] = true;
                award(12, 1);
                answeredThisItem = true;
              }
              var xpBadge = $(".quiz-xp", card);
              if (xpBadge) xpBadge.innerHTML = icon("star") + " " + ui.quizXp + " XP";
            }
            $$(".answer", card).forEach(function (node) {
              node.disabled = true;
            });
            reviewItem(lesson, item, true);
            feedback.className = "feedback feedback--ok";
            feedback.innerHTML = icon("check") +
              '<div><span class="feedback__title">Chính xác! +12 XP</span><span class="feedback__text">' +
              esc(item.explanation_vi || item.prompt_vi || "Con giỏi lắm!") + "</span></div>";
            next.hidden = false;
            next.focus({ preventScroll: true });
            burstConfetti();
            TTS.speak(item.answer_text || (item.options || [])[item.answer_index] || "", {});
          } else {
            button.classList.add("is-wrong");
            button.disabled = true;
            button.querySelector(".answer__mark").innerHTML = icon("x");
            recordMistake(lesson, item);
            feedback.className = "feedback feedback--hint";
            feedback.innerHTML = icon("spark") +
              '<div><span class="feedback__title">Gần đúng rồi!</span><span class="feedback__text">' +
              esc(item.hint_vi || "Con thử lại một đáp án khác nhé.") + "</span></div>";
            toast("Thử lại nhé — sai một lần là thêm một lần nhớ!");
          }
        });
      });

      next.addEventListener("click", function () {
        ui.quizIndex += 1;
        renderQuestion();
      });
    }

    function renderDone(card) {
      var total = pool.length;
      var percent = pct(ui.quizCorrect, total);
      card.classList.add("quiz-done");
      card.innerHTML = icon("star", "icon--lg") +
        '<h2 class="quiz-done__title">Hoàn thành thử thách!</h2>' +
        "<p>Con đã trả lời đúng " + ui.quizCorrect + " trên " + total + " câu. Mỗi lần thử là một lần tiến bộ.</p>" +
        '<div class="quiz-score">' +
        '<div class="quiz-score__cell"><span class="quiz-score__value">' + ui.quizCorrect + "/" + total + '</span><span class="quiz-score__label">Câu đúng</span></div>' +
        '<div class="quiz-score__cell"><span class="quiz-score__value">' + ui.quizXp + '</span><span class="quiz-score__label">XP nhận được</span></div>' +
        '<div class="quiz-score__cell"><span class="quiz-score__value">' + percent + '%</span><span class="quiz-score__label">Tỷ lệ đúng</span></div>' +
        "</div>" +
        '<div class="btn-row" style="width:100%;max-width:520px;margin-top:8px">' +
        '<button class="btn btn--primary" id="quiz-again" type="button">' + icon("refresh") + "Chơi lại</button>" +
        '<a class="btn btn--outline" href="#/lesson/' + encodeURIComponent(lesson.id) + '">Về bài học</a></div>' +
        '<p class="xp-note">XP chỉ được cộng lần đầu khi trả lời đúng mỗi câu, để khuyến khích học đều.</p>';
      $("#quiz-again").addEventListener("click", function () {
        renderQuiz(lesson);
      });
      burstConfetti();
    }

    renderQuestion();
    onCleanup(function () {
      TTS.stop();
    });
    announce("Thử thách " + pool.length + " câu hỏi.");
  }

  /* ---------------- rewards ---------------- */

  function refreshShields() {
    var streak = progress.streak || 0;
    var allowed = Math.min(3, Math.floor(streak / 3));
    if (allowed > (progress.shields || 0) && streak > (progress.shieldGrantedFor || 0)) {
      progress.shields = allowed;
      progress.shieldGrantedFor = streak;
      saveProgress();
    }
    return progress.shields || 0;
  }

  function renderRewards() {
    setTitle("Kho báu");
    var pet = progress.pet || { fed: 0, level: 1 };
    var fed = pet.fed || 0;
    var level = 1 + Math.floor(fed / 3);
    var shields = refreshShields();
    var stickerKeys = Object.keys(STICKER_LABELS);
    var unlocked = stickerKeys.filter(function (key) { return !!progress.stickers[key]; });
    var stickerHtml = stickerKeys.map(function (key) {
      var sticker = progress.stickers[key];
      var label = STICKER_LABELS[key];
      return '<div class="sticker' + (sticker ? " is-unlocked" : " is-locked") + '">' +
        '<span class="sticker__icon">' + icon(sticker ? "star" : "lock", "icon--lg") + "</span>" +
        '<span class="sticker__name">' + esc(label) + "</span>" +
        '<span class="sticker__meta">' + (sticker ? "Đã mở " + esc(sticker.date || "") : "Chưa mở khóa") + "</span></div>";
    }).join("");
    var gameRows = Object.keys(progress.games).map(function (key) {
      var entry = progress.games[key];
      var parts = key.split(":");
      var lessonId = parts[1] || "";
      var type = parts[2] || "";
      var meta = window.SET_GAMES && window.SET_GAMES.meta ? window.SET_GAMES.meta[type] : null;
      return '<li class="game-stat"><span>' + esc((meta && meta.title) || type) + '<small> · ' + esc(lessonId) + "</small></span>" +
        '<span class="game-stat__score">' + icon("star") + " " + (entry.bestStars || 0) + " · " + (entry.plays || 0) + " lượt</span></li>";
    }).join("");
    var dueCount = dueMistakes(null).length;
    var mistakeTotal = Object.keys(progress.mistakes).length;

    setView(
      '<section class="design-hero"><div class="eyebrow">Kho báu</div>' +
      '<h1 class="design-hero__title">Phần thưởng của con</h1>' +
      '<p class="design-hero__sub">Sao, Sticker, thú cưng và khiên chuỗi ngày là những phần thưởng nhỏ giúp con học đều mỗi ngày.</p></section>' +
      '<div class="reward-grid">' +
      '<section class="card pet-card"><div class="pet-card__art">' + icon("rocket", "icon--lg") + "</div>" +
      '<div><div class="eyebrow">Thú cưng đồng hành</div><h2 class="pet-card__name">Cún Phi Hành Gia</h2>' +
      '<p class="pet-card__level">Cấp ' + level + " · Đã cho ăn " + fed + " lần</p>" +
      '<p class="pet-card__hint">Dùng 3 Sao để cho bạn ấy ăn và mở khóa cấp mới.</p></div>' +
      '<button class="btn btn--primary" id="feed-pet" type="button"' + (progress.stars < 3 ? " disabled" : "") + ">" + icon("star") + "Cho ăn · 3 Sao</button>" +
      '<span class="pet-card__stars">' + icon("star") + " " + progress.stars + " Sao</span></section>" +
      '<section class="card shield-card"><div class="shield-card__art">' + icon("check", "icon--lg") + "</div>" +
      '<div><div class="eyebrow">Khiên chuỗi ngày</div><h2 class="pet-card__name">' + shields + " / 3 khiên</h2>" +
      '<p class="pet-card__level">Chuỗi hiện tại: ' + (progress.streak || 0) + ' ngày</p>' +
      '<p class="pet-card__hint">Học đủ 3 ngày liên tiếp sẽ nhận 1 khiên. Khiên giúp con nghỉ một ngày mà không mất chuỗi.</p></div></section>' +
      "</div>" +
      '<section class="section"><div class="section__head"><div><div class="eyebrow">Bộ sưu tập</div><h2 class="section__title">Sticker Book</h2></div>' +
      '<span class="section__hint">' + unlocked.length + "/" + stickerKeys.length + " sticker đã mở</span></div>" +
      '<div class="sticker-grid">' + stickerHtml + "</div></section>" +
      '<section class="section"><div class="section__head"><div><div class="eyebrow">Hành trình</div><h2 class="section__title">Kho báu cần chinh phục</h2></div></div>' +
      '<div class="panel--light"><div class="progress-summary">' +
      '<span class="summary-chip">' + icon("refresh") + "Cần ôn hôm nay <b>" + dueCount + "</b></span>" +
      '<span class="summary-chip">' + icon("book") + "Tổng mục trong kho <b>" + mistakeTotal + "</b></span>" +
      '<span class="summary-chip">' + icon("star") + "Sao <b>" + progress.stars + "</b></span>" +
      '<span class="summary-chip">' + icon("bolt") + "XP <b>" + progress.xp + "</b></span></div>" +
      (dueCount ? '<a class="btn btn--primary" href="#/lesson/' + encodeURIComponent((dueMistakes(null)[0] || {}).lessonId || "") + '/review">' + icon("refresh") + "Ôn ngay</a>" : '<p class="dev-note">Hôm nay chưa có mục nào đến hạn. Con cứ học và chơi, hệ thống sẽ nhắc đúng lúc.</p>') +
      "</div></section>" +
      '<section class="section"><div class="section__head"><div><div class="eyebrow">Thành tích</div><h2 class="section__title">Mini-games đã chơi</h2></div></div>' +
      '<div class="panel--light">' + (gameRows ? '<ul class="game-stat-list">' + gameRows + "</ul>" : '<p class="dev-note">Chưa có lượt chơi nào. Hãy mở một bài học và chọn Mini-games nhé.</p>') + "</div></section>"
    );

    var feed = $("#feed-pet");
    if (feed) {
      feed.addEventListener("click", function () {
        if (progress.stars < 3) {
          toast("Con cần thêm Sao để cho thú cưng ăn nhé.");
          return;
        }
        progress.stars -= 3;
        progress.pet = progress.pet || { fed: 0, level: 1 };
        progress.pet.fed = (progress.pet.fed || 0) + 1;
        progress.pet.level = 1 + Math.floor(progress.pet.fed / 3);
        saveProgress();
        toast("Thú cưng đã ăn ngon! Cấp " + progress.pet.level + ".");
        renderRewards();
      });
    }
    announce("Kho báu: " + unlocked.length + " sticker, " + dueCount + " mục cần ôn.");
  }

  /* ---------------- parent dashboard ---------------- */

  function renderParent() {
    setTitle("Góc Phụ huynh");
    setView('<div id="parent-root"></div>');
    if (!window.SET_PARENT) {
      setView('<div class="card empty-state">' + icon("lock", "icon--lg") + '<h2 class="empty-state__title">Góc Phụ Huynh chưa tải</h2><p>Hãy tải lại trang để nạp module phụ huynh.</p><a class="btn btn--primary" href="#/home">Về trang chủ</a></div>');
      return;
    }
    window.SET_PARENT.mount($("#parent-root"), makeParentApi());
    announce("Góc phụ huynh, khu vực được bảo vệ bằng câu hỏi toán.");
  }

  /* ---------------- design system ---------------- */

  function contrastRatio(hexA, hexB) {
    function lum(hex) {
      var value = String(hex).replace("#", "");
      var rgb = [0, 2, 4].map(function (index) {
        var channel = parseInt(value.slice(index, index + 2), 16) / 255;
        return channel <= 0.03928 ? channel / 12.92 : Math.pow((channel + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
    }
    var a = lum(hexA);
    var b = lum(hexB);
    var light = Math.max(a, b);
    var dark = Math.min(a, b);
    return (light + 0.05) / (dark + 0.05);
  }

  function renderDesign() {
    setTitle("Design System");
    var swatches = [
      { name: "Deep space", hex: "#0B1220", role: "Nền chính, màn đấu Boss", on: "#E2E8F0" },
      { name: "Surface", hex: "#111C33", role: "Panel tối, thanh điều hướng", on: "#E2E8F0" },
      { name: "Surface raised", hex: "#16233F", role: "Thẻ nổi, tooltip", on: "#E2E8F0" },
      { name: "Lesson card", hex: "#F0F7FF", role: "Mặt thẻ học, nền chữ tối", on: "#0F172A" },
      { name: "Ink", hex: "#0F172A", role: "Chữ trên nền sáng", on: "#F0F7FF" },
      { name: "Primary cyan", hex: "#06B6D4", role: "Hành động chính, liên kết", on: "#0B1220" },
      { name: "Star yellow", hex: "#FBBF24", role: "Sao, XP, phần thưởng", on: "#0B1220" },
      { name: "Rocket orange", hex: "#F97316", role: "Động từ, nhấn phụ", on: "#0B1220" },
      { name: "Success", hex: "#22C55E", role: "Đúng, đã nhớ", on: "#0B1220" },
      { name: "Gentle rose", hex: "#FB7185", role: "Sai nhẹ nhàng, không gắt", on: "#0B1220" },
      { name: "Muted", hex: "#94A3B8", role: "Chữ phụ trên nền tối", on: "#0B1220" }
    ];
    var swatchHtml = swatches.map(function (swatch) {
      var ratio = contrastRatio(swatch.hex, swatch.on);
      var low = ratio < 3;
      return '<div class="swatch"><div class="swatch__color" style="background:' + swatch.hex + '"></div>' +
        '<div class="swatch__name">' + esc(swatch.name) + "</div>" +
        '<div class="swatch__role">' + esc(swatch.role) + "</div>" +
        '<div class="swatch__hex">' + esc(swatch.hex) + "</div>" +
        '<div class="swatch__contrast' + (low ? " is-low" : "") + '">Tương phản với ' + esc(swatch.on) + ": <b>" + ratio.toFixed(1) + ":1</b></div></div>";
    }).join("");

    setView(
      '<section class="design-hero"><div class="eyebrow">M1 · Design System</div>' +
      '<h1 class="design-hero__title">Space Explorer</h1>' +
      '<p class="design-hero__sub">Ngôn ngữ thiết kế cho học sinh lớp 3–5: nền vũ trụ dịu mắt, thẻ học sáng rõ, vùng chạm lớn và phản hồi tích cực. Mọi token dưới đây đang được dùng thật trong prototype.</p>' +
      '<div class="hero__badges"><span class="chip chip--cyan">WCAG AA cho chữ</span><span class="chip chip--star">Touch ≥ 48px</span><span class="chip chip--green">Không emoji chrome</span><span class="chip">Không CDN</span></div></section>' +

      '<section class="design-section"><h2 class="design-section__title">Bảng màu</h2>' +
      '<p class="design-section__sub">Tỷ lệ tương phản tính tự động bằng công thức WCAG. Nền tối dùng chữ sáng, thẻ học dùng chữ mực.</p>' +
      '<div class="swatches">' + swatchHtml + "</div></section>" +

      '<section class="design-section"><h2 class="design-section__title">Kiểu chữ</h2>' +
      '<p class="design-section__sub">Font hệ thống bo tròn, không tải từ mạng. Cỡ chữ thân bài ≥ 18px, từ vựng ≥ 28px.</p>' +
      '<div class="panel--light"><div class="type-scale">' +
      '<div class="type-row"><span class="type-meta">Hero · 48–64px</span><span class="type-sample" style="font-size:clamp(34px,5vw,48px);font-weight:900">Vũ trụ Khám phá</span></div>' +
      '<div class="type-row"><span class="type-meta">H1 · 32–42px</span><span class="type-sample" style="font-size:clamp(28px,4vw,34px);font-weight:900">Unit 4: Food</span></div>' +
      '<div class="type-row"><span class="type-meta">H2 · 24–30px</span><span class="type-sample" style="font-size:26px;font-weight:850">Chọn hoạt động</span></div>' +
      '<div class="type-row"><span class="type-meta">Thân bài · 18–20px</span><span class="type-sample" style="font-size:19px">Chạm vào thẻ để nghe phát âm và xem nghĩa tiếng Việt.</span></div>' +
      '<div class="type-row"><span class="type-meta">Từ vựng · 34–46px</span><span class="type-sample" style="font-size:38px;font-weight:900">cocoa butter</span></div>' +
      '<div class="type-row"><span class="type-meta">Nhãn · 14–16px</span><span class="type-sample" style="font-size:15px;font-weight:800">TRANG 1 · TỪ PDF</span></div>' +
      "</div></div></section>" +

      '<section class="design-section"><h2 class="design-section__title">Nút & trạng thái</h2>' +
      '<p class="design-section__sub">Nút chính cao 52px; nút phụ và icon tối thiểu 48px. Sai được phản hồi bằng rung nhẹ và gợi ý, không chớp đỏ.</p>' +
      '<div class="panel--light"><div class="demo-grid"><div><div class="btn-row">' +
      '<button class="btn btn--primary" type="button">' + icon("play") + "Bắt đầu</button>" +
      '<button class="btn btn--success" type="button">' + icon("check") + "Đã nhớ</button>" +
      '<button class="btn btn--outline" type="button">' + icon("refresh") + "Cần ôn</button>" +
      '</div><div class="surface" style="padding:16px;border-radius:16px;margin-top:12px"><div class="btn-row">' +
      '<button class="btn btn--ghost" type="button">' + icon("arrow-left") + "Quay lại (trên nền tối)</button>" +
      '</div></div></div><div class="state-row">' +
      '<span class="state-pill state-pill--default">Mặc định</span>' +
      '<span class="state-pill state-pill--active">Đang chọn</span>' +
      '<span class="state-pill state-pill--ok">' + icon("check") + "Đúng</span>" +
      '<span class="state-pill state-pill--wrong">' + icon("refresh") + "Thử lại</span>" +
      '<span class="state-pill state-pill--focus">Focus</span>' +
      '<span class="state-pill state-pill--disabled">Tạm khóa</span>' +
      "</div></div></div></section>" +

      '<section class="design-section"><h2 class="design-section__title">Token kỹ thuật</h2>' +
      '<p class="design-section__sub">Tất cả token nằm trong :root của app.css, không phụ thuộc thư viện ngoài.</p>' +
      '<div class="panel--light"><table class="token-table"><caption>Design tokens · Space Explorer</caption>' +
      "<thead><tr><th>Token</th><th>Giá trị</th><th>Vai trò</th></tr></thead><tbody>" +
      "<tr><td>--tap</td><td><code>48px</code></td><td>Vùng chạm tối thiểu cho mọi nút</td></tr>" +
      "<tr><td>--radius-xl</td><td><code>30px</code></td><td>Thẻ học, flashcard</td></tr>" +
      "<tr><td>--gap</td><td><code>12px</code></td><td>Khoảng cách giữa các vùng chạm</td></tr>" +
      "<tr><td>--font-rounded</td><td><code>ui-rounded, SF Pro Rounded…</code></td><td>Font hệ thống, không tải mạng</td></tr>" +
      "<tr><td>--ease-spring</td><td><code>cubic-bezier(.34,1.56,.64,1)</code></td><td>Phản hồi nảy khi đúng</td></tr>" +
      "<tr><td>--shadow-card</td><td><code>0 22px 50px -24px …</code></td><td>Độ nổi thẻ trên nền vũ trụ</td></tr>" +
      "</tbody></table></div></section>" +

      '<section class="design-section"><h2 class="design-section__title">Quy tắc thiết kế</h2>' +
      '<div class="panel--light"><ul class="rule-list">' +
      "<li>" + icon("check") + "<span><strong>Touch-first:</strong> mọi tác vụ học và quiz đều chạm/kéo-thả; không bắt gõ bàn phím.</span></li>" +
      "<li>" + icon("check") + "<span><strong>Vùng chạm ≥ 48px, cách nhau ≥ 12px</strong> để tránh chạm nhầm trên iPad.</span></li>" +
      "<li>" + icon("check") + "<span><strong>Phản hồi tích cực:</strong> đúng thì nảy + confetti nhẹ; sai thì rung nhẹ + gợi ý, không âm thanh chói.</span></li>" +
      "<li>" + icon("check") + "<span><strong>Chuyển động có kiểm soát:</strong> chỉ transform/opacity, tôn trọng prefers-reduced-motion, mục tiêu 60fps.</span></li>" +
      "<li>" + icon("check") + "<span><strong>Tương phản:</strong> chữ trên nền đạt tối thiểu 4.5:1; màu không phải tín hiệu duy nhất (luôn kèm icon/chữ).</span></li>" +
      "<li>" + icon("check") + "<span><strong>Riêng tư:</strong> không tracker, không gọi mạng ngoài; tiến độ chỉ nằm trong localStorage của thiết bị.</span></li>" +
      "</ul></div></section>" +

      '<section class="design-section"><h2 class="design-section__title">Tiến độ trên thiết bị</h2>' +
      '<p class="design-section__sub">Prototype lưu XP, Sao, chuỗi ngày và trạng thái từ vựng trong localStorage. Xóa dữ liệu chỉ ảnh hưởng thiết bị này.</p>' +
      '<div class="panel--light"><div class="progress-summary">' +
      '<span class="summary-chip">' + icon("star") + "Sao <b>" + progress.stars + "</b></span>" +
      '<span class="summary-chip">' + icon("bolt") + "XP <b>" + progress.xp + "</b></span>" +
      '<span class="summary-chip">' + icon("flame") + "Chuỗi <b>" + progress.streak + " ngày</b></span>" +
      '<span class="summary-chip">' + icon("book") + "Bài <b>" + MODEL.lessons.length + "</b></span></div>" +
      '<div class="reset-zone"><button class="btn btn--danger" id="reset-progress" type="button">' + icon("refresh") + "Đặt lại tiến độ</button>" +
      '<span class="dev-note">Chỉ dùng khi muốn thử lại từ đầu. Hành động này không thể hoàn tác.</span></div></div></section>' +

      '<div class="hint-card">' + icon("info") +
      "<div><strong>Phạm vi M1:</strong> prototype này kiểm chứng token, component, luồng chạm và Lesson JSON Contract. Bản đầy đủ 5 mini-game, Mistake Bank, Spaced Repetition và Góc Phụ Huynh thuộc M3–M4.</div></div>"
    );

    $("#reset-progress").addEventListener("click", function () {
      var sure = window.confirm("Đặt lại toàn bộ XP, Sao và tiến độ từ vựng trên thiết bị này?");
      if (!sure) return;
      progress = defaultProgress();
      saveProgress();
      renderDesign();
      toast("Đã đặt lại tiến độ.");
    });
    announce("Trang Design System.");
  }

  /* ---------------- routing ---------------- */

  function parseHash() {
    var raw = window.location.hash.replace(/^#\/?/, "");
    var parts = raw.split("?")[0].split("/").filter(Boolean);
    return parts;
  }

  function notFound(message) {
    setView('<div class="card empty-state">' + icon("compass", "icon--lg") +
      '<h2 class="empty-state__title">Không tìm thấy trang</h2>' +
      "<p>" + esc(message || "Đường dẫn này chưa có trong prototype M1.") + "</p>" +
      '<a class="btn btn--primary" href="#/home">Về trang chủ</a></div>');
    announce("Không tìm thấy trang.");
  }

  function updateNav(route) {
    $$(".topnav__link").forEach(function (link) {
      if (link.getAttribute("data-nav") === route) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    });
  }

  function route() {
    cleanup();
    var parts = parseHash();
    var path = parts[0] || "home";

    if (path === "design") {
      updateNav("design");
      renderDesign();
      return;
    }
    if (path === "exams") {
      updateNav("exams");
      setTitle("Kiểm tra tổng hợp");
      if (!MODEL.examsLoaded) {
        setView('<div class="loading"><span class="loading__dot"></span>Đang tải kho đề kiểm tra…</div>');
        loadExamsData().then(function () {
          currentRoute = null;
          route();
        });
        return;
      }
      if (window.SET_EXAM) {
        window.SET_EXAM.renderHub(MODEL.exams, progress, {
          esc: esc,
          icon: icon,
          subjectMeta: SUBJECT_META,
          setView: function (html) { setView(html); return view; }
        });
      } else {
        notFound("Module Kiểm tra chưa tải.");
      }
      return;
    }
    if (path === "exam") {
      updateNav("exams");
      if (!MODEL.examsLoaded) {
        setView('<div class="loading"><span class="loading__dot"></span>Đang tải bài kiểm tra…</div>');
        loadExamsData().then(function () {
          currentRoute = null;
          route();
        });
        return;
      }
      var examObj = examById(parts[1]);
      if (!examObj) return notFound("Không tìm thấy bài kiểm tra này.");
      setTitle("Kiểm tra · " + examObj.title);
      if (window.SET_EXAM) {
        window.SET_EXAM.renderRunner(examObj, progress, {
          esc: esc,
          icon: icon,
          toast: toast,
          confetti: burstConfetti,
          award: award,
          onCleanup: onCleanup,
          subjectMeta: SUBJECT_META,
          tts: TTS,
          stt: STT,
          mathHelpers: window.SET_MATH || null,
          setView: function (html) { setView(html); return view; },
          saveExamResult: function (record) {
            if (!Array.isArray(progress.examHistory)) progress.examHistory = [];
            progress.examHistory.push(record);
            if (progress.examHistory.length > 50) progress.examHistory = progress.examHistory.slice(-50);
            saveProgress();
          },
          recordMistakeByLesson: function (lid, item) {
            var targetLesson = lessonById(lid) || { id: lid || examObj.covered_lessons[0], subject: examObj.subject };
            recordMistake(targetLesson, item);
          }
        });
      } else {
        notFound("Module Kiểm tra chưa tải.");
      }
      return;
    }
    if (path === "assessment") {
      updateNav("assessment");
      setTitle("Đánh giá năng lực");
      var missingSubjects = SUBJECT_ORDER.filter(function (s) { return !MODEL.loaded[s]; });
      if (missingSubjects.length || !MODEL.examsLoaded) {
        setView('<div class="loading"><span class="loading__dot"></span>Đang tổng hợp dữ liệu đánh giá 6 môn…</div>');
        Promise.all(missingSubjects.map(loadSubjectData).concat([loadExamsData()])).then(function () {
          currentRoute = null;
          route();
        });
        return;
      }
      if (window.SET_ASSESSMENT) {
        window.SET_ASSESSMENT.render(MODEL.lessons, MODEL.exams, progress, {
          esc: esc,
          icon: icon,
          toast: toast,
          subjectMeta: SUBJECT_META,
          setView: function (html) { setView(html); return view; }
        });
      } else {
        notFound("Module Đánh giá chưa tải.");
      }
      return;
    }
    if (path === "rewards") {
      updateNav("rewards");
      renderRewards();
      return;
    }
    if (path === "parent") {
      updateNav("parent");
      renderParent();
      return;
    }
    if (path === "import") {
      handleSharedImport();
      return;
    }
    if (path === "pair") {
      handleDevicePair();
      return;
    }
    if (path === "lesson") {
      var lesson = lessonById(parts[1]);
      if (!lesson && (!MODEL.loaded.science || !MODEL.loaded.math)) {
        setView('<div class="loading"><span class="loading__dot"></span>Đang tải bài học…</div>');
        Promise.all([loadSubjectData("science"), loadSubjectData("math")]).then(function () {
          currentRoute = null;
          route();
        });
        return;
      }
      if (!lesson) return notFound("Bài học này không có trong kho.");
      progress.activeSubject = lesson.subject || "english";
      progress.lastLesson = lesson.id;
      saveProgress();
      var moduleName = parts[2] || "hub";
      var subjectApi = {
        esc: esc,
        icon: icon,
        toast: toast,
        confetti: burstConfetti,
        speak: TTS.speak,
        award: award,
        recordMistake: function (item) { recordMistake(lesson, item); },
        unlockSticker: function (stickerId) {
          if (stickerId && !progress.stickers[stickerId]) {
            progress.stickers[stickerId] = { id: stickerId, label: STICKER_LABELS[stickerId] || "Sticker mới", lessonId: lesson.id, date: todayKey() };
            saveProgress();
            return true;
          }
          return false;
        },
        bilingual: function () { return Boolean(progress.bilingual); },
        toggleBilingual: function () { progress.bilingual = !progress.bilingual; saveProgress(); return progress.bilingual; },
        markProgress: function (sectionKey, itemId, totalCount) { markSectionProgress(lesson.id, sectionKey, itemId, totalCount); },
        tabsHtml: function (activeKey) { return lessonTabs(lesson, activeKey); },
        headerHtml: moduleHeader,
        mountTo: function (html) { setView(html); return view; }
      };

      if (moduleName === "vocab") {
        ui.vocabIndex = 0;
        renderVocab(lesson);
      } else if (moduleName === "grammar") renderGrammar(lesson);
      else if (moduleName === "read") {
        ui.readIndex = 0;
        renderRead(lesson);
      } else if (moduleName === "comprehension") {
        ui.readIndex = 0;
        renderComprehension(lesson);
      } else if (moduleName === "quiz") renderQuiz(lesson);
      else if (moduleName === "games") renderGamesHub(lesson);
      else if (moduleName === "review") renderReview(lesson);
      else if (moduleName === "science-concepts" || moduleName === "science-sort" || moduleName === "science-seq") {
        if (window.SET_SCIENCE) window.SET_SCIENCE.render(moduleName, lesson, subjectApi);
        else notFound("Module Khoa học chưa tải.");
      } else if (moduleName === "math-theory" || moduleName === "math-examples" || moduleName === "math-practice" || moduleName === "math-word") {
        if (window.SET_MATH) window.SET_MATH.render(moduleName, lesson, subjectApi);
        else notFound("Module Toán học chưa tải.");
      } else if (moduleName === "hub") renderLessonHub(lesson);
      else return notFound("Phần học này chưa có.");
      return;
    }
    if (path === "home" || parts.length === 0) {
      updateNav("home");
      renderHome();
      return;
    }
    notFound();
  }

  function onRouteChange() {
    var hash = window.location.hash || "#/home";
    if (hash === currentRoute) return;
    currentRoute = hash;
    if (!MODEL.lessons.length) {
      if (MODEL.source === "loading") {
        setView('<div class="loading"><span class="loading__dot"></span>Đang tải kho bài học…</div>');
        return;
      }
    }
    route();
    window.scrollTo({ top: 0, behavior: "instant" in window ? "instant" : "auto" });
    if (view) view.focus({ preventScroll: true });
  }

  /* ---------------- quick navigation drawer ---------------- */

  var qnavEl = document.getElementById("quick-nav-drawer");
  var qnavSubject = null;
  var qnavExpanded = {};

  function closeQuickNav() {
    if (!qnavEl) return;
    qnavEl.hidden = true;
    document.body.style.overflow = "";
    var btn = document.getElementById("open-quick-nav");
    if (btn) {
      btn.setAttribute("aria-expanded", "false");
      btn.focus({ preventScroll: true });
    }
  }

  function renderQuickNav() {
    if (!qnavEl) return;
    var parts = parseHash();
    var currentLessonId = parts[0] === "lesson" ? parts[1] : null;
    var currentSection = parts[0] === "lesson" ? (parts[2] || "hub") : null;
    var curLesson = currentLessonId ? lessonById(currentLessonId) : null;
    if (!qnavSubject) qnavSubject = (curLesson && curLesson.subject) || progress.activeSubject || "english";
    if (curLesson && curLesson.subject === qnavSubject && qnavExpanded[curLesson.id] === undefined) {
      qnavExpanded[curLesson.id] = true;
    }

    var list = subjectLessons(qnavSubject);
    var subjBtns = SUBJECT_ORDER.map(function (key) {
      var m = SUBJECT_META[key];
      var active = key === qnavSubject;
      return '<button class="qnav__subject-btn' + (active ? " is-active" : "") + '" type="button" data-qnav-subj="' + key + '">' +
        icon(m.icon) + "<span>" + esc(m.title) + "</span></button>";
    }).join("");

    var unitsHtml = !MODEL.loaded[qnavSubject]
      ? '<div class="loading"><span class="loading__dot"></span>Đang tải ' + esc(SUBJECT_META[qnavSubject].title) + "…</div>"
      : (!list.length
        ? '<p style="color:#94a3b8;padding:12px">Chưa có bài học trong môn này.</p>'
        : list.map(function (lesson) {
          var lStat = getLessonStatus(lesson);
          var isCur = lesson.id === currentLessonId;
          var expanded = qnavExpanded[lesson.id] !== undefined ? qnavExpanded[lesson.id] : (isCur || list.length <= 4);
          var sections = getLessonSections(lesson).filter(function (s) { return s.key !== "quiz"; });
          var secHtml = expanded
            ? '<div class="qnav__sections">' +
              '<a class="qnav__sec-link' + (isCur && currentSection === "hub" ? " is-active" : "") + '" href="#/lesson/' + encodeURIComponent(lesson.id) + '" data-qnav-go>' +
              '<span class="qnav__sec-left">' + icon("compass") + '<span>Tổng quan chương</span></span><span class="qnav__sec-right">Bắt đầu</span></a>' +
              sections.map(function (s) {
                var st = getSectionStatus(lesson, s.key, s.total);
                var activeSec = isCur && currentSection === s.key;
                return '<a class="qnav__sec-link' + (activeSec ? " is-active" : "") + '" href="#/lesson/' + encodeURIComponent(lesson.id) + "/" + s.key + '" data-qnav-go>' +
                  '<span class="qnav__sec-left">' + tabDotHtml(st) + icon(s.icon) + "<span>" + esc(s.shortLabel) + "</span></span>" +
                  '<span class="qnav__sec-right">' + esc(s.meta) + " · " + esc(st.label) + "</span></a>";
              }).join("") + "</div>"
            : "";
          return '<div class="qnav__unit' + (isCur ? " is-current" : "") + '">' +
            '<button class="qnav__unit-head" type="button" data-qnav-toggle="' + esc(lesson.id) + '" aria-expanded="' + Boolean(expanded) + '">' +
            '<div><div class="qnav__unit-kicker">' + esc(lesson.unit || SUBJECT_META[lesson.subject].title) + '</div><div class="qnav__unit-title">' + esc(lesson.title) + "</div></div>" +
            statusPillHtml(lStat) + "</button>" + secHtml + "</div>";
        }).join(""));

    qnavEl.innerHTML =
      '<div class="qnav__panel" role="dialog" aria-modal="true" aria-label="Menu truy cập nhanh">' +
      '<div class="qnav__head"><div><div style="font-size:12px;color:#38bdf8;font-weight:800;text-transform:uppercase">Truy cập nhanh</div><div class="qnav__title">Môn học · Chương · Phần</div></div>' +
      '<button class="btn btn--ghost btn--icon" type="button" id="qnav-close" aria-label="Đóng mục lục">' + icon("x") + "</button></div>" +
      '<div class="qnav__subjects" role="tablist">' + subjBtns + "</div>" +
      '<div class="qnav__list">' +
      '<div style="display:flex;gap:8px;margin-bottom:10px;flex:0 0 auto">' +
      '<a class="btn btn--outline btn--sm" style="flex:1" href="#/exams" data-qnav-go>' + icon("clipboard") + "Kiểm tra</a>" +
      '<a class="btn btn--outline btn--sm" style="flex:1" href="#/assessment" data-qnav-go>' + icon("chart") + "Đánh giá</a>" +
      "</div>" +
      unitsHtml + "</div></div>";

    var closeBtn = qnavEl.querySelector("#qnav-close");
    if (closeBtn) closeBtn.addEventListener("click", closeQuickNav);
    qnavEl.querySelectorAll("[data-qnav-subj]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        qnavSubject = btn.getAttribute("data-qnav-subj");
        if (!MODEL.loaded[qnavSubject]) {
          renderQuickNav();
          loadSubjectData(qnavSubject).then(renderQuickNav);
        } else {
          renderQuickNav();
        }
      });
    });
    qnavEl.querySelectorAll("[data-qnav-toggle]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var id = btn.getAttribute("data-qnav-toggle");
        qnavExpanded[id] = !(qnavExpanded[id] !== undefined ? qnavExpanded[id] : (id === currentLessonId || list.length <= 4));
        renderQuickNav();
      });
    });
    qnavEl.querySelectorAll("[data-qnav-go]").forEach(function (a) {
      a.addEventListener("click", function () {
        qnavEl.hidden = true;
        document.body.style.overflow = "";
        var openBtn = document.getElementById("open-quick-nav");
        if (openBtn) openBtn.setAttribute("aria-expanded", "false");
      });
    });
  }

  function openQuickNav() {
    if (!qnavEl) return;
    qnavSubject = null;
    qnavEl.hidden = false;
    document.body.style.overflow = "hidden";
    var btn = document.getElementById("open-quick-nav");
    if (btn) btn.setAttribute("aria-expanded", "true");
    renderQuickNav();
  }

  /* ---------------- init ---------------- */

  function registerServiceWorker() {
    if (!("serviceWorker" in navigator)) return;
    if (!/^https?:$/.test(window.location.protocol)) return;
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("sw.js").catch(function () {
        /* offline caching is an enhancement, not a requirement */
      });
    });
  }

  function init() {
    if (!view) return;
    setupPracticeApi();
    window.addEventListener("hashchange", onRouteChange);
    window.addEventListener("resize", hideWordTip);
    window.addEventListener("scroll", hideWordTip, { passive: true });
    var qBtn = document.getElementById("open-quick-nav");
    if (qBtn) qBtn.addEventListener("click", openQuickNav);
    if (qnavEl) {
      qnavEl.addEventListener("click", function (event) {
        if (event.target === qnavEl) closeQuickNav();
      });
    }
    window.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && qnavEl && !qnavEl.hidden) closeQuickNav();
    });

    if (!window.location.hash) window.location.hash = "#/home";

    loadData().then(function () {
      if (!MODEL.lessons.length) {
        setView('<div class="card empty-state">' + icon("compass", "icon--lg") +
          '<h2 class="empty-state__title">Chưa tải được bài học</h2>' +
          "<p>Hãy mở ứng dụng qua HTTP(S) hoặc kiểm tra tệp assets/data/lessons.json.</p>" +
          '<button class="btn btn--primary" id="retry-data" type="button">Thử lại</button></div>');
        var retry = document.getElementById("retry-data");
        if (retry) retry.addEventListener("click", function () { window.location.reload(); });
        return;
      }
      currentRoute = null;
      onRouteChange();
      updateSyncFooter();
      runCloudSync(false);
    });

    var lastVisSync = 0;
    window.addEventListener("online", function () { runCloudSync(false); });
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "visible" && Date.now() - lastVisSync > 30000) {
        lastVisSync = Date.now();
        runCloudSync(false);
      }
    });

    registerServiceWorker();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
