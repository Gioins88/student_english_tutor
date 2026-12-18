/* Space Explorer · Google Drive Cloud Sync & Smart Merge (Option 3a)
   UMD: window.SET_SYNC in browser, module.exports in Node for tests. */
(function (root, factory) {
  var lib = factory(root);
  if (typeof module === "object" && module.exports) module.exports = lib;
  if (root) root.SET_SYNC = lib;
})(typeof window !== "undefined" ? window : null, function (root) {
  "use strict";

  var CONFIG_KEY = "set.prj09.sync.v1";
  var inFlight = false;
  var debounceTimer = null;

  function cloneObj(val) {
    if (val === null || val === undefined) return val;
    if (typeof val !== "object") return val;
    if (Array.isArray(val)) return val.map(cloneObj);
    var out = {};
    Object.keys(val).forEach(function (k) { out[k] = cloneObj(val[k]); });
    return out;
  }

  function stableStringify(val) {
    if (val === null || typeof val !== "object") return JSON.stringify(val);
    if (Array.isArray(val)) {
      return "[" + val.map(stableStringify).join(",") + "]";
    }
    var keys = Object.keys(val).sort();
    return "{" + keys.map(function (k) {
      return JSON.stringify(k) + ":" + stableStringify(val[k]);
    }).join(",") + "}";
  }

  function defaultConfig() {
    return {
      enabled: false,
      endpointUrl: "",
      familyToken: "",
      lastSyncedAt: null,
      lastStatus: "idle",
      lastError: ""
    };
  }

  function loadConfig() {
    try {
      if (!root || !root.localStorage) return defaultConfig();
      var raw = root.localStorage.getItem(CONFIG_KEY);
      if (!raw) return defaultConfig();
      var parsed = JSON.parse(raw);
      return Object.assign(defaultConfig(), parsed || {});
    } catch (err) {
      return defaultConfig();
    }
  }

  function saveConfig(cfg) {
    var next = Object.assign(defaultConfig(), cfg || {});
    next.enabled = Boolean(next.endpointUrl && next.familyToken);
    try {
      if (root && root.localStorage) {
        root.localStorage.setItem(CONFIG_KEY, JSON.stringify(next));
      }
    } catch (err) {
      /* noop */
    }
    return next;
  }

  function clearConfig() {
    try {
      if (root && root.localStorage) root.localStorage.removeItem(CONFIG_KEY);
    } catch (err) {
      /* noop */
    }
    return defaultConfig();
  }

  function isValidEndpoint(url) {
    return /^https:\/\/[^\s/$.?#].[^\s]*$/i.test(String(url || "").trim());
  }

  function maxNum(a, b) {
    return Math.max(Number(a) || 0, Number(b) || 0);
  }

  function latestDay(a, b) {
    var sa = a ? String(a) : "";
    var sb = b ? String(b) : "";
    if (!sa) return sb || null;
    if (!sb) return sa;
    return sa >= sb ? sa : sb;
  }

  function unionBoolMap(a, b) {
    var out = {};
    [a, b].forEach(function (src) {
      if (!src || typeof src !== "object") return;
      Object.keys(src).forEach(function (k) {
        if (src[k]) out[k] = true;
      });
    });
    return out;
  }

  function mergeVoice(a, b) {
    var out = {};
    var keys = {};
    [a, b].forEach(function (src) {
      if (src && typeof src === "object") Object.keys(src).forEach(function (k) { keys[k] = true; });
    });
    Object.keys(keys).forEach(function (k) {
      var va = a && a[k];
      var vb = b && b[k];
      if (!va) { out[k] = cloneObj(vb); return; }
      if (!vb) { out[k] = cloneObj(va); return; }
      var dayA = String(va.day || "");
      var dayB = String(vb.day || "");
      if (dayA !== dayB) {
        out[k] = cloneObj(dayA > dayB ? va : vb);
      } else {
        out[k] = {
          day: dayA,
          stars: maxNum(va.stars, vb.stars),
          score: Math.max(Number(va.score) || 0, Number(vb.score) || 0)
        };
      }
    });
    return out;
  }

  function mergeGames(a, b) {
    var out = {};
    var keys = {};
    [a, b].forEach(function (src) {
      if (src && typeof src === "object") Object.keys(src).forEach(function (k) { keys[k] = true; });
    });
    Object.keys(keys).forEach(function (k) {
      var ga = a && a[k];
      var gb = b && b[k];
      if (ga && typeof ga === "object" && gb && typeof gb === "object") {
        var merged = {};
        Object.keys(ga).concat(Object.keys(gb)).forEach(function (subK) {
          if (typeof ga[subK] === "number" || typeof gb[subK] === "number") {
            merged[subK] = maxNum(ga[subK], gb[subK]);
          } else {
            merged[subK] = gb[subK] !== undefined ? gb[subK] : ga[subK];
          }
        });
        out[k] = merged;
      } else {
        out[k] = cloneObj(gb !== undefined ? gb : ga);
      }
    });
    return out;
  }

  function mergeSections(a, b) {
    var out = {};
    var keys = {};
    [a, b].forEach(function (src) {
      if (src && typeof src === "object") Object.keys(src).forEach(function (k) { keys[k] = true; });
    });
    Object.keys(keys).forEach(function (k) {
      var sa = a && a[k];
      var sb = b && b[k];
      if (!sa) { out[k] = cloneObj(sb); return; }
      if (!sb) { out[k] = cloneObj(sa); return; }
      var solved = unionBoolMap(sa.solved, sb.solved);
      var solvedCount = Object.keys(solved).length;
      var done = Math.max(Number(sa.done) || 0, Number(sb.done) || 0, solvedCount);
      var total = Math.max(Number(sa.total) || 0, Number(sb.total) || 0, done);
      out[k] = {
        solved: solved,
        done: done,
        total: total,
        completed: Boolean(sa.completed || sb.completed || (total > 0 && done >= total)),
        updatedAt: maxNum(sa.updatedAt, sb.updatedAt)
      };
    });
    return out;
  }

  function mergeMistakes(a, b) {
    var out = {};
    var keys = {};
    [a, b].forEach(function (src) {
      if (src && typeof src === "object") Object.keys(src).forEach(function (k) { keys[k] = true; });
    });
    Object.keys(keys).forEach(function (k) {
      var ma = a && a[k];
      var mb = b && b[k];
      if (!ma) { out[k] = cloneObj(mb); return; }
      if (!mb) { out[k] = cloneObj(ma); return; }
      var revA = Number(ma.lastReview) || 0;
      var revB = Number(mb.lastReview) || 0;
      if (revA !== revB) {
        out[k] = cloneObj(revA > revB ? ma : mb);
        return;
      }
      var rcA = Number(ma.reviewCount) || 0;
      var rcB = Number(mb.reviewCount) || 0;
      if (rcA !== rcB) {
        out[k] = cloneObj(rcA > rcB ? ma : mb);
        return;
      }
      out[k] = cloneObj((Number(ma.wrongCount) || 0) >= (Number(mb.wrongCount) || 0) ? ma : mb);
    });
    return out;
  }

  function mergeStickers(a, b) {
    var out = {};
    [a, b].forEach(function (src) {
      if (!src || typeof src !== "object") return;
      Object.keys(src).forEach(function (k) {
        if (!out[k] && src[k]) out[k] = cloneObj(src[k]);
      });
    });
    return out;
  }

  function mergeExamHistory(a, b) {
    var bySig = {};
    [a, b].forEach(function (arr) {
      if (!Array.isArray(arr)) return;
      arr.forEach(function (rec) {
        if (!rec || !rec.exam_id) return;
        var sig = rec.exam_id + ":" + String(rec.completedAt || 0);
        if (!bySig[sig]) bySig[sig] = cloneObj(rec);
      });
    });
    return Object.keys(bySig)
      .map(function (sig) { return bySig[sig]; })
      .sort(function (x, y) {
        var diff = (Number(x.completedAt) || 0) - (Number(y.completedAt) || 0);
        if (diff !== 0) return diff;
        return String(x.exam_id).localeCompare(String(y.exam_id));
      })
      .slice(-50);
  }

  function stripLearningState(src) {
    return {
      xp: src.xp,
      stars: src.stars,
      streak: src.streak,
      lastActiveDay: src.lastActiveDay,
      stickers: src.stickers,
      pet: src.pet,
      shields: src.shields,
      shieldGrantedFor: src.shieldGrantedFor,
      lastLesson: null,
      activeSubject: src.activeSubject,
      bilingual: src.bilingual,
      _resetAt: src._resetAt
    };
  }

  function mergeProgress(local, remote) {
    var l = (local && typeof local === "object") ? local : {};
    var r = (remote && typeof remote === "object") ? remote : {};

    var lReset = Number(l._resetAt) || 0;
    var rReset = Number(r._resetAt) || 0;
    var resetAt = Math.max(lReset, rReset);
    if (lReset > rReset) r = stripLearningState(r);
    else if (rReset > lReset) l = stripLearningState(l);

    var remembered = unionBoolMap(l.remembered, r.remembered);
    var review = unionBoolMap(l.review, r.review);
    Object.keys(remembered).forEach(function (k) {
      if (remembered[k]) delete review[k];
    });

    var lPet = l.pet || {};
    var rPet = r.pet || {};
    var petFed = maxNum(lPet.fed, rPet.fed);
    var petLevel = Math.max(maxNum(lPet.level, rPet.level), 1 + Math.floor(petFed / 3));

    return {
      xp: maxNum(l.xp, r.xp),
      stars: maxNum(l.stars, r.stars),
      streak: maxNum(l.streak, r.streak),
      lastActiveDay: latestDay(l.lastActiveDay, r.lastActiveDay),
      remembered: remembered,
      review: review,
      answered: unionBoolMap(l.answered, r.answered),
      voice: mergeVoice(l.voice, r.voice),
      lego: unionBoolMap(l.lego, r.lego),
      mistakes: mergeMistakes(l.mistakes, r.mistakes),
      games: mergeGames(l.games, r.games),
      stickers: mergeStickers(l.stickers, r.stickers),
      sections: mergeSections(l.sections, r.sections),
      pet: { fed: petFed, level: petLevel },
      shields: maxNum(l.shields, r.shields),
      shieldGrantedFor: maxNum(l.shieldGrantedFor, r.shieldGrantedFor),
      examHistory: mergeExamHistory(l.examHistory, r.examHistory),
      lastLesson: l.lastLesson || r.lastLesson || null,
      activeSubject: l.activeSubject || r.activeSubject || "english",
      bilingual: Boolean(l.bilingual !== undefined ? l.bilingual : r.bilingual),
      _resetAt: resetAt
    };
  }

  function canonicalSnapshot(prog) {
    if (!prog || typeof prog !== "object") return "{}";
    var core = {
      xp: Number(prog.xp) || 0,
      stars: Number(prog.stars) || 0,
      streak: Number(prog.streak) || 0,
      lastActiveDay: prog.lastActiveDay || null,
      remembered: prog.remembered || {},
      review: prog.review || {},
      answered: prog.answered || {},
      voice: prog.voice || {},
      lego: prog.lego || {},
      mistakes: prog.mistakes || {},
      games: prog.games || {},
      stickers: prog.stickers || {},
      sections: prog.sections || {},
      pet: prog.pet || { fed: 0, level: 1 },
      shields: Number(prog.shields) || 0,
      shieldGrantedFor: Number(prog.shieldGrantedFor) || 0,
      examHistory: Array.isArray(prog.examHistory) ? prog.examHistory : [],
      _resetAt: Number(prog._resetAt) || 0
    };
    return stableStringify(core);
  }

  function postSync(endpointUrl, body, fetchImpl) {
    var fn = fetchImpl || (root && root.fetch && root.fetch.bind(root));
    if (!fn) return Promise.reject(new Error("Trình duyệt không hỗ trợ fetch."));
    if (!isValidEndpoint(endpointUrl)) {
      return Promise.reject(new Error("URL Apps Script phải bắt đầu bằng https://."));
    }
    return fn(String(endpointUrl).trim(), {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(body),
      redirect: "follow"
    }).then(function (res) {
      if (!res || !res.ok) {
        throw new Error("Lỗi kết nối máy chủ (" + (res ? res.status : "network") + ").");
      }
      return res.json();
    }).then(function (json) {
      if (!json || !json.ok) {
        throw new Error((json && json.error) || "Đồng bộ không thành công.");
      }
      return json;
    });
  }

  function testConnection(endpointUrl, familyToken, fetchImpl) {
    return postSync(endpointUrl, {
      action: "ping",
      token: String(familyToken || "").trim()
    }, fetchImpl);
  }

  function syncNow(opts) {
    opts = opts || {};
    var cfg = opts.configOverride || loadConfig();
    if (!cfg.enabled || !isValidEndpoint(cfg.endpointUrl) || !cfg.familyToken) {
      return Promise.resolve({ skipped: true, reason: "disabled" });
    }
    if (inFlight && !opts.force) {
      return Promise.resolve({ skipped: true, reason: "in_flight" });
    }
    inFlight = true;
    var notify = function (st) {
      if (typeof opts.onStatus === "function") opts.onStatus(st);
    };
    notify({ status: "syncing" });

    var local = opts.getLocal ? opts.getLocal() : {};
    var pullRes;

    return postSync(cfg.endpointUrl, { action: "pull", token: cfg.familyToken }, opts.fetchImpl)
      .then(function (pulled) {
        pullRes = pulled;
        var remote = (pulled && pulled.exists && pulled.data) ? pulled.data : null;
        var merged = remote ? mergeProgress(local, remote) : cloneObj(local);

        if (remote && canonicalSnapshot(merged) !== canonicalSnapshot(local) && typeof opts.applyMerged === "function") {
          opts.applyMerged(merged);
        }

        var needPush = !remote || canonicalSnapshot(merged) !== canonicalSnapshot(remote);
        if (!needPush) {
          return { skippedPush: true, merged: merged };
        }
        return postSync(cfg.endpointUrl, {
          action: "push",
          token: cfg.familyToken,
          payload: merged
        }, opts.fetchImpl).then(function (pushed) {
          return { skippedPush: false, merged: merged, pushed: pushed };
        });
      })
      .then(function (result) {
        inFlight = false;
        var nowIso = new Date().toISOString();
        if (!opts.configOverride) {
          saveConfig(Object.assign({}, cfg, {
            lastSyncedAt: nowIso,
            lastStatus: "ok",
            lastError: ""
          }));
        }
        var out = {
          ok: true,
          pulledExisting: Boolean(pullRes && pullRes.exists),
          pushed: !result.skippedPush,
          syncedAt: nowIso,
          merged: result.merged
        };
        notify({ status: "ok", syncedAt: nowIso });
        return out;
      })
      .catch(function (err) {
        inFlight = false;
        var msg = (err && err.message) || "Không thể đồng bộ.";
        if (!opts.configOverride) {
          saveConfig(Object.assign({}, cfg, {
            lastStatus: "error",
            lastError: msg
          }));
        }
        notify({ status: "error", error: msg });
        return { ok: false, error: msg };
      });
  }

  function scheduleSync(opts, delayMs) {
    var cfg = loadConfig();
    if (!cfg.enabled) return;
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(function () {
      debounceTimer = null;
      syncNow(opts);
    }, typeof delayMs === "number" ? delayMs : 4000);
  }

  function buildPairingUrl(baseHref, endpointUrl, familyToken, lzImpl) {
    var lz = lzImpl || (root && root.LZString);
    if (!lz) throw new Error("Thiếu thư viện nén LZString.");
    var payload = JSON.stringify({
      v: 1,
      u: String(endpointUrl || "").trim(),
      t: String(familyToken || "").trim()
    });
    var encoded = lz.compressToEncodedURIComponent(payload);
    var cleanBase = String(baseHref || "").split("#")[0];
    return cleanBase + "#/pair?data=" + encoded;
  }

  function parsePairingData(encoded, lzImpl) {
    var lz = lzImpl || (root && root.LZString);
    if (!lz || !encoded) return null;
    try {
      var json = lz.decompressFromEncodedURIComponent(String(encoded));
      if (!json) return null;
      var parsed = JSON.parse(json);
      if (!parsed || !isValidEndpoint(parsed.u) || !parsed.t) return null;
      return { endpointUrl: String(parsed.u).trim(), familyToken: String(parsed.t).trim() };
    } catch (err) {
      return null;
    }
  }

  return {
    CONFIG_KEY: CONFIG_KEY,
    loadConfig: loadConfig,
    saveConfig: saveConfig,
    clearConfig: clearConfig,
    isValidEndpoint: isValidEndpoint,
    mergeProgress: mergeProgress,
    canonicalSnapshot: canonicalSnapshot,
    testConnection: testConnection,
    syncNow: syncNow,
    scheduleSync: scheduleSync,
    buildPairingUrl: buildPairingUrl,
    parsePairingData: parsePairingData
  };
});
