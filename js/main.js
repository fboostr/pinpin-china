// main.js —— 入口：选难度、开局、通关、重玩、换难度、读音开关
(function () {
  PP.Speaker.init();

  let game = null;
  let currentDiff = null;

  const startScreen = document.getElementById("start-screen");
  const winScreen = document.getElementById("win-screen");
  const topbar = document.getElementById("topbar");
  const gameEl = document.getElementById("game");

  function show(elem, visible) {
    elem.classList.toggle("hidden", !visible);
  }

  // 选难度卡片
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
      card.addEventListener("click", () => startGame(key));
      wrap.appendChild(card);
    }
  }

  function startGame(key) {
    if (game) game.destroy();
    currentDiff = key;
    show(startScreen, false);
    show(winScreen, false);
    show(topbar, true);
    show(gameEl, true);
    game = new PP.Game(key, onWin);
    game.start();
  }

  function onWin(stats) {
    const box = document.getElementById("win-stats");
    let html = `<p class="win-line">你认识了全部 ${stats.total} 个省级行政区，真厉害！🇨🇳</p>`;
    if (stats.diff.timer) {
      const m = Math.floor(stats.elapsed / 60);
      const s = stats.elapsed % 60;
      html +=
        `<div class="win-metrics">` +
        `<span>⏱️ 用时 ${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}</span>` +
        `<span>❌ 放错 ${stats.errors} 次</span>` +
        `</div>`;
    } else if (stats.diff.key === "medium") {
      html += `<div class="win-metrics"><span>❌ 放错 ${stats.errors} 次</span></div>`;
    }
    box.innerHTML = html;
    setTimeout(() => show(winScreen, true), 600);
  }

  function goHome() {
    if (game) game.destroy();
    game = null;
    show(winScreen, false);
    show(topbar, false);
    show(gameEl, false);
    show(startScreen, true);
  }

  // 按钮
  document.getElementById("btn-restart").addEventListener("click", () => startGame(currentDiff));
  document.getElementById("btn-home").addEventListener("click", goHome);
  document.getElementById("btn-again").addEventListener("click", () => startGame(currentDiff));
  document.getElementById("btn-change").addEventListener("click", goHome);

  const muteBtn = document.getElementById("btn-mute");
  muteBtn.addEventListener("click", () => {
    const muted = PP.Speaker.toggleMute();
    muteBtn.textContent = muted ? "🔇" : "🔊";
  });
  if (!PP.Speaker.supported) {
    muteBtn.classList.add("hidden");
  }

  buildCards();
})();
