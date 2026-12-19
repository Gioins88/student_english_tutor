/* Space Explorer · Assessment & Adaptive Study Advisor Engine
   Synthesizes Lesson Progress + SRS Mistakes/Retention + Exam History.
   UMD: window.SET_ASSESSMENT in browser, module.exports in Node. */
(function (root, factory) {
  var lib = factory(root);
  if (typeof module === "object" && module.exports) module.exports = lib;
  if (root) root.SET_ASSESSMENT = lib;
})(typeof window !== "undefined" ? window : null, function (root) {
  "use strict";

  var SRS = (root && root.SET_SRS) || (typeof require === "function" ? require("./srs.js") : null);

  var SUBJECT_SKILLS = {
    english: [
      { id: "vocabulary", label_vi: "Từ vựng", section: "vocab" },
      { id: "grammar", label_vi: "Ngữ pháp", section: "grammar" },
      { id: "reading", label_vi: "Đọc hiểu", section: "comprehension" },
      { id: "listening", label_vi: "Nghe hiểu", section: "games" },
      { id: "writing", label_vi: "Viết chính tả", section: "games" },
      { id: "speaking", label_vi: "Nói & Phát âm", section: "read" }
    ],
    science: [
      { id: "concept", label_vi: "Khái niệm cốt lõi", section: "science-concepts" },
      { id: "classification", label_vi: "Phân loại", section: "science-sort" },
      { id: "sequencing", label_vi: "Trình tự & Chu trình", section: "science-seq" },
      { id: "reasoning", label_vi: "Suy luận thí nghiệm", section: "comprehension" }
    ],
    math: [
      { id: "theory", label_vi: "Lý thuyết & Quy tắc", section: "math-theory" },
      { id: "computation", label_vi: "Tính toán", section: "math-practice" },
      { id: "geometry", label_vi: "Hình học & Góc", section: "math-practice" },
      { id: "word_problem", label_vi: "Toán có lời văn", section: "math-word" }
    ]
  };

  var SECTION_TO_SKILL = {
    english: { vocab: "vocabulary", grammar: "grammar", comprehension: "reading", read: "speaking" },
    science: { "science-concepts": "concept", "science-sort": "classification", "science-seq": "sequencing", comprehension: "reasoning" },
    math: { "math-theory": "theory", "math-examples": "theory", "math-practice": "computation", "math-word": "word_problem" }
  };

  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  function tierFor(score) {
    if (score === null || score === undefined) return { id: "unassessed", label_vi: "Chưa có dữ liệu" };
    if (score >= 85) return { id: "strong", label_vi: "Vững vàng" };
    if (score >= 65) return { id: "developing", label_vi: "Khá tốt" };
    return { id: "weak", label_vi: "Cần củng cố" };
  }

  function subjectKind(subject) {
    if (subject === "science" || subject === "tn_cn_bgd") return "science";
    if (subject === "math" || subject === "toan_bgd") return "math";
    return "english";
  }

  function mapRecordSkill(subject, rawSkill, lessonId) {
    var sk = String(rawSkill || "").toLowerCase();
    var kind = subjectKind(subject);
    if (kind === "english") {
      if (sk === "vocab" || sk === "vocabulary") return "vocabulary";
      if (sk === "grammar") return "grammar";
      if (sk === "reading" || sk === "comprehension") return "reading";
      if (sk === "listening") return "listening";
      if (sk === "writing" || sk === "typing") return "writing";
      if (sk === "speaking" || sk === "voice") return "speaking";
      return "grammar";
    }
    if (kind === "science") {
      if (sk === "concept" || sk === "science-concepts") return "concept";
      if (sk === "classification" || sk === "science-sort") return "classification";
      if (sk === "sequencing" || sk === "science-seq") return "sequencing";
      if (sk === "reasoning" || sk === "reading" || sk === "comprehension") return "reasoning";
      return "concept";
    }
    if (kind === "math") {
      if (sk === "theory" || sk === "math-theory") return "theory";
      if (sk === "geometry" || /symmetry|angles|geometry/.test(String(lessonId || ""))) return "geometry";
      if (sk === "word_problem" || sk === "math-word") return "word_problem";
      if (sk === "computation" || sk === "math-practice") return "computation";
      return "computation";
    }
    return sk;
  }

  function evaluateSubject(subject, allLessons, allExams, progress, now) {
    now = now || Date.now();
    progress = progress || {};
    var lessons = (allLessons || []).filter(function (l) { return (l.subject || "english") === subject; });
    var lessonMap = {};
    lessons.forEach(function (l) { lessonMap[l.id || l.lesson_id] = l; });
    var lessonIds = Object.keys(lessonMap);

    var sections = progress.sections || {};
    var mistakes = progress.mistakes || {};
    var examHistory = (Array.isArray(progress.examHistory) ? progress.examHistory : []).filter(function (e) {
      return e && e.subject === subject;
    }).slice().sort(function (a, b) {
      return (a.completedAt || 0) - (b.completedAt || 0);
    });

    // 1. Lesson completion across sections
    var sectionSkillBuckets = {};
    var touchedLessonSet = {};
    var completedSectionsCount = 0;
    var touchedSectionsCount = 0;

    Object.keys(sections).forEach(function (secKey) {
      var colonIdx = secKey.indexOf(":");
      if (colonIdx === -1) return;
      var lid = secKey.slice(0, colonIdx);
      var secName = secKey.slice(colonIdx + 1);
      if (!lessonMap[lid]) return;

      var rec = sections[secKey];
      if (!rec || !rec.done) return;
      touchedLessonSet[lid] = true;
      touchedSectionsCount += 1;
      if (rec.completed) completedSectionsCount += 1;

      var mappedSkill = (SECTION_TO_SKILL[subjectKind(subject)] || {})[secName];
      if (subjectKind(subject) === "math" && secName === "math-practice" && /symmetry|angles|geometry/.test(lid)) {
        mappedSkill = "geometry";
      }
      if (!mappedSkill) return;

      var ratio = rec.total > 0 ? clamp(rec.done / rec.total, 0, 1) : 0;
      if (!sectionSkillBuckets[mappedSkill]) sectionSkillBuckets[mappedSkill] = [];
      sectionSkillBuckets[mappedSkill].push({ lessonId: lid, ratio: ratio, done: rec.done, total: rec.total });
    });

    var lessonCompletionPct = lessons.length > 0
      ? Math.round((Object.keys(touchedLessonSet).length / lessons.length) * 100)
      : 0;

    // 2. SRS mistakes & recall per lesson and skill
    var srsBySkill = {};
    var srsByLesson = {};
    var dueMistakesCount = 0;
    var recallSum = 0;
    var mistakeRecordsCount = 0;

    Object.keys(mistakes).forEach(function (mKey) {
      var rec = mistakes[mKey];
      if (!rec) return;
      var recSubj = rec.subject || (lessonMap[rec.lessonId] && lessonMap[rec.lessonId].subject) || "english";
      if (recSubj !== subject) return;

      mistakeRecordsCount += 1;
      var recall = SRS ? SRS.recallProbability(rec, now) : 0.5;
      var isDue = SRS ? SRS.isDue(rec, now) : (rec.wrongCount > (rec.reviewCount || 0));
      if (isDue) dueMistakesCount += 1;
      recallSum += recall;

      var mappedSk = mapRecordSkill(subject, rec.skill, rec.lessonId);
      if (!srsBySkill[mappedSk]) srsBySkill[mappedSk] = { wrongSum: 0, dueCount: 0, recallSum: 0, count: 0 };
      srsBySkill[mappedSk].wrongSum += Number(rec.wrongCount || 1);
      if (isDue) srsBySkill[mappedSk].dueCount += 1;
      srsBySkill[mappedSk].recallSum += recall;
      srsBySkill[mappedSk].count += 1;

      if (rec.lessonId) {
        if (!srsByLesson[rec.lessonId]) srsByLesson[rec.lessonId] = { due: 0, total: 0, wrongSum: 0 };
        srsByLesson[rec.lessonId].total += 1;
        srsByLesson[rec.lessonId].wrongSum += Number(rec.wrongCount || 1);
        if (isDue) srsByLesson[rec.lessonId].due += 1;
      }
    });

    var avgRecallPct = mistakeRecordsCount > 0 ? Math.round((recallSum / mistakeRecordsCount) * 100) : null;

    // 3. Exam history metrics
    var examCount = examHistory.length;
    var latestExam = examCount ? examHistory[examCount - 1] : null;
    var bestExamPct = examCount ? Math.max.apply(null, examHistory.map(function (e) { return Number(e.scorePct || 0); })) : null;
    var latestScorePct = latestExam ? Number(latestExam.scorePct || 0) : null;
    var trend = "insufficient";
    if (examCount >= 2) {
      var prev = Number(examHistory[examCount - 2].scorePct || 0);
      var diff = latestScorePct - prev;
      trend = diff >= 5 ? "improving" : diff <= -5 ? "declining" : "stable";
    }

    var examSkillStats = {};
    examHistory.forEach(function (att, idx) {
      var weight = Math.pow(1.4, idx);
      var bs = att.bySkill || {};
      Object.keys(bs).forEach(function (sk) {
        var b = bs[sk];
        if (!b || !b.total || b.pct === null || b.pct === undefined) return;
        if (!examSkillStats[sk]) examSkillStats[sk] = { weightedSum: 0, weightTotal: 0, attempts: 0, latestPct: b.pct };
        examSkillStats[sk].weightedSum += b.pct * weight;
        examSkillStats[sk].weightTotal += weight;
        examSkillStats[sk].attempts += 1;
        examSkillStats[sk].latestPct = b.pct;
      });
    });

    // 4. Per-skill unified mastery
    var skillConfigs = SUBJECT_SKILLS[subjectKind(subject)] || [];
    var skills = skillConfigs.map(function (cfg) {
      var ex = examSkillStats[cfg.id];
      var secArr = sectionSkillBuckets[cfg.id] || [];
      var srs = srsBySkill[cfg.id];

      var examPct = ex && ex.weightTotal > 0 ? Math.round(ex.weightedSum / ex.weightTotal) : null;

      var practicePct = null;
      if (secArr.length > 0 || srs) {
        var basePractice = secArr.length > 0
          ? (secArr.reduce(function (acc, s) { return acc + s.ratio; }, 0) / secArr.length) * 100
          : 72; // SRS mistakes recorded via quiz/games without section progress
        if (srs && srs.count > 0) {
          var srsRecallAvg = (srs.recallSum / srs.count) * 100;
          var penalty = Math.min(35, srs.dueCount * 8);
          practicePct = Math.round(clamp(0.6 * basePractice + 0.4 * srsRecallAvg - penalty * 0.4, 15, 100));
        } else {
          practicePct = Math.round(clamp(basePractice, 0, 100));
        }
      }

      var masteryPct = null;
      var evidenceSource = "Chưa có dữ liệu";
      if (examPct !== null && practicePct !== null) {
        masteryPct = Math.round(0.65 * examPct + 0.35 * practicePct);
        evidenceSource = "Bài kiểm tra + Luyện tập";
      } else if (examPct !== null) {
        masteryPct = examPct;
        evidenceSource = "Bài kiểm tra";
      } else if (practicePct !== null) {
        masteryPct = practicePct;
        evidenceSource = "Luyện tập & SRS";
      }

      var tier = tierFor(masteryPct);
      return {
        id: cfg.id,
        label_vi: cfg.label_vi,
        defaultSection: cfg.section,
        masteryPct: masteryPct,
        examPct: examPct,
        practicePct: practicePct,
        dueMistakes: srs ? srs.dueCount : 0,
        tier: tier.id,
        tierLabel: tier.label_vi,
        evidenceSource: evidenceSource
      };
    });

    var assessedSkills = skills.filter(function (s) { return s.masteryPct !== null; });
    var overallPct = assessedSkills.length > 0
      ? Math.round(assessedSkills.reduce(function (a, s) { return a + s.masteryPct; }, 0) / assessedSkills.length)
      : null;

    var strongSkills = assessedSkills.filter(function (s) { return s.tier === "strong"; }).sort(function (a, b) { return b.masteryPct - a.masteryPct; });
    var weakSkills = assessedSkills.filter(function (s) { return s.tier === "weak"; }).sort(function (a, b) { return a.masteryPct - b.masteryPct; });
    var developingSkills = assessedSkills.filter(function (s) { return s.tier === "developing"; }).sort(function (a, b) { return a.masteryPct - b.masteryPct; });

    var practiceVsExamGap = (lessonCompletionPct >= 45 && examCount > 0 && latestScorePct < 70 && (lessonCompletionPct - latestScorePct) >= 15);

    // 5. Action Plan generation (strictly grounded in real lessons/exams)
    var actions = [];

    // A. Due SRS reviews by lesson
    var dueLessonList = Object.keys(srsByLesson).filter(function (lid) { return srsByLesson[lid].due > 0 && lessonMap[lid]; })
      .sort(function (a, b) { return srsByLesson[b].due - srsByLesson[a].due; });
    if (dueLessonList.length > 0) {
      var topDueLid = dueLessonList[0];
      var topLesson = lessonMap[topDueLid];
      actions.push({
        priority: 1,
        subject: subject,
        kind: "srs",
        title: "Ôn lại " + srsByLesson[topDueLid].due + " câu hay nhầm ở " + (topLesson.title || topDueLid),
        reason: "Đây là những câu con đã từng sai trong bài luyện tập hoặc bài kiểm tra và đã đến hạn nhắc lại (SRS).",
        href: "#/lesson/" + encodeURIComponent(topDueLid) + "/review",
        ctaLabel: "Vào Kho báu ôn tập"
      });
    }

    // B. Weak skills -> concrete lesson/section deep links
    weakSkills.slice(0, 2).forEach(function (sk) {
      // Find lesson from latest exam wrongLessonIds or fallback lesson matching skill
      var targetLid = (latestExam && Array.isArray(latestExam.wrongLessonIds) && latestExam.wrongLessonIds.find(function (id) { return lessonMap[id]; }))
        || (sk.id === "geometry" && lessonIds.find(function (id) { return /symmetry|angles/.test(id); }))
        || lessonIds[0];
      if (!targetLid) return;
      var lObj = lessonMap[targetLid];
      actions.push({
        priority: 2,
        subject: subject,
        kind: "skill",
        title: "Củng cố kỹ năng " + sk.label_vi + " (" + sk.masteryPct + "%)",
        reason: "Kỹ năng " + sk.label_vi + " đang dưới ngưỡng 65%. Gợi ý thực hành lại tại bài \"" + (lObj.title || targetLid) + "\".",
        href: "#/lesson/" + encodeURIComponent(targetLid) + "/" + encodeURIComponent(sk.defaultSection),
        ctaLabel: "Luyện " + sk.label_vi
      });
    });

    // C. Practice vs Exam gap advice
    if (practiceVsExamGap) {
      var subjectExams = (allExams || []).filter(function (ex) { return ex.subject === subject; });
      actions.push({
        priority: 2,
        subject: subject,
        kind: "exam_pacing",
        title: "Rèn tốc độ làm bài trong điều kiện tính giờ",
        reason: "Tỉ lệ mở bài học (" + lessonCompletionPct + "%) cao hơn điểm kiểm tra gần nhất (" + latestScorePct + "%). Cần làm bài không xem gợi ý để tăng độ chắc tay.",
        href: subjectExams[0] ? "#/exam/" + encodeURIComponent(subjectExams[0].exam_id) : "#/exams",
        ctaLabel: "Thi thử bấm giờ"
      });
    }

    // D. Unassessed by Exam yet
    if (examCount === 0) {
      var subjectEx = (allExams || []).filter(function (ex) { return ex.subject === subject; });
      if (subjectEx.length > 0) {
        actions.push({
          priority: 3,
          subject: subject,
          kind: "take_exam",
          title: "Thực hiện bài Kiểm tra Tổng hợp để đo đủ kỹ năng",
          reason: touchedLessonSet && Object.keys(touchedLessonSet).length > 0
            ? "Con đã học " + Object.keys(touchedLessonSet).length + "/" + lessons.length + " bài nhưng chưa làm bài kiểm tra chính thức nào."
            : "Chưa có dữ liệu kiểm tra môn này. Làm 1 bài kiểm tra giúp hệ thống đánh giá chính xác điểm mạnh và điểm yếu.",
          href: "#/exam/" + encodeURIComponent(subjectEx[0].exam_id),
          ctaLabel: "Vào phòng Kiểm tra"
        });
      }
    }

    // E. Developing skills or untouched lessons
    if (actions.length < 3 && developingSkills.length > 0) {
      var devSk = developingSkills[0];
      var devLid = (skTargetLesson(subject, devSk.id, lessonIds, lessonMap)) || lessonIds[0];
      if (devLid) {
        actions.push({
          priority: 4,
          subject: subject,
          kind: "boost",
          title: "Nâng mức kỹ năng " + devSk.label_vi + " từ Khá (" + devSk.masteryPct + "%) lên Vững vàng (85%+)",
          reason: "Chỉ cần thêm 1–2 lượt thực hành nữa là con sẽ đạt mức thành thạo cao ở kỹ năng này.",
          href: "#/lesson/" + encodeURIComponent(devLid) + "/" + encodeURIComponent(devSk.defaultSection),
          ctaLabel: "Nâng hạng ngay"
        });
      }
    }

    var untouchedLid = lessonIds.find(function (id) { return !touchedLessonSet[id]; });
    if (actions.length < 4 && untouchedLid) {
      actions.push({
        priority: 5,
        subject: subject,
        kind: "next_lesson",
        title: "Khám phá bài học tiếp theo: " + (lessonMap[untouchedLid].title || untouchedLid),
        reason: "Con đã chạm " + Object.keys(touchedLessonSet).length + "/" + lessons.length + " bài trong môn này.",
        href: "#/lesson/" + encodeURIComponent(untouchedLid),
        ctaLabel: "Mở bài học"
      });
    }

    // Narrative summary
    var narrative = [];
    if (assessedSkills.length === 0) {
      narrative.push("Chưa có dữ liệu học tập hoặc bài kiểm tra cho môn này.");
    } else {
      if (strongSkills.length) {
        narrative.push("Điểm mạnh nổi bật: " + strongSkills.map(function (s) { return s.label_vi + " (" + s.masteryPct + "%)"; }).join(", ") + ".");
      }
      if (weakSkills.length) {
        narrative.push("Vùng kiến thức cần ưu tiên củng cố: " + weakSkills.map(function (s) { return s.label_vi + " (" + s.masteryPct + "%)"; }).join(", ") + ".");
      } else if (developingSkills.length) {
        narrative.push("Không có kỹ năng yếu nghiêm trọng; có thể nâng cao thêm: " + developingSkills.map(function (s) { return s.label_vi + " (" + s.masteryPct + "%)"; }).join(", ") + ".");
      }
      if (practiceVsExamGap) {
        narrative.push("Lưu ý khoảng cách Luyện tập vs Kiểm tra: khi luyện tập tự do đạt khá, nhưng vào bài thi tính giờ kết quả thấp hơn (" + latestScorePct + "%).");
      }
      if (dueMistakesCount > 0) {
        narrative.push("Hiện có " + dueMistakesCount + " câu từng sai đã đến hạn ôn lại trong Kho báu (SRS).");
      }
    }

    return {
      subject: subject,
      totalLessons: lessons.length,
      touchedLessons: Object.keys(touchedLessonSet).length,
      lessonCompletionPct: lessonCompletionPct,
      touchedSectionsCount: touchedSectionsCount,
      completedSectionsCount: completedSectionsCount,
      examCount: examCount,
      latestScorePct: latestScorePct,
      bestExamPct: bestExamPct,
      trend: trend,
      examHistory: examHistory,
      dueMistakesCount: dueMistakesCount,
      avgRecallPct: avgRecallPct,
      overallPct: overallPct,
      overallTier: tierFor(overallPct),
      skills: skills,
      strongSkills: strongSkills,
      weakSkills: weakSkills,
      practiceVsExamGap: practiceVsExamGap,
      narrative: narrative,
      actions: actions.slice(0, 5)
    };
  }

  function skTargetLesson(subject, skillId, lessonIds, lessonMap) {
    if (subjectKind(subject) === "math" && skillId === "geometry") {
      return lessonIds.find(function (id) { return /symmetry|angles|geometry/.test(id); }) || lessonIds[0];
    }
    return lessonIds[0];
  }

  function computeAssessment(lessons, exams, progress, now) {
    now = now || Date.now();
    var subjects = ["english", "science", "math", "ta_bgd", "toan_bgd", "tn_cn_bgd"];
    var bySubject = {};
    var totalExams = 0;
    var totalStrong = 0;
    var totalDue = 0;
    var assessedScores = [];
    var allActions = [];

    subjects.forEach(function (subj) {
      var res = evaluateSubject(subj, lessons, exams, progress, now);
      bySubject[subj] = res;
      totalExams += res.examCount;
      totalStrong += res.strongSkills.length;
      totalDue += res.dueMistakesCount;
      if (res.overallPct !== null) assessedScores.push(res.overallPct);
      res.actions.forEach(function (a) { allActions.push(a); });
    });

    allActions.sort(function (a, b) { return a.priority - b.priority; });
    var readinessPct = assessedScores.length > 0
      ? Math.round(assessedScores.reduce(function (a, b) { return a + b; }, 0) / assessedScores.length)
      : null;

    return {
      generatedAt: now,
      readinessPct: readinessPct,
      readinessTier: tierFor(readinessPct),
      totalExams: totalExams,
      totalStrongSkills: totalStrong,
      totalDueMistakes: totalDue,
      bySubject: bySubject,
      topActions: allActions.slice(0, 6)
    };
  }

  /* ---------------- Browser UI: Assessment Dashboard ---------------- */

  function renderTrendSvg(examHistory) {
    if (!examHistory || examHistory.length < 2) {
      return '<p class="as-muted">Cần ít nhất 2 lần làm bài kiểm tra của môn này để vẽ biểu đồ tiến bộ.</p>';
    }
    var w = 480;
    var h = 150;
    var padX = 36;
    var padY = 22;
    var innerW = w - padX * 2;
    var innerH = h - padY * 2;
    var pts = examHistory.slice(-8);
    var coords = pts.map(function (att, idx) {
      var x = padX + (pts.length === 1 ? innerW / 2 : (idx / (pts.length - 1)) * innerW);
      var y = padY + innerH - (clamp(Number(att.scorePct || 0), 0, 100) / 100) * innerH;
      return { x: Math.round(x), y: Math.round(y), pct: Number(att.scorePct || 0) };
    });
    var poly = coords.map(function (c) { return c.x + "," + c.y; }).join(" ");
    var dots = coords.map(function (c, i) {
      return '<circle cx="' + c.x + '" cy="' + c.y + '" r="5" fill="#0284c7" stroke="#fff" stroke-width="2"></circle>' +
        '<text x="' + c.x + '" y="' + (c.y - 10) + '" text-anchor="middle" font-size="11" font-weight="800" fill="#0f172a">' + c.pct + '%</text>' +
        '<text x="' + c.x + '" y="' + (h - 4) + '" text-anchor="middle" font-size="10" fill="#64748b">Lần ' + (i + 1) + "</text>";
    }).join("");
    var line70 = Math.round(padY + innerH - 0.7 * innerH);
    return '<svg class="as-trend-svg" viewBox="0 0 ' + w + " " + h + '" role="img" aria-label="Biểu đồ tiến bộ điểm kiểm tra">' +
      '<line x1="' + padX + '" y1="' + line70 + '" x2="' + (w - padX) + '" y2="' + line70 + '" stroke="#10b981" stroke-dasharray="4 4" stroke-width="1.5"></line>' +
      '<polyline fill="none" stroke="#0284c7" stroke-width="3" points="' + poly + '"></polyline>' +
      dots +
      "</svg>";
  }

  function buildParentReportText(report, subjectMeta) {
    var lines = ["BÁO CÁO ĐÁNH GIÁ NĂNG LỰC — SPACE ACADEMY"];
    lines.push("Mức độ sẵn sàng chung: " + (report.readinessPct === null ? "Chưa có dữ liệu" : report.readinessPct + "% (" + report.readinessTier.label_vi + ")"));
    lines.push("Tổng bài kiểm tra đã làm: " + report.totalExams + " | Lỗi SRS cần ôn: " + report.totalDueMistakes);
    ["english", "science", "math", "ta_bgd", "toan_bgd", "tn_cn_bgd"].forEach(function (subj) {
      var s = report.bySubject[subj];
      var lbl = (subjectMeta && subjectMeta[subj] && (subjectMeta[subj].label || subjectMeta[subj].title)) || subj;
      lines.push("\n--- " + lbl + " ---");
      lines.push("Bài học đã chạm: " + s.touchedLessons + "/" + s.totalLessons + " | Điểm tổng hợp: " + (s.overallPct === null ? "Chưa có dữ liệu" : s.overallPct + "%"));
      s.skills.forEach(function (sk) {
        lines.push("  - " + sk.label_vi + ": " + (sk.masteryPct === null ? "Chưa có dữ liệu" : sk.masteryPct + "% [" + sk.tierLabel + "]"));
      });
      if (s.narrative.length) lines.push("Nhận xét: " + s.narrative.join(" "));
    });
    return lines.join("\n");
  }

  function renderAssessment(lessons, exams, progress, api) {
    var esc = api.esc;
    var icon = api.icon;
    var queryMatch = (typeof window !== "undefined" && window.location.hash || "").match(/subject=(english|science|math|ta_bgd|toan_bgd|tn_cn_bgd)/);
    var activeTab = queryMatch ? queryMatch[1] : "all";
    var report = computeAssessment(lessons, exams, progress, Date.now());

    function draw() {
      var tabsHtml = ["all", "english", "science", "math", "ta_bgd", "toan_bgd", "tn_cn_bgd"].map(function (key) {
        var label = key === "all" ? "Tổng quan các môn" : ((api.subjectMeta && api.subjectMeta[key] && (api.subjectMeta[key].label || api.subjectMeta[key].title)) || key);
        return '<button class="btn btn--sm ' + (activeTab === key ? "btn--primary" : "btn--outline") + '" type="button" data-as-tab="' + key + '">' + esc(label) + "</button>";
      }).join("");

      var kpisHtml =
        '<div class="as-kpis">' +
        '<div class="card as-kpi"><span>Mức độ sẵn sàng chung</span><strong>' + (report.readinessPct === null ? "Chưa có dữ liệu" : report.readinessPct + "%") + '</strong><small>' + esc(report.readinessTier.label_vi) + "</small></div>" +
        '<div class="card as-kpi"><span>Bài kiểm tra đã hoàn thành</span><strong>' + report.totalExams + '</strong><small>Chế độ tính giờ đa kỹ năng</small></div>' +
        '<div class="card as-kpi"><span>Kỹ năng vững vàng (≥ 85%)</span><strong>' + report.totalStrongSkills + '</strong><small>Trên tổng 14 kỹ năng 3 môn</small></div>' +
        '<div class="card as-kpi"><span>Câu sai chờ ôn lại (SRS)</span><strong>' + report.totalDueMistakes + '</strong><small>Từ bài luyện tập & kiểm tra</small></div>' +
        "</div>";

      var subjectsToShow = activeTab === "all" ? ["english", "science", "math", "ta_bgd", "toan_bgd", "tn_cn_bgd"] : [activeTab];
      var subjectCardsHtml = subjectsToShow.map(function (subj) {
        var s = report.bySubject[subj];
        var rawMeta = (api.subjectMeta && api.subjectMeta[subj]) || {};
        var meta = { label: rawMeta.label || rawMeta.title || subj };
        var skillsHtml = s.skills.map(function (sk) {
          var cls = sk.tier === "strong" ? "is-strong" : sk.tier === "developing" ? "is-mid" : sk.tier === "weak" ? "is-weak" : "is-none";
          return '<div class="as-skill-row">' +
            '<div class="as-skill-row__head">' +
            '<span><strong>' + esc(sk.label_vi) + '</strong> <small class="as-muted">· ' + esc(sk.evidenceSource) + "</small></span>" +
            '<span class="as-tier-badge ' + cls + '">' + (sk.masteryPct === null ? "Chưa đánh giá" : sk.masteryPct + "% · " + sk.tierLabel) + "</span>" +
            "</div>" +
            '<div class="as-bar-track"><div class="as-bar-fill ' + cls + '" style="width:' + (sk.masteryPct === null ? 0 : sk.masteryPct) + '%"></div></div>' +
            "</div>";
        }).join("");

        var narrHtml = s.narrative.map(function (line) {
          return "<li>" + esc(line) + "</li>";
        }).join("");

        var actHtml = s.actions.map(function (a) {
          return '<div class="as-action-card">' +
            '<div class="as-action-card__body"><strong>' + esc(a.title) + "</strong><p>" + esc(a.reason) + "</p></div>" +
            '<a class="btn btn--primary btn--sm" href="' + esc(a.href) + '">' + esc(a.ctaLabel) + " " + icon("arrow-right") + "</a>" +
            "</div>";
        }).join("");

        return '<section class="card as-subj-card">' +
          '<div class="as-subj-card__head">' +
          '<div><span class="chip chip--cyan">' + esc(meta.label) + '</span><h2>' + (s.overallPct === null ? "Chưa đủ dữ liệu đánh giá" : "Năng lực tổng hợp: " + s.overallPct + "% (" + s.overallTier.label_vi + ")") + "</h2></div>" +
          '<div class="as-subj-meta">' +
          "<span>Bài học: <strong>" + s.touchedLessons + "/" + s.totalLessons + "</strong></span>" +
          "<span>Kiểm tra: <strong>" + s.examCount + " lượt</strong>" + (s.bestExamPct !== null ? " (cao nhất " + s.bestExamPct + "%)" : "") + "</span>" +
          (s.avgRecallPct !== null ? "<span>Ghi nhớ SRS: <strong>" + s.avgRecallPct + "%</strong></span>" : "") +
          "</div></div>" +
          '<div class="as-subj-grid">' +
          '<div class="as-col"><h3>Năng lực từng kỹ năng</h3>' + skillsHtml + "</div>" +
          '<div class="as-col"><h3>Nhận xét & Xu hướng kiểm tra</h3>' +
          '<ul class="as-narrative">' + narrHtml + "</ul>" +
          '<div class="as-trend-box">' + renderTrendSvg(s.examHistory) + "</div>" +
          "</div></div>" +
          (actHtml ? '<div class="as-actions-wrap"><h3>Lộ trình cải thiện đề xuất</h3><div class="as-actions-list">' + actHtml + "</div></div>" : "") +
          "</section>";
      }).join("");

      var rootEl = api.setView(
        '<div class="hero">' +
        '<span class="hero__eyebrow">' + icon("chart") + " Assessment · Phân tích Năng lực & Gợi ý học tập</span>" +
        '<h1 class="hero__title" style="font-size:clamp(28px,4vw,42px)">Báo Cáo Đánh Giá Năng Lực</h1>' +
        '<p class="hero__sub">Tổng hợp trực tiếp từ tiến độ từng bài học, trí nhớ lặp lại ngắt quãng (SRS) và kết quả các bài Kiểm tra để chỉ ra chính xác điểm mạnh, vùng kiến thức yếu và bước ôn tập tiếp theo.</p>' +
        "</div>" +
        '<div class="as-toolbar"><div class="as-tabs">' + tabsHtml + "</div>" +
        '<div class="as-toolbar__right"><button class="btn btn--outline btn--sm" type="button" id="as-copy-report">' + icon("book") + 'Sao chép báo cáo cho Phụ huynh</button><a class="btn btn--primary btn--sm" href="#/exams">' + icon("clipboard") + "Vào phòng Kiểm tra</a></div>" +
        "</div>" +
        kpisHtml +
        subjectCardsHtml
      );

      Array.prototype.forEach.call(rootEl.querySelectorAll("[data-as-tab]"), function (btn) {
        btn.addEventListener("click", function () {
          activeTab = btn.getAttribute("data-as-tab") || "all";
          draw();
        });
      });

      var copyBtn = rootEl.querySelector("#as-copy-report");
      if (copyBtn) {
        copyBtn.addEventListener("click", function () {
          var txt = buildParentReportText(report, api.subjectMeta);
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(txt).then(function () {
              if (api.toast) api.toast("Đã sao chép báo cáo đánh giá vào bộ nhớ tạm!");
            }).catch(function () {
              if (api.toast) api.toast("Không thể sao chép tự động trên trình duyệt này.");
            });
          }
        });
      }
    }

    draw();
  }

  return {
    SUBJECT_SKILLS: SUBJECT_SKILLS,
    evaluateSubject: evaluateSubject,
    computeAssessment: computeAssessment,
    render: renderAssessment
  };
});
