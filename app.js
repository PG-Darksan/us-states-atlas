/* ==========================================================================
   アメリカ50州アトラス（US 50 States Atlas）— Interactive Application Logic
   ========================================================================== */

(function () {
  "use strict";

  const SVG_NS = "http://www.w3.org/2000/svg";
  const STATES = window.US_STATES || [];
  const GEOM = window.US_MAP_GEOMETRY || {};
  const REGIONS = window.US_REGIONS || {};
  const TRICKY_PAIRS = window.US_TRICKY_PAIRS || [];
  const NATION_PATH = window.US_NATION_PATH || "";
  const VIEWBOX = window.US_MAP_VIEWBOX || { x: 0, y: 0, width: 990, height: 615 };

  const STATE_BY_CODE = Object.create(null);
  STATES.forEach((s) => {
    STATE_BY_CODE[s.code] = s;
  });

  // Storage keys
  const MASTERED_STORAGE_KEY = "us_states_atlas_mastered_v1";
  const BEST_STREAK_STORAGE_KEY = "us_states_atlas_best_streak_v1";

  // App persistent state
  const masteredSet = new Set(loadJsonArray(MASTERED_STORAGE_KEY));
  let bestStreak = loadInt(BEST_STREAK_STORAGE_KEY, 0);

  // Atlas state
  let atlasSelectedCode = "CA";
  let atlasColorMode = "region";
  let atlasShowLabels = true;
  let atlasRegionSpotlight = null;

  // Directory & Flashcard state
  let dirRegionFilter = "all";
  let dirSearchQuery = "";
  let dirSortBy = "alpha";
  let fcDeck = [];
  let fcIndex = 0;
  let fcFlipped = false;

  // Hero preview state
  const HERO_SAMPLE_CODES = ["MI", "TX", "CA", "FL", "LA", "ID", "UT", "MA", "HI", "OK", "NY", "WA"];
  let heroPreviewIdx = 0;
  let heroPreviewRevealed = false;

  // Quiz state
  const quiz = {
    mode: "hidden", // hidden | fullmap | blanktap | capital | trivia
    region: "all",
    count: 10,
    hiddenStyle: "spotlight", // spotlight | silhouette
    answerFormat: "choice", // choice | input
    showNationOutline: false,
    blankEastZoom: false,
    questions: [],
    index: 0,
    score: 0,
    correct: 0,
    streak: 0,
    missedCodes: [],
    correctCodes: [],
    answered: false,
    lastResult: null,
    hintLevel: 0, // 0, 1, 2, 3
    blankRegionHint: false,
    blankWrongClicked: null
  };

  /* ------------------------------------------------------------------------
     UTILITIES
     ------------------------------------------------------------------------ */
  function loadJsonArray(key) {
    try {
      const parsed = JSON.parse(window.localStorage.getItem(key) || "[]");
      return Array.isArray(parsed) ? parsed.filter((c) => STATE_BY_CODE[c]) : [];
    } catch (_) {
      return [];
    }
  }

  function saveMastered() {
    try {
      window.localStorage.setItem(MASTERED_STORAGE_KEY, JSON.stringify(Array.from(masteredSet)));
    } catch (_) {}
    updateHeroMetrics();
  }

  function loadInt(key, fallback) {
    try {
      const n = parseInt(window.localStorage.getItem(key) || "", 10);
      return Number.isFinite(n) && n >= 0 ? n : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function saveBestStreak(val) {
    if (val > bestStreak) {
      bestStreak = val;
      try {
        window.localStorage.setItem(BEST_STREAK_STORAGE_KEY, String(bestStreak));
      } catch (_) {}
      updateHeroMetrics();
    }
  }

  function escHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = a[i];
      a[i] = a[j];
      a[j] = tmp;
    }
    return a;
  }

  function speakEnglish(text) {
    if (!("speechSynthesis" in window)) return;
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = "en-US";
      u.rate = 0.92;
      window.speechSynthesis.speak(u);
    } catch (_) {}
  }

  function normalizeAnswer(raw) {
    return String(raw || "")
      .trim()
      .toLowerCase()
      .replace(/[\s　・\-_.,']/g, "")
      .replace(/州$/, "");
  }

  function matchesStateAnswer(raw, state) {
    const norm = normalizeAnswer(raw);
    if (!norm) return false;
    const candidates = [
      state.code,
      state.nameEn,
      state.nameJa,
      state.shortJa
    ].map(normalizeAnswer);
    return candidates.includes(norm);
  }

  function getNeighbors1(code) {
    const g = GEOM[code];
    return g ? g.neighbors.slice() : [];
  }

  function getNeighbors2(code) {
    const n1 = new Set(getNeighbors1(code));
    const n2 = new Set();
    n1.forEach((c) => {
      getNeighbors1(c).forEach((cc) => {
        if (cc !== code && !n1.has(cc)) n2.add(cc);
      });
    });
    return Array.from(n2);
  }

  function computeUnionViewBox(codes, padRatio) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    codes.forEach((code) => {
      const g = GEOM[code];
      if (!g) return;
      const [x, y, w, h] = g.zoomBbox || g.bbox;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x + w > maxX) maxX = x + w;
      if (y + h > maxY) maxY = y + h;
    });

    if (!Number.isFinite(minX)) return `0 0 ${VIEWBOX.width} ${VIEWBOX.height}`;

    const bw = Math.max(20, maxX - minX);
    const bh = Math.max(20, maxY - minY);
    const padX = Math.max(12, bw * (padRatio || 0.24));
    const padY = Math.max(12, bh * (padRatio || 0.24));
    const vx = minX - padX;
    const vy = minY - padY;
    const vw = bw + padX * 2;
    const vh = bh + padY * 2;
    return `${vx.toFixed(1)} ${vy.toFixed(1)} ${vw.toFixed(1)} ${vh.toFixed(1)}`;
  }

  function buildMiniStateSvg(code, fillColor, strokeColor) {
    const g = GEOM[code];
    if (!g) return "";
    const vb = computeUnionViewBox([code], 0.2);
    const fill = fillColor || "#d94b3b";
    const stroke = strokeColor || "#fff8eb";
    return `<svg viewBox="${vb}" aria-hidden="true" focusable="false">
      <path d="${g.d}" fill="${fill}" stroke="${stroke}" stroke-width="1.6" vector-effect="non-scaling-stroke" />
    </svg>`;
  }

  function updateHeroMetrics() {
    const masteredEl = document.getElementById("hero-mastered-count");
    const streakEl = document.getElementById("hero-best-streak");
    if (masteredEl) masteredEl.textContent = `${masteredSet.size} / ${STATES.length}`;
    if (streakEl) streakEl.textContent = String(bestStreak);
  }

  /* ------------------------------------------------------------------------
     HERO LIVE SPOTLIGHT PREVIEW
     ------------------------------------------------------------------------ */
  function renderHeroPreview() {
    const stageEl = document.getElementById("hero-preview-stage");
    const promptEl = document.getElementById("hero-preview-prompt");
    const revealBtn = document.getElementById("hero-preview-reveal");
    if (!stageEl || !promptEl || !revealBtn) return;

    const code = HERO_SAMPLE_CODES[heroPreviewIdx % HERO_SAMPLE_CODES.length];
    const st = STATE_BY_CODE[code];
    const n1 = getNeighbors1(code);

    const visibleCodes = heroPreviewRevealed ? [code, ...n1] : [code];
    const vb = heroPreviewRevealed && n1.length > 0
      ? computeUnionViewBox(visibleCodes, 0.2)
      : computeUnionViewBox([code], 0.25);

    let pathsHtml = "";
    if (heroPreviewRevealed) {
      n1.forEach((nc) => {
        const ng = GEOM[nc];
        if (!ng) return;
        pathsHtml += `<path d="${ng.d}" fill="#354f70" stroke="#7c9bbd" stroke-width="1.2" vector-effect="non-scaling-stroke" />`;
      });
    }

    const tg = GEOM[code];
    pathsHtml += `<path d="${tg.d}" fill="${heroPreviewRevealed ? "#239662" : "#d94b3b"}" stroke="#fff8eb" stroke-width="2" vector-effect="non-scaling-stroke" />`;

    if (heroPreviewRevealed) {
      n1.forEach((nc) => {
        const ng = GEOM[nc];
        if (!ng) return;
        pathsHtml += `<text x="${ng.labelPos[0]}" y="${ng.labelPos[1]}" class="q-state-neighbor-label">${nc}</text>`;
      });
      pathsHtml += `<text x="${tg.labelPos[0]}" y="${tg.labelPos[1]}" class="q-state-target-label">${code}</text>`;
    }

    stageEl.innerHTML = `<svg viewBox="${vb}" role="img" aria-label="アメリカ50州のシルエットプレビュー">${pathsHtml}</svg>`;

    if (heroPreviewRevealed) {
      promptEl.innerHTML = `正解：<strong>${escHtml(st.nameJa)}（${escHtml(st.nameEn)} / ${st.code}）</strong> — 州都：${escHtml(st.capitalJa)}`;
      revealBtn.textContent = "詳細を見る";
    } else {
      promptEl.innerHTML = `周りの州をすべて隠しました。<strong>ここは何州でしょう？</strong>`;
      revealBtn.textContent = "答えを見る";
    }
  }

  /* ------------------------------------------------------------------------
     QUIZ ENGINE (5 MODES)
     ------------------------------------------------------------------------ */
  const QUIZ_MODE_LABELS = {
    hidden: "周辺隠し「ここは何州？」",
    fullmap: "赤色ハイライト4択（通常マップ）",
    blanktap: "白地図ピンポイント（地図タップ）",
    capital: "州都マスター検定",
    trivia: "2文字コード＆トリビア検定"
  };

  function getFilteredPool(regionKey) {
    if (regionKey === "starter") return STATES.filter((s) => s.starter);
    if (regionKey === "unmastered") {
      const unm = STATES.filter((s) => !masteredSet.has(s.code));
      return unm.length >= 4 ? unm : STATES.slice();
    }
    if (REGIONS[regionKey]) return STATES.filter((s) => s.region === regionKey);
    return STATES.slice();
  }

  function pickSmartDistractors(targetState, count) {
    const result = [];
    const used = new Set([targetState.code]);

    // 1) Try confusingly similar shapes first (1-2 distractors)
    const simPool = shuffle(
      (targetState.similarShapes || [])
        .map((c) => STATE_BY_CODE[c])
        .filter((s) => s && !used.has(s.code))
    );
    for (const s of simPool) {
      if (result.length >= Math.min(2, count)) break;
      result.push(s);
      used.add(s.code);
    }

    // 2) Same region distractors
    const regPool = shuffle(STATES.filter((s) => s.region === targetState.region && !used.has(s.code)));
    for (const s of regPool) {
      if (result.length >= count) break;
      result.push(s);
      used.add(s.code);
    }

    // 3) Fill remainder from all states
    const rest = shuffle(STATES.filter((s) => !used.has(s.code)));
    for (const s of rest) {
      if (result.length >= count) break;
      result.push(s);
      used.add(s.code);
    }

    return result;
  }

  function buildQuestionForState(state, mode, idx) {
    if (mode === "capital") {
      const askCapital = idx % 2 === 0;
      if (askCapital) {
        // Ask: What is the capital of State X? Include largest city as a clever trap if different!
        const options = [{ label: state.capitalJa, sub: state.capitalEn, isCorrect: true, keyVal: state.capitalEn }];
        const usedCities = new Set([state.capitalEn.toLowerCase()]);

        if (state.largestCityEn.toLowerCase() !== state.capitalEn.toLowerCase()) {
          options.push({
            label: state.largestCityJa,
            sub: `${state.largestCityEn}（最大都市）`,
            isCorrect: false,
            keyVal: state.largestCityEn
          });
          usedCities.add(state.largestCityEn.toLowerCase());
        }

        const otherStates = shuffle(STATES.filter((s) => s.code !== state.code));
        for (const os of otherStates) {
          if (options.length >= 4) break;
          if (!usedCities.has(os.capitalEn.toLowerCase())) {
            options.push({
              label: os.capitalJa,
              sub: os.capitalEn,
              isCorrect: false,
              keyVal: os.capitalEn
            });
            usedCities.add(os.capitalEn.toLowerCase());
          }
        }

        return {
          state,
          subtype: "state-to-capital",
          eyebrow: "STATE CAPITAL QUIZ · 州都を当てよう",
          prompt: `「${state.nameJa}（${state.nameEn}）」の州都はどこでしょう？`,
          options: shuffle(options)
        };
      } else {
        const distractors = pickSmartDistractors(state, 3);
        const options = shuffle([state, ...distractors]).map((s) => ({
          label: s.nameJa,
          sub: `${s.nameEn} (${s.code})`,
          isCorrect: s.code === state.code,
          keyVal: s.code
        }));
        return {
          state,
          subtype: "capital-to-state",
          eyebrow: "STATE CAPITAL QUIZ · 州都から州を推理",
          prompt: `「${state.capitalJa}（${state.capitalEn}）」を州都とする州はどこでしょう？`,
          options
        };
      }
    }

    if (mode === "trivia") {
      const types = ["clue", "code", "nickname"];
      const kind = types[idx % types.length];
      const distractors = pickSmartDistractors(state, 3);
      const options = shuffle([state, ...distractors]).map((s) => ({
        label: s.nameJa,
        sub: `${s.nameEn} (${s.code})`,
        isCorrect: s.code === state.code,
        keyVal: s.code
      }));

      if (kind === "code") {
        return {
          state,
          subtype: "code",
          eyebrow: "USPS POSTAL CODE · 2文字略称クイズ",
          prompt: `アメリカの郵便2文字略称「${state.code}」が表す州はどこでしょう？`,
          options
        };
      }
      if (kind === "nickname") {
        return {
          state,
          subtype: "nickname",
          eyebrow: "STATE NICKNAME · 公式愛称クイズ",
          prompt: `「${state.nicknameJa}（${state.nicknameEn}）」という愛称で呼ばれる州はどこでしょう？`,
          options
        };
      }
      return {
        state,
        subtype: "clue",
        eyebrow: "CULTURE & GEOGRAPHY · ご当地トリビア",
        prompt: state.quizClue,
        options
      };
    }

    // Visual map modes (hidden / fullmap / blanktap)
    const distractors = pickSmartDistractors(state, 3);
    const options = shuffle([state, ...distractors]).map((s) => ({
      label: s.nameJa,
      sub: `${s.nameEn} (${s.code})`,
      isCorrect: s.code === state.code,
      keyVal: s.code
    }));

    return {
      state,
      subtype: mode,
      options
    };
  }

  function startQuiz(customCodes) {
    let pool;
    if (Array.isArray(customCodes) && customCodes.length > 0) {
      pool = customCodes.map((c) => STATE_BY_CODE[c]).filter(Boolean);
    } else {
      pool = getFilteredPool(quiz.region);
    }

    const totalWanted = Array.isArray(customCodes)
      ? pool.length
      : Math.min(quiz.count, pool.length);

    const chosen = shuffle(pool).slice(0, totalWanted);
    quiz.questions = chosen.map((st, idx) => buildQuestionForState(st, quiz.mode, idx));
    quiz.index = 0;
    quiz.score = 0;
    quiz.correct = 0;
    quiz.streak = 0;
    quiz.missedCodes = [];
    quiz.correctCodes = [];
    resetQuestionStep();
    syncQuizConfigVisibility();
    renderQuiz();
  }

  function resetQuestionStep() {
    quiz.answered = false;
    quiz.lastResult = null;
    quiz.hintLevel = 0;
    quiz.blankRegionHint = false;
    quiz.blankWrongClicked = null;
  }

  function syncQuizConfigVisibility() {
    const hiddenStyleField = document.getElementById("hidden-style-field");
    const answerFormatField = document.getElementById("answer-format-field");
    if (hiddenStyleField) {
      hiddenStyleField.style.display = quiz.mode === "hidden" ? "" : "none";
    }
    if (answerFormatField) {
      // Allow choice/input in hidden, fullmap, trivia
      const supportsInput = quiz.mode === "hidden" || quiz.mode === "fullmap" || quiz.mode === "trivia";
      answerFormatField.style.display = supportsInput ? "" : "none";
    }
  }

  function updateQuizHud() {
    const qCounter = document.getElementById("quiz-q-counter");
    const modeLabel = document.getElementById("quiz-active-mode-label");
    const correctNum = document.getElementById("quiz-correct-num");
    const scoreNum = document.getElementById("quiz-score-num");
    const streakNum = document.getElementById("quiz-streak-num");
    const progressFill = document.getElementById("quiz-progress-fill");

    const total = quiz.questions.length || 1;
    const isFinished = quiz.index >= total;

    if (qCounter) {
      qCounter.textContent = isFinished ? `完了 (${total}問)` : `Q ${quiz.index + 1} / ${total}`;
    }
    if (modeLabel) {
      modeLabel.textContent = QUIZ_MODE_LABELS[quiz.mode] || "";
    }
    if (correctNum) correctNum.textContent = String(quiz.correct);
    if (scoreNum) scoreNum.textContent = String(quiz.score);
    if (streakNum) streakNum.textContent = String(quiz.streak);
    if (progressFill) {
      const done = isFinished ? total : quiz.index + (quiz.answered ? 1 : 0);
      progressFill.style.width = `${Math.round((done / total) * 100)}%`;
    }
  }

  function renderQuiz() {
    updateQuizHud();
    const body = document.getElementById("quiz-body");
    if (!body) return;

    if (quiz.index >= quiz.questions.length) {
      renderQuizSummary(body);
      return;
    }

    const q = quiz.questions[quiz.index];

    if (quiz.mode === "hidden") {
      renderHiddenNeighborsQuestion(body, q);
    } else if (quiz.mode === "fullmap") {
      renderFullMapQuestion(body, q);
    } else if (quiz.mode === "blanktap") {
      renderBlankTapQuestion(body, q);
    } else {
      renderTextQuizQuestion(body, q);
    }
  }

  /* ---- FLAGSHIP MODE 1: HIDDEN-NEIGHBORS QUIZ ---- */
  function renderHiddenNeighborsQuestion(body, q) {
    const target = q.state;
    const n1 = getNeighbors1(target.code);
    const n2 = getNeighbors2(target.code);
    const n1Set = new Set(n1);
    const n2Set = new Set(n2);
    const isIsland = n1.length === 0; // AK or HI

    // Determine SVG viewBox depending on spotlight vs silhouette style & hint level
    let viewBoxStr = `${VIEWBOX.x} ${VIEWBOX.y} ${VIEWBOX.width} ${VIEWBOX.height}`;
    let isZoomStage = false;

    if (quiz.hiddenStyle === "silhouette") {
      isZoomStage = true;
      if (quiz.answered) {
        if (isIsland) {
          viewBoxStr = `${VIEWBOX.x} ${VIEWBOX.y} ${VIEWBOX.width} ${VIEWBOX.height}`;
          isZoomStage = false;
        } else {
          viewBoxStr = computeUnionViewBox([target.code, ...n1, ...n2], 0.16);
        }
      } else if (quiz.hintLevel >= 3) {
        viewBoxStr = isIsland
          ? `${VIEWBOX.x} ${VIEWBOX.y} ${VIEWBOX.width} ${VIEWBOX.height}`
          : computeUnionViewBox([target.code, ...n1, ...n2], 0.18);
      } else if (quiz.hintLevel >= 2) {
        viewBoxStr = isIsland
          ? `${VIEWBOX.x} ${VIEWBOX.y} ${VIEWBOX.width} ${VIEWBOX.height}`
          : computeUnionViewBox([target.code, ...n1], 0.22);
      } else {
        viewBoxStr = computeUnionViewBox([target.code], 0.28);
      }
    }

    // Build SVG paths
    let svgContent = "";

    // Optional faint US outer silhouette (only in full-canvas spotlight or after island hint)
    const showOutline =
      (quiz.showNationOutline || (isIsland && quiz.hintLevel >= 2) || quiz.answered) &&
      (!isZoomStage || isIsland);

    if (showOutline) {
      svgContent += `<path d="${NATION_PATH}" class="q-nation-outline" />`;
    }

    // Render all non-target states based on reveal stage
    STATES.forEach((st) => {
      if (st.code === target.code) return;
      const g = GEOM[st.code];
      let cls = "q-state-hidden";
      if (quiz.answered) {
        if (n1Set.has(st.code)) cls = "q-state-fog-n1";
        else cls = "q-state-fog-revealed";
      } else if (quiz.hintLevel >= 3 && n2Set.has(st.code)) {
        cls = "q-state-fog-n2";
      } else if (quiz.hintLevel >= 2 && n1Set.has(st.code)) {
        cls = "q-state-fog-n1";
      }
      svgContent += `<path d="${g.d}" class="${cls}" vector-effect="non-scaling-stroke" />`;
    });

    // Render target state on top so its border is always crisp
    const tg = GEOM[target.code];
    let targetCls = "q-state-target";
    if (quiz.answered) {
      targetCls += quiz.lastResult && quiz.lastResult.isCorrect ? " is-correct" : " is-wrong";
    }
    svgContent += `<path d="${tg.d}" class="${targetCls}" vector-effect="non-scaling-stroke" />`;

    // After answer, show neighbor postal codes + target code
    if (quiz.answered) {
      n1.forEach((nc) => {
        const ng = GEOM[nc];
        svgContent += `<text x="${ng.labelPos[0]}" y="${ng.labelPos[1]}" class="q-state-neighbor-label">${nc}</text>`;
      });
      svgContent += `<text x="${tg.labelPos[0]}" y="${tg.labelPos[1]}" class="q-state-target-label">${target.code}</text>`;
    }

    // Stage badge text
    const stageModeText =
      quiz.hiddenStyle === "silhouette"
        ? quiz.hintLevel >= 2
          ? "シルエット＋隣接州チラ見せ中"
          : "周囲完全非表示 · シルエット単独"
        : quiz.hintLevel >= 3
          ? "周辺マスク · 2段階周囲公開中"
          : quiz.hintLevel >= 2
            ? "周辺マスク · 隣接州のみ公開中"
            : "周囲の州をすべて隠しています";

    const potentialPts = Math.max(40, 100 - quiz.hintLevel * 20);
    const regionObj = REGIONS[target.region];

    // Hint log entries
    const hintLogs = [];
    if (quiz.hintLevel >= 1) {
      hintLogs.push(
        `<div class="hint-item"><strong>ヒント1（地域）：</strong>${escHtml(regionObj.nameJa)}（${escHtml(target.subregion)}） ／ 陸続きの隣接州：<strong>${n1.length}州</strong></div>`
      );
    }
    if (quiz.hintLevel >= 2) {
      hintLogs.push(
        isIsland
          ? `<div class="hint-item"><strong>ヒント2（周辺公開）：</strong>本土48州と陸続きではない飛び地（極北または太平洋の島々）！全米枠での位置を表示しました。</div>`
          : `<div class="hint-item"><strong>ヒント2（隣接州チラ見せ）：</strong>直接国境を接する ${n1.length}州 のシルエットをめくりました！</div>`
      );
    }
    if (quiz.hintLevel >= 3) {
      hintLogs.push(
        `<div class="hint-item"><strong>ヒント3（州都＆愛称）：</strong>州都は <strong>${escHtml(target.capitalJa)}</strong> ／ 愛称は「${escHtml(target.nicknameJa)}」</div>`
      );
    }

    body.innerHTML = `
      <div class="quiz-grid-visual">
        <div class="quiz-stage-wrap is-fog-mode">
          <div class="quiz-stage-overlay-bar">
            <span class="stage-badge">${escHtml(stageModeText)}</span>
            ${
              quiz.hiddenStyle === "spotlight"
                ? `<button type="button" class="stage-outline-toggle ${quiz.showNationOutline ? "is-on" : ""}" id="btn-toggle-outline">
                    米国輪郭枠: ${quiz.showNationOutline ? "ON" : "OFF"}
                  </button>`
                : ""
            }
          </div>
          <svg
            class="quiz-stage-svg ${isZoomStage ? "is-zoom-stage" : ""}"
            viewBox="${viewBoxStr}"
            role="img"
            aria-label="周囲の州を隠したアメリカ州シルエット問題"
          >${svgContent}</svg>
        </div>

        <div class="quiz-question-panel">
          <div class="quiz-prompt-box">
            <p class="quiz-prompt-eyebrow">HIDDEN NEIGHBORS QUIZ · 周りを隠して出題</p>
            <h3 class="quiz-prompt-text">ここは何州でしょう？</h3>
            <p class="quiz-prompt-sub">
              ${
                quiz.hiddenStyle === "spotlight"
                  ? "周りの州を霧で隠しています。形と配置から推理しよう！迷ったら段階ヒントで隣接州を少しずつめくれます。"
                  : "周囲を一切見せず、州のシルエットだけを拡大表示しています。形の特徴だけで見抜けるかな？"
              }
            </p>
          </div>

          ${
            !quiz.answered
              ? `<div class="hint-drawer">
                  <div class="hint-drawer-head">
                    <span class="hint-drawer-title">段階ヒント（周りの州を少しずつめくる）</span>
                    <span class="hint-pts-note">現在正解で +${potentialPts}pt</span>
                  </div>
                  <div class="hint-actions">
                    <button type="button" class="hint-btn ${quiz.hintLevel >= 1 ? "is-used" : ""}" data-hint-step="1" ${quiz.hintLevel >= 1 ? "disabled" : ""}>
                      1. 地域＆隣接数 (-20pt)
                    </button>
                    <button type="button" class="hint-btn ${quiz.hintLevel >= 2 ? "is-used" : ""}" data-hint-step="2" ${quiz.hintLevel >= 2 ? "disabled" : ""}>
                      2. 隣接州の輪郭をチラ見せ (-20pt)
                    </button>
                    <button type="button" class="hint-btn ${quiz.hintLevel >= 3 ? "is-used" : ""}" data-hint-step="3" ${quiz.hintLevel >= 3 ? "disabled" : ""}>
                      3. さらに周囲＋州都ヒント (-20pt)
                    </button>
                  </div>
                  ${hintLogs.length ? `<div class="hint-log">${hintLogs.join("")}</div>` : ""}
                </div>`
              : ""
          }

          ${renderAnswerArea(q)}
          ${quiz.answered ? renderFeedbackBanner(q) : ""}
        </div>
      </div>
    `;

    bindQuizQuestionEvents(body, q);
  }

  /* ---- MODE 2: NORMAL FULL-MAP HIGHLIGHT 4-CHOICE ---- */
  function renderFullMapQuestion(body, q) {
    const target = q.state;
    const tg = GEOM[target.code];

    let svgContent = "";
    STATES.forEach((st) => {
      const g = GEOM[st.code];
      let cls = "q-light-state";
      if (st.code === target.code) {
        if (quiz.answered) {
          cls += quiz.lastResult && quiz.lastResult.isCorrect ? " is-answer-true" : " is-highlight";
        } else {
          cls += " is-highlight";
        }
      }
      svgContent += `<path d="${g.d}" class="${cls}" />`;
    });

    // Draw a crisp leader indicator for tiny East Coast states so they are unmistakably clear
    if (tg.calloutPos) {
      const [cx, cy] = tg.centroid;
      const [lx, ly] = tg.calloutPos;
      svgContent += `<line x1="${cx}" y1="${cy}" x2="${lx}" y2="${ly}" stroke="#c43e2f" stroke-width="1.8" />`;
      svgContent += `<circle cx="${lx}" cy="${ly}" r="11" fill="#c43e2f" stroke="#ffffff" stroke-width="2" />`;
      svgContent += `<text x="${lx}" y="${ly}" class="q-state-target-label">${quiz.answered ? target.code : "?"}</text>`;
    } else if (quiz.answered) {
      svgContent += `<text x="${tg.labelPos[0]}" y="${tg.labelPos[1]}" class="q-state-target-label">${target.code}</text>`;
    }

    body.innerHTML = `
      <div class="quiz-grid-visual">
        <div class="quiz-stage-wrap">
          <div class="quiz-stage-overlay-bar">
            <span class="stage-badge">通常マップ問題 · 全50州表示</span>
          </div>
          <svg
            class="quiz-stage-svg"
            viewBox="${VIEWBOX.x} ${VIEWBOX.y} ${VIEWBOX.width} ${VIEWBOX.height}"
            role="img"
            aria-label="赤い州を当てる通常アメリカ50州地図問題"
          >${svgContent}</svg>
        </div>

        <div class="quiz-question-panel">
          <div class="quiz-prompt-box">
            <p class="quiz-prompt-eyebrow">STANDARD MAP QUIZ · 通常の地図問題</p>
            <h3 class="quiz-prompt-text">地図上で赤く塗られた州はどこでしょう？</h3>
            <p class="quiz-prompt-sub">周りの州との位置関係を見ながら答えよう。小さな東部州には赤い「？」ピンが付きます。</p>
          </div>

          ${renderAnswerArea(q)}
          ${quiz.answered ? renderFeedbackBanner(q) : ""}
        </div>
      </div>
    `;

    bindQuizQuestionEvents(body, q);
  }

  /* ---- MODE 3: BLANK MAP TAP QUIZ ---- */
  function renderBlankTapQuestion(body, q) {
    const target = q.state;
    const regionObj = REGIONS[target.region];

    // Allow zooming into the compact Northeast / Mid-Atlantic corridor so tiny states are effortless to tap
    const vb = quiz.blankEastZoom ? "730 35 260 300" : `${VIEWBOX.x} ${VIEWBOX.y} ${VIEWBOX.width} ${VIEWBOX.height}`;

    let svgContent = "";
    STATES.forEach((st) => {
      const g = GEOM[st.code];
      let cls = "q-light-state";
      if (!quiz.answered) cls += " is-clickable";
      if (quiz.answered) {
        if (st.code === target.code) cls += " is-answer-true";
        else if (st.code === quiz.blankWrongClicked) cls += " is-picked-wrong";
      }
      svgContent += `<path d="${g.d}" class="${cls}" data-tap-code="${st.code}" tabindex="${quiz.answered ? -1 : 0}" role="button" aria-label="地図上の州を選択" />`;
    });

    // Unlabeled easy-tap callout targets for tiny East Coast states (NO text shown before answering!)
    STATES.forEach((st) => {
      const g = GEOM[st.code];
      if (!g.calloutPos) return;
      const [cx, cy] = g.centroid;
      const [lx, ly] = g.calloutPos;
      let circleFill = "#fffdf8";
      let circleStroke = "#506076";
      let textFill = "#162438";
      if (quiz.answered) {
        if (st.code === target.code) {
          circleFill = "#1f7a52";
          circleStroke = "#ffffff";
          textFill = "#ffffff";
        } else if (st.code === quiz.blankWrongClicked) {
          circleFill = "#e09a4b";
          circleStroke = "#7a4208";
          textFill = "#ffffff";
        }
      }
      svgContent += `<line x1="${cx}" y1="${cy}" x2="${lx}" y2="${ly}" stroke="#607288" stroke-width="1" pointer-events="none" />`;
      svgContent += `<circle cx="${lx}" cy="${ly}" r="11" fill="${circleFill}" stroke="${circleStroke}" stroke-width="1.4" style="cursor:${quiz.answered ? "default" : "pointer"}" data-tap-code="${st.code}" />`;
      if (quiz.answered) {
        svgContent += `<text x="${lx}" y="${ly}" font-family="JetBrains Mono, monospace" font-size="9.5" font-weight="700" fill="${textFill}" text-anchor="middle" dominant-baseline="central" pointer-events="none">${st.code}</text>`;
      }
    });

    if (quiz.answered) {
      const tg = GEOM[target.code];
      if (!tg.calloutPos) {
        svgContent += `<text x="${tg.labelPos[0]}" y="${tg.labelPos[1]}" class="q-state-target-label">${target.code}</text>`;
      }
      if (quiz.blankWrongClicked && quiz.blankWrongClicked !== target.code) {
        const wg = GEOM[quiz.blankWrongClicked];
        if (!wg.calloutPos) {
          svgContent += `<text x="${wg.labelPos[0]}" y="${wg.labelPos[1]}" class="q-state-target-label">${quiz.blankWrongClicked}</text>`;
        }
      }
    }

    body.innerHTML = `
      <div class="quiz-grid-fullmap">
        <div class="quiz-prompt-box" style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:12px;">
          <div>
            <p class="quiz-prompt-eyebrow">BLANK MAP PINPOINT · 白地図クリック問題</p>
            <h3 class="quiz-prompt-text">「${escHtml(target.nameJa)}（${escHtml(target.nameEn)}）」を白地図からクリックしよう！</h3>
            <p class="quiz-prompt-sub">
              ${
                quiz.blankRegionHint
                  ? `ヒント：<strong>${escHtml(regionObj.nameJa)}（${escHtml(target.subregion)}）</strong>・州都は ${escHtml(target.capitalJa)} です。`
                  : "小さな東部州は海側の白い丸ピンからもクリックできます（文字は伏せてあります）。"
              }
            </p>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            ${
              !quiz.answered && !quiz.blankRegionHint
                ? `<button type="button" class="hint-btn" id="btn-blank-hint">地域ヒント (-20pt)</button>`
                : ""
            }
            <button type="button" class="btn btn-secondary btn-sm" id="btn-blank-east-zoom">
              ${quiz.blankEastZoom ? "全米表示に戻す" : "東部エリアを拡大 🔍"}
            </button>
          </div>
        </div>

        <div class="quiz-stage-wrap">
          <svg
            class="quiz-stage-svg"
            viewBox="${vb}"
            role="img"
            aria-label="白地図から指定されたアメリカ州を選ぶ問題"
          >${svgContent}</svg>
        </div>

        ${quiz.answered ? renderFeedbackBanner(q) : ""}
      </div>
    `;

    const hintBtn = body.querySelector("#btn-blank-hint");
    if (hintBtn) {
      hintBtn.addEventListener("click", () => {
        quiz.blankRegionHint = true;
        quiz.hintLevel = 1;
        renderQuiz();
      });
    }

    const zoomBtn = body.querySelector("#btn-blank-east-zoom");
    if (zoomBtn) {
      zoomBtn.addEventListener("click", () => {
        quiz.blankEastZoom = !quiz.blankEastZoom;
        renderQuiz();
      });
    }

    if (!quiz.answered) {
      body.querySelectorAll("[data-tap-code]").forEach((el) => {
        el.addEventListener("click", () => {
          const pickedCode = el.getAttribute("data-tap-code");
          if (!pickedCode || quiz.answered) return;
          const isCorrect = pickedCode === target.code;
          quiz.blankWrongClicked = isCorrect ? null : pickedCode;
          const pickedState = STATE_BY_CODE[pickedCode];
          commitAnswer(
            isCorrect,
            isCorrect ? target.nameJa : `選んだ州：${pickedState ? pickedState.nameJa : pickedCode}`
          );
        });
      });
    }

    bindFeedbackEvents(body, q);
  }

  /* ---- MODE 4 & 5: STATE CAPITAL & TRIVIA / POSTAL CODE ---- */
  function renderTextQuizQuestion(body, q) {
    const showMiniShape = quiz.mode === "capital" && q.subtype === "state-to-capital";

    body.innerHTML = `
      <div class="quiz-text-card">
        <div class="quiz-clue-hero">
          <div>
            <p class="quiz-clue-badge">${escHtml(q.eyebrow)}</p>
            <h3 class="quiz-clue-title">${escHtml(q.prompt)}</h3>
          </div>
          ${
            showMiniShape
              ? `<div class="quiz-clue-mini-svg">${buildMiniStateSvg(q.state.code, "#f2c879", "#ffffff")}</div>`
              : ""
          }
        </div>

        ${renderAnswerArea(q)}
        ${quiz.answered ? renderFeedbackBanner(q) : ""}
      </div>
    `;

    bindQuizQuestionEvents(body, q);
  }

  /* ---- SHARED ANSWER AREA & FEEDBACK ---- */
  function renderAnswerArea(q) {
    const useInput =
      quiz.answerFormat === "input" &&
      (quiz.mode === "hidden" || quiz.mode === "fullmap" || quiz.mode === "trivia");

    if (useInput) {
      return `
        <div>
          <form class="type-answer-form" id="quiz-type-form">
            <label class="sr-only" for="quiz-type-input">州名を入力</label>
            <input
              type="text"
              id="quiz-type-input"
              class="type-answer-input"
              placeholder="州名を入力（例：カリフォルニア / California / CA）"
              autocomplete="off"
              ${quiz.answered ? "disabled" : ""}
              value="${quiz.answered && quiz.lastResult ? escHtml(quiz.lastResult.userLabel || "") : ""}"
            />
            <button type="submit" class="btn btn-primary" ${quiz.answered ? "disabled" : ""}>解答する</button>
          </form>
          <p class="type-answer-note">日本語名（「州」省略可）・英語名・2文字郵便コードのいずれでも正解判定されます。</p>
        </div>
      `;
    }

    const keys = ["A", "B", "C", "D"];
    const buttonsHtml = q.options
      .map((opt, idx) => {
        let cls = "choice-btn";
        if (quiz.answered) {
          if (opt.isCorrect) cls += " is-correct";
          else if (quiz.lastResult && quiz.lastResult.pickedIdx === idx) cls += " is-wrong";
        }
        return `
          <button type="button" class="${cls}" data-choice-idx="${idx}" ${quiz.answered ? "disabled" : ""}>
            <span class="choice-key">${keys[idx]}</span>
            <span class="choice-label-wrap">
              <span class="choice-main">${escHtml(opt.label)}</span>
              <span class="choice-sub">${escHtml(opt.sub)}</span>
            </span>
          </button>
        `;
      })
      .join("");

    return `<div class="choices-grid">${buttonsHtml}</div>`;
  }

  function renderFeedbackBanner(q) {
    const st = q.state;
    const ok = quiz.lastResult && quiz.lastResult.isCorrect;
    const pts = quiz.lastResult ? quiz.lastResult.earnedPts : 0;
    const extraNote = quiz.lastResult && quiz.lastResult.extraNote ? `（${escHtml(quiz.lastResult.extraNote)}）` : "";
    const isLast = quiz.index >= quiz.questions.length - 1;

    return `
      <div class="quiz-feedback ${ok ? "is-correct" : "is-wrong"}">
        <div class="feedback-head">
          <span class="feedback-verdict">
            ${ok ? `◎ 正解！ +${pts}pt` : `✕ 惜しい！${extraNote}`}
          </span>
          <span class="code-badge">${st.code}</span>
        </div>
        <p class="feedback-meta">
          <strong>${escHtml(st.nameJa)}（${escHtml(st.nameEn)}）</strong> ／ 州都：<strong>${escHtml(st.capitalJa)}</strong>（${escHtml(st.capitalEn)}） ／ 愛称：${escHtml(st.nicknameJa)}
        </p>
        <p class="feedback-tip"><strong>覚え方のコツ：</strong>${escHtml(st.shapeTip)}</p>
        <div class="feedback-actions">
          <button type="button" class="btn btn-primary btn-sm" id="quiz-next-btn">
            ${isLast ? "結果を見る →" : "次の問題へ →"}
          </button>
          <button type="button" class="btn btn-secondary btn-sm" data-open-modal="${st.code}">
            この州の図鑑を開く
          </button>
          <button type="button" class="btn btn-ghost btn-sm" data-speak="${escHtml(st.nameEn)}">
            🔊 発音を聞く
          </button>
        </div>
      </div>
    `;
  }

  function commitAnswer(isCorrect, extraNote, pickedIdx, userLabel) {
    if (quiz.answered) return;
    const q = quiz.questions[quiz.index];
    quiz.answered = true;

    const earnedPts = isCorrect ? Math.max(40, 100 - quiz.hintLevel * 20) : 0;
    if (isCorrect) {
      quiz.correct += 1;
      quiz.score += earnedPts;
      quiz.streak += 1;
      saveBestStreak(quiz.streak);
      if (!quiz.correctCodes.includes(q.state.code)) quiz.correctCodes.push(q.state.code);
    } else {
      quiz.streak = 0;
      if (!quiz.missedCodes.includes(q.state.code)) quiz.missedCodes.push(q.state.code);
    }

    quiz.lastResult = { isCorrect, earnedPts, extraNote, pickedIdx, userLabel };
    renderQuiz();
  }

  function bindQuizQuestionEvents(body, q) {
    // Outline toggle (spotlight mode)
    const outlineBtn = body.querySelector("#btn-toggle-outline");
    if (outlineBtn) {
      outlineBtn.addEventListener("click", () => {
        quiz.showNationOutline = !quiz.showNationOutline;
        renderQuiz();
      });
    }

    // Progressive hints
    body.querySelectorAll("[data-hint-step]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const step = parseInt(btn.getAttribute("data-hint-step"), 10);
        if (step > quiz.hintLevel) {
          quiz.hintLevel = step;
          renderQuiz();
        }
      });
    });

    // 4-choice buttons
    body.querySelectorAll("[data-choice-idx]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = parseInt(btn.getAttribute("data-choice-idx"), 10);
        const opt = q.options[idx];
        if (!opt) return;
        commitAnswer(opt.isCorrect, opt.isCorrect ? "" : `あなたの解答：${opt.label}`, idx);
      });
    });

    // Type-in form
    const typeForm = body.querySelector("#quiz-type-form");
    if (typeForm) {
      const input = body.querySelector("#quiz-type-input");
      if (input && !quiz.answered) {
        window.setTimeout(() => input.focus({ preventScroll: true }), 40);
      }
      typeForm.addEventListener("submit", (e) => {
        e.preventDefault();
        if (!input || quiz.answered) return;
        const val = input.value.trim();
        if (!val) return;
        const ok = matchesStateAnswer(val, q.state);
        commitAnswer(ok, ok ? "" : `入力：${val}`, -1, val);
      });
    }

    bindFeedbackEvents(body, q);
  }

  function bindFeedbackEvents(body) {
    const nextBtn = body.querySelector("#quiz-next-btn");
    if (nextBtn) {
      nextBtn.addEventListener("click", () => {
        quiz.index += 1;
        resetQuestionStep();
        renderQuiz();
      });
    }
    body.querySelectorAll("[data-open-modal]").forEach((btn) => {
      btn.addEventListener("click", () => openStateModal(btn.getAttribute("data-open-modal")));
    });
    body.querySelectorAll("[data-speak]").forEach((btn) => {
      btn.addEventListener("click", () => speakEnglish(btn.getAttribute("data-speak")));
    });
  }

  function renderQuizSummary(body) {
    const total = quiz.questions.length || 1;
    const acc = Math.round((quiz.correct / total) * 100);
    let rank = "C";
    let msg = "まずは地図やそっくり州ラボで形の特徴をチェックして再挑戦しよう！";
    if (acc >= 95) {
      rank = "S";
      msg = "驚異のアメリカ50州マスター！周囲を隠しても見抜く圧倒的な地理感覚です。";
    } else if (acc >= 80) {
      rank = "A";
      msg = "素晴らしいスコア！あと数州を押さえれば全50州完全制覇が目の前です。";
    } else if (acc >= 60) {
      rank = "B";
      msg = "順調に身についています！間違えた州を復習ボタンで一気に定着させましょう。";
    }

    const missedHtml = quiz.missedCodes.length
      ? `<div class="summary-missed-box">
          <p class="summary-missed-title">今回間違えた州（クリックで図鑑を確認）</p>
          <div class="summary-missed-chips">
            ${quiz.missedCodes
              .map((c) => {
                const st = STATE_BY_CODE[c];
                return `<button type="button" class="missed-chip" data-open-modal="${c}">${escHtml(st.nameJa)} (${c})</button>`;
              })
              .join("")}
          </div>
        </div>`
      : "";

    const newMasterCandidates = quiz.correctCodes.filter((c) => !masteredSet.has(c));

    body.innerHTML = `
      <div class="quiz-summary">
        <div class="summary-rank">${rank}</div>
        <h3 class="summary-title">${escHtml(QUIZ_MODE_LABELS[quiz.mode])} 結果発表</h3>
        <p class="summary-sub">${escHtml(msg)}</p>

        <div class="summary-stats-grid">
          <div class="summary-stat">
            <span class="summary-stat-val">${quiz.correct} / ${total}</span>
            <span class="summary-stat-lbl">正解数</span>
          </div>
          <div class="summary-stat">
            <span class="summary-stat-val">${acc}%</span>
            <span class="summary-stat-lbl">正答率</span>
          </div>
          <div class="summary-stat">
            <span class="summary-stat-val">${quiz.score} pt</span>
            <span class="summary-stat-lbl">獲得スコア</span>
          </div>
        </div>

        ${missedHtml}

        <div class="summary-actions">
          <button type="button" class="btn btn-primary" id="summary-retry-btn">もう一度挑戦する ↻</button>
          ${
            quiz.missedCodes.length
              ? `<button type="button" class="btn btn-navy" id="summary-retry-missed">間違えた ${quiz.missedCodes.length}州 だけ復習する</button>`
              : ""
          }
          ${
            newMasterCandidates.length
              ? `<button type="button" class="btn btn-secondary" id="summary-save-mastered">正解した ${newMasterCandidates.length}州 を習得済みに登録 ✓</button>`
              : ""
          }
        </div>
      </div>
    `;

    const retryBtn = body.querySelector("#summary-retry-btn");
    if (retryBtn) retryBtn.addEventListener("click", () => startQuiz());

    const retryMissed = body.querySelector("#summary-retry-missed");
    if (retryMissed) {
      const codes = quiz.missedCodes.slice();
      retryMissed.addEventListener("click", () => startQuiz(codes));
    }

    const saveMasterBtn = body.querySelector("#summary-save-mastered");
    if (saveMasterBtn) {
      saveMasterBtn.addEventListener("click", () => {
        newMasterCandidates.forEach((c) => masteredSet.add(c));
        saveMastered();
        renderAtlasMap();
        renderAtlasInspector();
        renderDirectory();
        saveMasterBtn.textContent = "習得済みに登録しました ✓";
        saveMasterBtn.disabled = true;
      });
    }

    body.querySelectorAll("[data-open-modal]").forEach((btn) => {
      btn.addEventListener("click", () => openStateModal(btn.getAttribute("data-open-modal")));
    });
  }

  /* ------------------------------------------------------------------------
     INTERACTIVE 50-STATE ATLAS MAP & INSPECTOR
     ------------------------------------------------------------------------ */
  function getAtlasStateFill(st) {
    if (atlasColorMode === "region") {
      const map = {
        northeast: "#7da8c2",
        midwest: "#89b99b",
        south: "#dfb084",
        west: "#c592a2"
      };
      return map[st.region] || "#d7d0c0";
    }

    if (atlasColorMode === "population") {
      if (st.populationM >= 15) return "#1e4b7a";
      if (st.populationM >= 8) return "#3d73a8";
      if (st.populationM >= 4) return "#76a2cb";
      if (st.populationM >= 1.8) return "#aecae3";
      return "#d8e6f2";
    }

    if (atlasColorMode === "area") {
      if (st.areaKm2 >= 350000) return "#8d431e";
      if (st.areaKm2 >= 220000) return "#bb6b39";
      if (st.areaKm2 >= 140000) return "#d99d68";
      if (st.areaKm2 >= 70000) return "#ebd0a7";
      return "#f5e8d0";
    }

    if (atlasColorMode === "timezone") {
      if (st.timezone.startsWith("東部")) return "#5f8db4";
      if (st.timezone.startsWith("中部")) return "#76ab88";
      if (st.timezone.startsWith("山岳")) return "#d39759";
      if (st.timezone.startsWith("太平洋")) return "#b57a8f";
      return "#8d7eb5";
    }

    if (atlasColorMode === "mastery") {
      return masteredSet.has(st.code) ? "#4f9b74" : "#e3dccb";
    }

    return "#dcd3c0";
  }

  function renderAtlasLegend() {
    const el = document.getElementById("atlas-legend");
    if (!el) return;

    const legends = {
      region: [
        ["#7da8c2", "北東部 (9州)"],
        ["#89b99b", "中西部 (12州)"],
        ["#dfb084", "南部 (16州)"],
        ["#c592a2", "西部 (13州)"],
        ["#c43e2f", "選択中の州"]
      ],
      population: [
        ["#1e4b7a", "1,500万人〜"],
        ["#3d73a8", "800万〜1,500万"],
        ["#76a2cb", "400万〜800万"],
        ["#aecae3", "180万〜400万"],
        ["#d8e6f2", "〜180万人"]
      ],
      area: [
        ["#8d431e", "35万km²〜（日本同等以上）"],
        ["#bb6b39", "22万〜35万km²"],
        ["#d99d68", "14万〜22万km²"],
        ["#ebd0a7", "7万〜14万km²"],
        ["#f5e8d0", "〜7万km²"]
      ],
      timezone: [
        ["#5f8db4", "東部時間 (EST)"],
        ["#76ab88", "中部時間 (CST)"],
        ["#d39759", "山岳部時間 (MST)"],
        ["#b57a8f", "太平洋時間 (PST)"],
        ["#8d7eb5", "アラスカ / ハワイ時間"]
      ],
      mastery: [
        ["#4f9b74", `習得済み (${masteredSet.size}州)`],
        ["#e3dccb", `学習中 (${STATES.length - masteredSet.size}州)`]
      ]
    };

    const items = legends[atlasColorMode] || [];
    el.innerHTML = items
      .map(
        ([color, label]) =>
          `<span class="legend-item"><span class="legend-swatch" style="background:${color}"></span>${escHtml(label)}</span>`
      )
      .join("");
  }

  function renderAtlasMap() {
    const svg = document.getElementById("atlas-svg");
    if (!svg) return;

    const selectedNeighbors = new Set(getNeighbors1(atlasSelectedCode));
    let html = "";

    // 1) State polygons
    STATES.forEach((st) => {
      const g = GEOM[st.code];
      const fill = getAtlasStateFill(st);
      const isSelected = st.code === atlasSelectedCode;
      const isNeighbor = selectedNeighbors.has(st.code);
      const isDimmed = atlasRegionSpotlight && st.region !== atlasRegionSpotlight && !isSelected;

      const classes = ["atlas-state-path"];
      if (isSelected) classes.push("is-selected");
      else if (isNeighbor) classes.push("is-neighbor");
      if (isDimmed) classes.push("is-dimmed");

      html += `<path
        d="${g.d}"
        fill="${fill}"
        class="${classes.join(" ")}"
        data-atlas-code="${st.code}"
        tabindex="0"
        role="button"
        aria-label="${escHtml(st.nameJa)}（${escHtml(st.nameEn)}）を選択"
      />`;
    });

    // 2) Labels & Northeast callout badges
    if (atlasShowLabels) {
      STATES.forEach((st) => {
        const g = GEOM[st.code];
        const isSelected = st.code === atlasSelectedCode;
        if (g.calloutPos) {
          const [cx, cy] = g.centroid;
          const [lx, ly] = g.calloutPos;
          html += `<line x1="${cx}" y1="${cy}" x2="${lx - 13}" y2="${ly}" class="atlas-callout-line" />`;
          html += `<rect x="${lx - 14}" y="${ly - 9}" width="28" height="18" class="atlas-callout-box ${isSelected ? "is-selected" : ""}" data-atlas-code="${st.code}" />`;
          html += `<text x="${lx}" y="${ly}" class="atlas-callout-text ${isSelected ? "is-selected" : ""}">${st.code}</text>`;
        } else {
          html += `<text x="${g.labelPos[0]}" y="${g.labelPos[1]}" class="atlas-state-label ${isSelected ? "is-selected" : ""}">${st.code}</text>`;
        }
      });
    }

    svg.innerHTML = html;
    renderAtlasLegend();

    // Bind hover & click
    const frame = document.getElementById("atlas-map-frame");
    const tooltip = document.getElementById("atlas-tooltip");

    svg.querySelectorAll("[data-atlas-code]").forEach((el) => {
      const code = el.getAttribute("data-atlas-code");
      const st = STATE_BY_CODE[code];

      el.addEventListener("click", () => {
        atlasRegionSpotlight = null;
        atlasSelectedCode = code;
        renderAtlasMap();
        renderAtlasInspector();
      });

      el.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          atlasRegionSpotlight = null;
          atlasSelectedCode = code;
          renderAtlasMap();
          renderAtlasInspector();
        }
      });

      el.addEventListener("mousemove", (e) => {
        if (!tooltip || !frame) return;
        const rect = frame.getBoundingClientRect();
        const x = Math.min(rect.width - 90, Math.max(90, e.clientX - rect.left));
        const y = Math.max(46, e.clientY - rect.top);
        tooltip.style.left = `${x}px`;
        tooltip.style.top = `${y}px`;
        tooltip.innerHTML = `<strong>${escHtml(st.nameJa)} (${st.code})</strong><br/>州都：${escHtml(st.capitalJa)} ／ ${escHtml(REGIONS[st.region].nameJa)}`;
        tooltip.hidden = false;
      });

      el.addEventListener("mouseleave", () => {
        if (tooltip) tooltip.hidden = true;
      });
    });
  }

  function buildStateDetailMarkup(st, isModal) {
    const reg = REGIONS[st.region];
    const neighbors = getNeighbors1(st.code);
    const isMastered = masteredSet.has(st.code);
    const capitalDiffers = st.capitalEn.toLowerCase() !== st.largestCityEn.toLowerCase();

    return `
      <div class="inspector-top">
        <div>
          <div class="inspector-code-row">
            <span class="code-badge">${st.code}</span>
            <span class="region-tag" data-region="${st.region}">${escHtml(reg.nameJa)} · ${escHtml(st.subregion)}</span>
            <span style="font-family:var(--font-mono); font-size:0.74rem; color:var(--ink-muted);">第${st.admittedOrder}州 (${st.admittedYear})</span>
          </div>
          <h3 class="inspector-name-ja">${escHtml(st.nameJa)}</h3>
          <p class="inspector-name-en">
            <span>${escHtml(st.nameEn)}</span>
            <button type="button" class="speak-btn" data-speak="${escHtml(st.nameEn)}">🔊 発音</button>
          </p>
        </div>
        <div class="inspector-silhouette" title="${escHtml(st.nameJa)}の単独シルエット">
          ${buildMiniStateSvg(st.code, "#d94b3b", "#fff8eb")}
        </div>
      </div>

      <div class="inspector-facts">
        <div class="fact-cell">
          <span class="fact-label">州都（Capital）</span>
          <span class="fact-val">${escHtml(st.capitalJa)}</span>
          <span class="fact-sub">${escHtml(st.capitalEn)}</span>
          ${capitalDiffers ? `<span class="capital-trap-badge">州都 ≠ 最大都市</span>` : ""}
        </div>
        <div class="fact-cell">
          <span class="fact-label">最大都市</span>
          <span class="fact-val">${escHtml(st.largestCityJa)}</span>
          <span class="fact-sub">${escHtml(st.largestCityEn)}</span>
        </div>
        <div class="fact-cell">
          <span class="fact-label">公式愛称</span>
          <span class="fact-val">${escHtml(st.nicknameJa)}</span>
          <span class="fact-sub">${escHtml(st.nicknameEn)}</span>
        </div>
        <div class="fact-cell">
          <span class="fact-label">広さ・人口目安</span>
          <span class="fact-val">${st.areaKm2.toLocaleString("ja-JP")} km² / 約${st.populationM}百万人</span>
          <span class="fact-sub">${escHtml(st.jpComparison)}</span>
        </div>
      </div>

      <div class="inspector-block">
        <h4 class="inspector-block-title">形と位置の覚え方（周辺隠しクイズ攻略メモ）</h4>
        <div class="inspector-tip-box">${escHtml(st.shapeTip)}</div>
      </div>

      <div class="inspector-block">
        <h4 class="inspector-block-title">豆知識・歴史・文化（${escHtml(st.timezone)}）</h4>
        <p class="inspector-trivia">${escHtml(st.trivia)}</p>
      </div>

      <div class="inspector-block">
        <h4 class="inspector-block-title">代表的な名所・特徴</h4>
        <div class="tag-row">
          ${st.highlights.map((h) => `<span class="highlight-tag">${escHtml(h)}</span>`).join("")}
        </div>
      </div>

      <div class="inspector-block">
        <h4 class="inspector-block-title">陸続きで隣接する州（${neighbors.length}州）</h4>
        <div class="tag-row">
          ${
            neighbors.length
              ? neighbors
                  .map((nc) => {
                    const ns = STATE_BY_CODE[nc];
                    return `<button type="button" class="neighbor-chip" data-jump-state="${nc}">${escHtml(ns.shortJa)} (${nc})</button>`;
                  })
                  .join("")
              : `<span class="highlight-tag">なし（本土48州と陸続きではない飛び地・島嶼）</span>`
          }
        </div>
      </div>

      <div class="inspector-actions">
        <button type="button" class="btn btn-secondary btn-sm mastery-btn ${isMastered ? "is-mastered" : ""}" data-toggle-master="${st.code}">
          ${isMastered ? "✓ 習得済み（クリックで解除）" : "習得済みにする"}
        </button>
        ${
          isModal
            ? `<button type="button" class="btn btn-navy btn-sm" data-view-on-atlas="${st.code}">地図上で位置を見る</button>`
            : `<button type="button" class="btn btn-navy btn-sm" data-practice-single="${st.code}">この州を周辺隠しで確認</button>`
        }
      </div>
    `;
  }

  function bindDetailHandlers(container, isModal) {
    container.querySelectorAll("[data-speak]").forEach((btn) => {
      btn.addEventListener("click", () => speakEnglish(btn.getAttribute("data-speak")));
    });

    container.querySelectorAll("[data-jump-state]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const nextCode = btn.getAttribute("data-jump-state");
        if (isModal) {
          openStateModal(nextCode);
        } else {
          atlasSelectedCode = nextCode;
          renderAtlasMap();
          renderAtlasInspector();
        }
      });
    });

    container.querySelectorAll("[data-toggle-master]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const code = btn.getAttribute("data-toggle-master");
        if (masteredSet.has(code)) masteredSet.delete(code);
        else masteredSet.add(code);
        saveMastered();
        renderAtlasMap();
        renderAtlasInspector();
        renderDirectory();
        renderFlashcard();
        if (isModal) openStateModal(code);
      });
    });

    container.querySelectorAll("[data-view-on-atlas]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const code = btn.getAttribute("data-view-on-atlas");
        closeStateModal();
        atlasSelectedCode = code;
        atlasRegionSpotlight = null;
        renderAtlasMap();
        renderAtlasInspector();
        const sec = document.getElementById("atlas");
        if (sec) sec.scrollIntoView({ behavior: "smooth" });
      });
    });

    container.querySelectorAll("[data-practice-single]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const code = btn.getAttribute("data-practice-single");
        setQuizMode("hidden");
        startQuiz([code, ...pickSmartDistractors(STATE_BY_CODE[code], 4).map((s) => s.code)]);
        const sec = document.getElementById("quiz");
        if (sec) sec.scrollIntoView({ behavior: "smooth" });
      });
    });
  }

  function renderAtlasInspector() {
    const el = document.getElementById("atlas-inspector");
    if (!el) return;
    const st = STATE_BY_CODE[atlasSelectedCode] || STATES[0];
    el.innerHTML = buildStateDetailMarkup(st, false);
    bindDetailHandlers(el, false);
  }

  /* ------------------------------------------------------------------------
     REGIONS & TRICKY PAIRS LAB
     ------------------------------------------------------------------------ */
  function renderRegionsAndPairs() {
    const regEl = document.getElementById("regions-grid");
    if (regEl) {
      regEl.innerHTML = Object.values(REGIONS)
        .map(
          (r) => `
        <article class="region-card">
          <div class="region-card-head">
            <h3 class="region-card-title">
              <span class="region-card-swatch" style="background:${r.color}"></span>
              ${escHtml(r.nameJa)}
            </h3>
            <span class="region-card-count">${r.count}州 · ${escHtml(r.nameEn)}</span>
          </div>
          <p class="region-card-desc">${escHtml(r.summary)}</p>
          <ul class="region-sub-list">
            ${r.subgroups.map((sg) => `<li>• ${escHtml(sg)}</li>`).join("")}
          </ul>
          <div class="region-card-actions">
            <button type="button" class="btn btn-secondary btn-sm" data-highlight-region="${r.id}">地図で強調</button>
            <button type="button" class="btn btn-navy btn-sm" data-quiz-region="${r.id}">この地域でクイズ</button>
          </div>
        </article>
      `
        )
        .join("");

      regEl.querySelectorAll("[data-highlight-region]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const rid = btn.getAttribute("data-highlight-region");
          atlasRegionSpotlight = rid;
          atlasColorMode = "region";
          const firstInRegion = STATES.find((s) => s.region === rid);
          if (firstInRegion) atlasSelectedCode = firstInRegion.code;
          syncAtlasColorPills();
          renderAtlasMap();
          renderAtlasInspector();
          document.getElementById("atlas").scrollIntoView({ behavior: "smooth" });
        });
      });

      regEl.querySelectorAll("[data-quiz-region]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const rid = btn.getAttribute("data-quiz-region");
          quiz.region = rid;
          const sel = document.getElementById("quiz-region-select");
          if (sel) sel.value = rid;
          startQuiz();
          document.getElementById("quiz").scrollIntoView({ behavior: "smooth" });
        });
      });
    }

    const pairsEl = document.getElementById("tricky-pairs-grid");
    if (pairsEl) {
      pairsEl.innerHTML = TRICKY_PAIRS.map((pair) => {
        const shapesHtml = pair.codes
          .map((code) => {
            const st = STATE_BY_CODE[code];
            return `
              <button type="button" class="pair-shape-box" data-open-modal="${code}">
                ${buildMiniStateSvg(code, "#d94b3b", "#fff8eb")}
                <div class="pair-shape-cap">${escHtml(st.shortJa)} (${code})</div>
              </button>
            `;
          })
          .join("");

        return `
          <article class="pair-card">
            <div>
              <h4 class="pair-title">${escHtml(pair.title)}</h4>
              <p class="pair-sub">${escHtml(pair.subtitle)}</p>
            </div>
            <div class="pair-shapes">${shapesHtml}</div>
            <p class="pair-tip">${escHtml(pair.tip)}</p>
          </article>
        `;
      }).join("");

      pairsEl.querySelectorAll("[data-open-modal]").forEach((btn) => {
        btn.addEventListener("click", () => openStateModal(btn.getAttribute("data-open-modal")));
      });
    }
  }

  /* ------------------------------------------------------------------------
     50-STATE DIRECTORY & FLASHCARDS
     ------------------------------------------------------------------------ */
  function renderDirectory() {
    const grid = document.getElementById("directory-grid");
    const countEl = document.getElementById("directory-result-count");
    if (!grid) return;

    const q = dirSearchQuery.trim().toLowerCase();
    let list = STATES.filter((st) => {
      if (dirRegionFilter !== "all" && st.region !== dirRegionFilter) return false;
      if (!q) return true;
      const haystack = [
        st.code,
        st.nameJa,
        st.nameEn,
        st.capitalJa,
        st.capitalEn,
        st.largestCityJa,
        st.nicknameJa,
        st.nicknameEn,
        st.subregion,
        ...st.highlights
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });

    list = list.slice().sort((a, b) => {
      if (dirSortBy === "admitted") return a.admittedOrder - b.admittedOrder;
      if (dirSortBy === "population") return b.populationM - a.populationM;
      if (dirSortBy === "area") return b.areaKm2 - a.areaKm2;
      if (dirSortBy === "unmastered") {
        const am = masteredSet.has(a.code) ? 1 : 0;
        const bm = masteredSet.has(b.code) ? 1 : 0;
        if (am !== bm) return am - bm;
      }
      return a.nameEn.localeCompare(b.nameEn);
    });

    if (countEl) {
      countEl.textContent = `${list.length} / ${STATES.length} 州を表示中（習得済み：${masteredSet.size}州）`;
    }

    if (list.length === 0) {
      grid.innerHTML = `<p style="grid-column:1/-1; color:var(--ink-muted); padding:24px 0;">条件に一致する州が見つかりませんでした。検索語を変えてお試しください。</p>`;
      return;
    }

    grid.innerHTML = list
      .map((st) => {
        const isMastered = masteredSet.has(st.code);
        const reg = REGIONS[st.region];
        return `
          <button type="button" class="state-card ${isMastered ? "is-mastered" : ""}" data-open-modal="${st.code}">
            <div class="state-card-top">
              <div>
                <div style="display:flex; align-items:center; gap:6px; margin-bottom:3px;">
                  <span class="code-badge">${st.code}</span>
                  <span class="region-tag" data-region="${st.region}">${escHtml(reg.nameJa)}</span>
                </div>
                <h3 class="state-card-title">${escHtml(st.nameJa)}</h3>
                <span class="state-card-en">${escHtml(st.nameEn)}</span>
              </div>
              <div class="state-card-mini">${buildMiniStateSvg(st.code, "#d94b3b", "#fff8eb")}</div>
            </div>
            <div class="state-card-meta">
              <span>州都：<strong>${escHtml(st.capitalJa)}</strong></span>
              <span>愛称：${escHtml(st.nicknameJa)}</span>
            </div>
            <div class="state-card-foot">
              <span>第${st.admittedOrder}州 · ${st.admittedYear}年</span>
              ${isMastered ? `<span class="mastered-pill">✓ 習得済み</span>` : `<span>詳細を見る →</span>`}
            </div>
          </button>
        `;
      })
      .join("");

    grid.querySelectorAll("[data-open-modal]").forEach((card) => {
      card.addEventListener("click", () => openStateModal(card.getAttribute("data-open-modal")));
    });
  }

  function rebuildFlashcardDeck(shouldShuffle) {
    const sel = document.getElementById("fc-region-select");
    const filter = sel ? sel.value : "all";
    let list;
    if (filter === "unmastered") {
      list = STATES.filter((s) => !masteredSet.has(s.code));
      if (!list.length) list = STATES.slice();
    } else if (REGIONS[filter]) {
      list = STATES.filter((s) => s.region === filter);
    } else {
      list = STATES.slice();
    }
    fcDeck = shouldShuffle ? shuffle(list) : list;
    fcIndex = 0;
    fcFlipped = false;
    renderFlashcard();
  }

  function renderFlashcard() {
    const stage = document.getElementById("fc-stage");
    const counter = document.getElementById("fc-counter");
    const masterBtn = document.getElementById("fc-master-btn");
    const flipBtn = document.getElementById("fc-flip-btn");
    if (!stage || !fcDeck.length) return;

    const st = fcDeck[fcIndex % fcDeck.length];
    const n1 = getNeighbors1(st.code);
    const isMastered = masteredSet.has(st.code);

    if (counter) counter.textContent = `${(fcIndex % fcDeck.length) + 1} / ${fcDeck.length}`;
    if (masterBtn) {
      masterBtn.textContent = isMastered ? "✓ 習得済み（解除）" : "覚えた！ ✓";
      masterBtn.classList.toggle("is-mastered", isMastered);
    }
    if (flipBtn) flipBtn.textContent = fcFlipped ? "表面（シルエット）に戻す" : "答えをめくる";

    stage.innerHTML = `
      <div>
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
          <span class="region-tag" data-region="${st.region}">${escHtml(REGIONS[st.region].nameJa)} · 隣接${n1.length}州</span>
          <span style="font-size:0.77rem; color:var(--ink-muted);">${fcFlipped ? "裏面（解説）" : "表面（クリックで答え表示）"}</span>
        </div>
        <div class="flashcard-svg-box">
          ${buildMiniStateSvg(st.code, fcFlipped ? "#239662" : "#d94b3b", "#fff8eb")}
        </div>
      </div>
      ${
        fcFlipped
          ? `<div class="flashcard-answer-panel">
              <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:4px;">
                <strong style="font-family:var(--font-serif); font-size:1.3rem;">${escHtml(st.nameJa)}（${escHtml(st.nameEn)}）</strong>
                <span class="code-badge">${st.code}</span>
              </div>
              <p style="margin:0 0 6px; font-size:0.86rem;">
                州都：<strong>${escHtml(st.capitalJa)}</strong>（${escHtml(st.capitalEn)}） ／ 愛称：${escHtml(st.nicknameJa)}
              </p>
              <p style="margin:0; font-size:0.83rem; color:var(--ink-secondary);">${escHtml(st.shapeTip)}</p>
            </div>`
          : `<div style="text-align:center; padding:8px 0;">
              <p style="margin:0; font-family:var(--font-serif); font-size:1.15rem; font-weight:700;">このシルエットは何州でしょう？</p>
              <p style="margin:4px 0 0; font-size:0.82rem; color:var(--ink-muted);">カードをクリックすると州名・州都・覚え方が表示されます</p>
            </div>`
      }
    `;
  }

  /* ------------------------------------------------------------------------
     STATE DETAIL MODAL
     ------------------------------------------------------------------------ */
  function openStateModal(code) {
    const st = STATE_BY_CODE[code];
    const backdrop = document.getElementById("state-modal-backdrop");
    const content = document.getElementById("state-modal-content");
    if (!st || !backdrop || !content) return;

    content.innerHTML = buildStateDetailMarkup(st, true);
    bindDetailHandlers(content, true);
    backdrop.hidden = false;
    document.body.style.overflow = "hidden";
  }

  function closeStateModal() {
    const backdrop = document.getElementById("state-modal-backdrop");
    if (!backdrop) return;
    backdrop.hidden = true;
    document.body.style.overflow = "";
  }

  /* ------------------------------------------------------------------------
     EVENT WIRING & INITIALIZATION
     ------------------------------------------------------------------------ */
  function setQuizMode(mode) {
    quiz.mode = mode;
    document.querySelectorAll("[data-quiz-mode]").forEach((btn) => {
      const active = btn.getAttribute("data-quiz-mode") === mode;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", String(active));
    });
    syncQuizConfigVisibility();
  }

  function syncAtlasColorPills() {
    document.querySelectorAll("[data-map-mode]").forEach((btn) => {
      btn.classList.toggle("is-active", btn.getAttribute("data-map-mode") === atlasColorMode);
    });
  }

  function bindGlobalEvents() {
    // Mobile nav toggle
    const navToggle = document.getElementById("nav-toggle");
    const siteNav = document.getElementById("site-nav");
    if (navToggle && siteNav) {
      navToggle.addEventListener("click", () => {
        const open = siteNav.classList.toggle("is-open");
        navToggle.setAttribute("aria-expanded", String(open));
      });
      siteNav.querySelectorAll("a").forEach((link) => {
        link.addEventListener("click", () => {
          siteNav.classList.remove("is-open");
          navToggle.setAttribute("aria-expanded", "false");
        });
      });
    }

    // Hero CTA & Preview
    const heroStart = document.getElementById("hero-start-hidden-quiz");
    if (heroStart) {
      heroStart.addEventListener("click", () => {
        setQuizMode("hidden");
        startQuiz();
      });
    }

    const previewNext = document.getElementById("hero-preview-next");
    if (previewNext) {
      previewNext.addEventListener("click", () => {
        heroPreviewIdx = (heroPreviewIdx + 1) % HERO_SAMPLE_CODES.length;
        heroPreviewRevealed = false;
        renderHeroPreview();
      });
    }

    const previewReveal = document.getElementById("hero-preview-reveal");
    if (previewReveal) {
      previewReveal.addEventListener("click", () => {
        const code = HERO_SAMPLE_CODES[heroPreviewIdx % HERO_SAMPLE_CODES.length];
        if (heroPreviewRevealed) {
          openStateModal(code);
        } else {
          heroPreviewRevealed = true;
          renderHeroPreview();
        }
      });
    }

    // Quiz Mode Tabs
    document.querySelectorAll("[data-quiz-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        setQuizMode(btn.getAttribute("data-quiz-mode"));
        startQuiz();
      });
    });

    // Quiz Config Controls
    const regionSel = document.getElementById("quiz-region-select");
    if (regionSel) {
      regionSel.addEventListener("change", () => {
        quiz.region = regionSel.value;
        startQuiz();
      });
    }

    const countSel = document.getElementById("quiz-count-select");
    if (countSel) {
      countSel.addEventListener("change", () => {
        quiz.count = parseInt(countSel.value, 10) || 10;
        startQuiz();
      });
    }

    document.querySelectorAll("[data-hidden-style]").forEach((btn) => {
      btn.addEventListener("click", () => {
        quiz.hiddenStyle = btn.getAttribute("data-hidden-style");
        document.querySelectorAll("[data-hidden-style]").forEach((b) => {
          b.classList.toggle("is-active", b === btn);
        });
        renderQuiz();
      });
    });

    document.querySelectorAll("[data-answer-format]").forEach((btn) => {
      btn.addEventListener("click", () => {
        quiz.answerFormat = btn.getAttribute("data-answer-format");
        document.querySelectorAll("[data-answer-format]").forEach((b) => {
          b.classList.toggle("is-active", b === btn);
        });
        renderQuiz();
      });
    });

    const restartBtn = document.getElementById("quiz-restart-btn");
    if (restartBtn) restartBtn.addEventListener("click", () => startQuiz());

    // Atlas Controls
    document.querySelectorAll("[data-map-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        atlasColorMode = btn.getAttribute("data-map-mode");
        atlasRegionSpotlight = null;
        syncAtlasColorPills();
        renderAtlasMap();
      });
    });

    const showLabelsChk = document.getElementById("atlas-show-labels");
    if (showLabelsChk) {
      showLabelsChk.addEventListener("change", () => {
        atlasShowLabels = showLabelsChk.checked;
        renderAtlasMap();
      });
    }

    const randomAtlasBtn = document.getElementById("atlas-random-state");
    if (randomAtlasBtn) {
      randomAtlasBtn.addEventListener("click", () => {
        const others = STATES.filter((s) => s.code !== atlasSelectedCode);
        const pick = others[Math.floor(Math.random() * others.length)];
        if (pick) {
          atlasSelectedCode = pick.code;
          atlasRegionSpotlight = null;
          renderAtlasMap();
          renderAtlasInspector();
        }
      });
    }

    // Study view switch (Directory vs Flashcards)
    document.querySelectorAll("[data-study-view]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const view = btn.getAttribute("data-study-view");
        document.querySelectorAll("[data-study-view]").forEach((b) => {
          const active = b === btn;
          b.classList.toggle("is-active", active);
          b.setAttribute("aria-selected", String(active));
        });
        document.getElementById("study-view-cards").hidden = view !== "cards";
        document.getElementById("study-view-flashcards").hidden = view !== "flashcards";
        if (view === "flashcards" && !fcDeck.length) {
          rebuildFlashcardDeck(true);
        }
      });
    });

    // Directory search / filters / sort
    const searchInput = document.getElementById("state-search-input");
    const searchClear = document.getElementById("state-search-clear");
    if (searchInput) {
      searchInput.addEventListener("input", () => {
        dirSearchQuery = searchInput.value;
        if (searchClear) searchClear.hidden = !dirSearchQuery;
        renderDirectory();
      });
    }
    if (searchClear && searchInput) {
      searchClear.addEventListener("click", () => {
        searchInput.value = "";
        dirSearchQuery = "";
        searchClear.hidden = true;
        renderDirectory();
        searchInput.focus();
      });
    }

    document.querySelectorAll("[data-dir-region]").forEach((btn) => {
      btn.addEventListener("click", () => {
        dirRegionFilter = btn.getAttribute("data-dir-region");
        document.querySelectorAll("[data-dir-region]").forEach((b) => b.classList.toggle("is-active", b === btn));
        renderDirectory();
      });
    });

    const sortSel = document.getElementById("dir-sort-select");
    if (sortSel) {
      sortSel.addEventListener("change", () => {
        dirSortBy = sortSel.value;
        renderDirectory();
      });
    }

    // Flashcards controls
    const fcStage = document.getElementById("fc-stage");
    if (fcStage) {
      fcStage.addEventListener("click", () => {
        fcFlipped = !fcFlipped;
        renderFlashcard();
      });
      fcStage.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          fcFlipped = !fcFlipped;
          renderFlashcard();
        }
      });
    }

    const fcFlipBtn = document.getElementById("fc-flip-btn");
    if (fcFlipBtn) {
      fcFlipBtn.addEventListener("click", () => {
        fcFlipped = !fcFlipped;
        renderFlashcard();
      });
    }

    const fcPrevBtn = document.getElementById("fc-prev-btn");
    if (fcPrevBtn) {
      fcPrevBtn.addEventListener("click", () => {
        if (!fcDeck.length) return;
        fcIndex = (fcIndex - 1 + fcDeck.length) % fcDeck.length;
        fcFlipped = false;
        renderFlashcard();
      });
    }

    const fcNextBtn = document.getElementById("fc-next-btn");
    if (fcNextBtn) {
      fcNextBtn.addEventListener("click", () => {
        if (!fcDeck.length) return;
        fcIndex = (fcIndex + 1) % fcDeck.length;
        fcFlipped = false;
        renderFlashcard();
      });
    }

    const fcMasterBtn = document.getElementById("fc-master-btn");
    if (fcMasterBtn) {
      fcMasterBtn.addEventListener("click", () => {
        if (!fcDeck.length) return;
        const st = fcDeck[fcIndex % fcDeck.length];
        if (masteredSet.has(st.code)) masteredSet.delete(st.code);
        else masteredSet.add(st.code);
        saveMastered();
        renderAtlasMap();
        renderAtlasInspector();
        renderDirectory();
        renderFlashcard();
      });
    }

    const fcShuffleBtn = document.getElementById("fc-shuffle-btn");
    if (fcShuffleBtn) fcShuffleBtn.addEventListener("click", () => rebuildFlashcardDeck(true));

    const fcRegionSel = document.getElementById("fc-region-select");
    if (fcRegionSel) fcRegionSel.addEventListener("change", () => rebuildFlashcardDeck(false));

    // Modal close events
    const modalBackdrop = document.getElementById("state-modal-backdrop");
    const modalClose = document.getElementById("state-modal-close");
    if (modalClose) modalClose.addEventListener("click", closeStateModal);
    if (modalBackdrop) {
      modalBackdrop.addEventListener("click", (e) => {
        if (e.target === modalBackdrop) closeStateModal();
      });
    }

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeStateModal();
    });
  }

  function init() {
    updateHeroMetrics();
    renderHeroPreview();
    bindGlobalEvents();
    startQuiz();
    renderAtlasMap();
    renderAtlasInspector();
    renderRegionsAndPairs();
    renderDirectory();
    rebuildFlashcardDeck(true);

    if (typeof window.initUsAtlasVisitorCounter === "function") {
      window.initUsAtlasVisitorCounter();
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
