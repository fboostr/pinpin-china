// main.js —— 入口：选玩法/难度/省份、开局、通关、重玩、回主菜单、读音开关
(function () {
  PP.Speaker.init();

  let game = null;
  let currentDiff = null;     // 当前难度配置对象
  let currentDataset = null;  // 当前数据集（全国 / 某省）

  const startScreen = document.getElementById("start-screen");
  const difficultyScreen = document.getElementById("difficulty-screen");
  const provinceScreen = document.getElementById("province-screen");
  const winScreen = document.getElementById("win-screen");
  const topbar = document.getElementById("topbar");
  const gameEl = document.getElementById("game");

  function show(elem, visible) {
    elem.classList.toggle("hidden", !visible);
  }

  // 切换主界面：mode（首页选玩法）/ difficulty / province / game
  function showScreen(which) {
    show(startScreen, which === "mode");
    show(difficultyScreen, which === "difficulty");
    show(provinceScreen, which === "province");
    show(winScreen, false);
    show(topbar, which === "game");
    show(gameEl, which === "game");
  }

  // ---- 数据集：全国 / 某省，统一形状供 Game/Render 使用 ----
  function nationalDataset() {
    return {
      width: window.MAP_DATA.width,
      height: window.MAP_DATA.height,
      items: window.MAP_DATA.provinces,
      outline: null,
      nanhai: window.MAP_DATA.nanhai,
      byRegionCapable: true,
    };
  }
  function provinceDataset(adcode) {
    const p = window.PROVINCE_PUZZLES[adcode];
    return {
      width: p.width,
      height: p.height,
      items: p.pieces,
      outline: p.outline,
      nanhai: null,
      byRegionCapable: false,
      snap: p.snapHint, // 按省尺度自适应吸附
      name: p.name,
    };
  }

  // ---- 玩法卡（首页）----
  function buildModeCards() {
    const wrap = document.getElementById("mode-cards");
    wrap.innerHTML = "";
    const modes = [
      {
        key: "national",
        icon: '<svg viewBox="0 0 100 80" class="icon-china" aria-label="中国地图"><path d="M70,3 L86,8 L90,16 L88,22 L92,28 L86,30 L90,34 L86,38 L90,44 L88,50 L82,56 L74,60 L64,62 L54,60 L40,54 L28,46 L12,34 L4,22 L8,10 L22,4 L44,2 L60,2 Z" fill="#de2910" stroke="#c41e1e" stroke-width="0.5" stroke-linejoin="round"/><ellipse cx="62" cy="66" rx="5" ry="3" fill="#de2910"/><ellipse cx="94" cy="52" rx="3" ry="5" fill="#de2910" transform="rotate(-15,94,52)"/></svg>',
        label: "拼全国",
        desc: "把 34 个省级行政区拼回祖国版图，分三档难度"
      },
      {
        key: "province",
        icon: '<svg viewBox="0 0 48 48" class="icon-province" aria-label="分省地图"><rect x="4" y="6" width="32" height="28" rx="3" fill="none" stroke="#8bc34a" stroke-width="2.5" stroke-linejoin="round"/><path d="M4,14 L20,6 L36,14" fill="none" stroke="#8bc34a" stroke-width="2.5" stroke-linejoin="round"/><circle cx="20" cy="22" r="4" fill="#8bc34a"/><path d="M20,26 L20,34" stroke="#8bc34a" stroke-width="2.5" stroke-linecap="round"/><circle cx="20" cy="36" r="1.5" fill="#8bc34a"/><rect x="36" y="10" width="8" height="4" rx="1" fill="#8bc34a" opacity="0.5"/><rect x="36" y="16" width="8" height="4" rx="1" fill="#8bc34a" opacity="0.5"/><rect x="36" y="22" width="8" height="4" rx="1" fill="#8bc34a" opacity="0.5"/></svg>',
        label: "分省拼图",
        desc: "选一个省，把它的各个地级市拼成全省地图"
      },
    ];
    for (const m of modes) {
      const card = document.createElement("button");
      card.type = "button";
      card.className = "diff-card mode-card mode-" + m.key;
      card.innerHTML =
        `<div class="diff-emoji">${m.icon}</div>` +
        `<div class="diff-label">${m.label}</div>` +
        `<div class="diff-desc">${m.desc}</div>`;
      card.addEventListener("click", () =>
        showScreen(m.key === "national" ? "difficulty" : "province")
      );
      wrap.appendChild(card);
    }
  }

  // ---- 全国难度卡 ----
  function buildCards() {
    const wrap = document.getElementById("difficulty-cards");
    wrap.innerHTML = "";
    for (const key of ["easy", "medium", "hard"]) {
      const d = PP.DIFFICULTIES[key];
      const card = document.createElement("button");
      card.type = "button";
      card.className = "diff-card diff-" + key;
      card.innerHTML =
        `<div class="diff-emoji">${d.emoji}</div>` +
        `<div class="diff-label">${d.label}</div>` +
        `<div class="diff-age">${d.age}</div>` +
        `<div class="diff-desc">${d.desc}</div>`;
      card.addEventListener("click", () => startGame(d, nationalDataset()));
      wrap.appendChild(card);
    }
  }

  // ---- 省份选择网格 ----
  function buildProvinceGrid() {
    const wrap = document.getElementById("province-cards");
    wrap.innerHTML = "";
    const list = Object.values(window.PROVINCE_PUZZLES || {}).sort((a, b) =>
      String(a.id).localeCompare(String(b.id))
    );
    if (list.length === 0) {
      wrap.innerHTML = '<p class="tip">暂无分省数据，请先运行 tools/build-provinces.mjs。</p>';
      return;
    }
    for (const p of list) {
      const card = document.createElement("button");
      card.type = "button";
      card.className = "prov-card";
      card.dataset.id = p.id;
      card.innerHTML =
        `<div class="prov-name">${p.name}</div>` +
        `<div class="prov-count">${p.pieces.length} 个地市</div>`;
      card.addEventListener("click", () => startGame(PP.PROVINCE_DIFF, provinceDataset(p.id)));
      wrap.appendChild(card);
    }
  }

  function startGame(diff, dataset) {
    if (game) game.destroy();
    currentDiff = diff;
    currentDataset = dataset;
    showScreen("game");
    game = new PP.Game(diff, dataset, onWin);
    game.start();
  }

  function onWin(stats) {
    const box = document.getElementById("win-stats");
    const isProvince = !stats.dataset.byRegionCapable;
    let html = isProvince
      ? `<p class="win-line">你把 ${stats.dataset.name} 的 ${stats.total} 个地市都拼好啦！🎈</p>`
      : `<p class="win-line">你认识了全部 ${stats.total} 个省级行政区，真厉害！<svg class="win-china" viewBox="0 0 100 80" aria-label="中国地图"><path d="M70,3 L86,8 L90,16 L88,22 L92,28 L86,30 L90,34 L86,38 L90,44 L88,50 L82,56 L74,60 L64,62 L54,60 L40,54 L28,46 L12,34 L4,22 L8,10 L22,4 L44,2 L60,2 Z" fill="#de2910" stroke="#c41e1e" stroke-width="0.5" stroke-linejoin="round"/><ellipse cx="62" cy="66" rx="5" ry="3" fill="#de2910"/><ellipse cx="94" cy="52" rx="3" ry="5" fill="#de2910" transform="rotate(-15,94,52)"/></svg></p>`;
    if (stats.diff.timer) {
      const m = Math.floor(stats.elapsed / 60);
      const s = stats.elapsed % 60;
      html +=
        `<div class="win-metrics">` +
        `<span>⏱️ 用时 ${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}</span>` +
        `<span>❌ 放错 ${stats.errors} 次</span>` +
        `</div>`;
    } else if (stats.diff.key === "medium" || isProvince) {
      html += `<div class="win-metrics"><span>❌ 放错 ${stats.errors} 次</span></div>`;
    }
    box.innerHTML = html;
    setTimeout(() => show(winScreen, true), 600);
  }

  function goHome() {
    if (game) game.destroy();
    game = null;
    showScreen("mode");
  }

  // 按钮
  document.getElementById("btn-restart").addEventListener("click", () => startGame(currentDiff, currentDataset));
  document.getElementById("btn-home").addEventListener("click", goHome);
  document.getElementById("btn-again").addEventListener("click", () => startGame(currentDiff, currentDataset));
  document.getElementById("btn-change").addEventListener("click", goHome);
  document.getElementById("btn-back-diff").addEventListener("click", () => showScreen("mode"));
  document.getElementById("btn-back-prov").addEventListener("click", () => showScreen("mode"));

  const muteBtn = document.getElementById("btn-mute");
  muteBtn.addEventListener("click", () => {
    const muted = PP.Speaker.toggleMute();
    muteBtn.textContent = muted ? "🔇" : "🔊";
  });
  if (!PP.Speaker.supported) {
    muteBtn.classList.add("hidden");
  }

  buildModeCards();
  buildCards();
  buildProvinceGrid();
  showScreen("mode");
})();
