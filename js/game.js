// game.js —— 游戏核心：拖拽吸附、难度流程、计时计分、关卡推进、完成判定
window.PP = window.PP || {};

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function fmtTime(sec) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

PP.Game = class {
  constructor(diffKey, onWin) {
    this.diff = PP.DIFFICULTIES[diffKey];
    this.onWin = onWin;
    this.byId = {};
    for (const p of window.MAP_DATA.provinces) this.byId[p.id] = p;

    this.placed = new Set();
    this.errors = 0;
    this.elapsed = 0;
    this.timerId = null;
    this.drag = null; // 当前拖拽状态

    // 大区分关：按既定顺序，过滤出真正有省份的区
    this.regions = PP.REGION_ORDER.filter((r) =>
      window.MAP_DATA.provinces.some((p) => p.region === r)
    );
    this.regionIndex = 0;
  }

  start() {
    PP.Render.buildBoard(this.diff);
    this._toggleStat("stat-timer", this.diff.timer);
    this._toggleStat("stat-errors", this.diff.timer);
    if (this.diff.timer) this._startTimer();
    this.loadLevel();
  }

  // 当前这一关需要拼的省份
  currentBatch() {
    if (this.diff.byRegion) {
      const r = this.regions[this.regionIndex];
      return window.MAP_DATA.provinces.filter((p) => p.region === r);
    }
    return window.MAP_DATA.provinces.slice();
  }

  loadLevel() {
    const batch = this.currentBatch();
    const remaining = batch.filter((p) => !this.placed.has(p.id));

    if (this.diff.byRegion) {
      PP.Render.highlightRegion(
        this.regions[this.regionIndex],
        batch.map((p) => p.id)
      );
    }

    const tray = document.getElementById("tray");
    tray.innerHTML = "";
    for (const p of shuffle(remaining)) {
      const piece = PP.Render.makeTrayPiece(p, this.diff);
      piece.addEventListener("pointerdown", (e) => this._onPointerDown(e, p));
      tray.appendChild(piece);
    }
    this._updateStats();
  }

  // ---- 拖拽 ----
  _onPointerDown(e, p) {
    e.preventDefault();
    if (this.drag) return;
    if (this.diff.speakOnPick) PP.Speaker.speak(p.name);

    const pieceEl = e.currentTarget;
    pieceEl.classList.add("dragging");
    const clone = PP.Render.makeDragClone(p);
    this._moveClone(clone, e.clientX, e.clientY);

    this.drag = { p, clone, pieceEl, moved: false };
    this._mv = (ev) => this._onPointerMove(ev);
    this._up = (ev) => this._onPointerUp(ev);
    window.addEventListener("pointermove", this._mv, { passive: false });
    window.addEventListener("pointerup", this._up);
    window.addEventListener("pointercancel", this._up);
  }

  _onPointerMove(e) {
    if (!this.drag) return;
    e.preventDefault();
    this.drag.moved = true;
    this._moveClone(this.drag.clone, e.clientX, e.clientY);
  }

  _onPointerUp(e) {
    if (!this.drag) return;
    const { p, clone, pieceEl } = this.drag;
    window.removeEventListener("pointermove", this._mv);
    window.removeEventListener("pointerup", this._up);
    window.removeEventListener("pointercancel", this._up);

    const board = PP.Render.board.getBoundingClientRect();
    const overBoard =
      e.clientX >= board.left &&
      e.clientX <= board.right &&
      e.clientY >= board.top &&
      e.clientY <= board.bottom;

    const at = PP.Render.screenToBoard(e.clientX, e.clientY);
    const dist = Math.hypot(at.x - p.centroid[0], at.y - p.centroid[1]);

    this.drag = null;

    if (dist <= this.diff.snap) {
      clone.remove();
      this._place(p, pieceEl);
    } else {
      // 放错：抖一下再消失；释放在棋盘上才算一次失误
      clone.classList.add("miss");
      setTimeout(() => clone.remove(), 300);
      pieceEl.classList.remove("dragging");
      // 仅当确实把拼块拖到棋盘上才算一次失误，托盘内随手放下不罚
      if (overBoard) {
        this.errors++;
        this._updateStats();
      }
    }
  }

  _moveClone(clone, x, y) {
    clone.style.left = x - clone._cx + "px";
    clone.style.top = y - clone._cy + "px";
  }

  // ---- 放置成功 ----
  _place(p, pieceEl) {
    this.placed.add(p.id);
    if (pieceEl) pieceEl.remove();
    PP.Render.placeProvince(p);
    if (this.diff.speakOnPlace) PP.Speaker.speak(p.name);
    this._updateStats();
    this._checkProgress();
  }

  _checkProgress() {
    if (this.diff.byRegion) {
      const batch = this.currentBatch();
      const done = batch.every((p) => this.placed.has(p.id));
      if (done) {
        if (this.regionIndex < this.regions.length - 1) {
          this.regionIndex++;
          this.loadLevel(); // 进入下一大区
        } else {
          this._win();
        }
      }
    } else if (this.placed.size === window.MAP_DATA.provinces.length) {
      this._win();
    }
  }

  _win() {
    this._stopTimer();
    PP.Render.celebrate();
    PP.Speaker.speak("全部拼好啦，你真棒！");
    if (this.onWin) {
      this.onWin({
        diff: this.diff,
        elapsed: this.elapsed,
        errors: this.errors,
        total: window.MAP_DATA.provinces.length,
      });
    }
  }

  // ---- 计时 ----
  _startTimer() {
    this._stopTimer();
    this.timerId = setInterval(() => {
      this.elapsed++;
      const elTimer = document.getElementById("stat-timer");
      if (elTimer) elTimer.textContent = "⏱️ " + fmtTime(this.elapsed);
    }, 1000);
  }

  _stopTimer() {
    if (this.timerId) clearInterval(this.timerId);
    this.timerId = null;
  }

  destroy() {
    this._stopTimer();
    if (this.drag) {
      window.removeEventListener("pointermove", this._mv);
      window.removeEventListener("pointerup", this._up);
      window.removeEventListener("pointercancel", this._up);
      if (this.drag.clone) this.drag.clone.remove();
      this.drag = null;
    }
  }

  // ---- 状态栏 ----
  _updateStats() {
    const elLevel = document.getElementById("stat-level");
    const elProg = document.getElementById("stat-progress");
    const elErr = document.getElementById("stat-errors");

    if (this.diff.byRegion) {
      const r = this.regions[this.regionIndex];
      const batch = this.currentBatch();
      const done = batch.filter((p) => this.placed.has(p.id)).length;
      elLevel.textContent = `第 ${this.regionIndex + 1}/${this.regions.length} 关 · ${r}`;
      elProg.textContent = `本关 ${done}/${batch.length}`;
    } else {
      elLevel.textContent = this.diff.emoji + " " + this.diff.label;
      elProg.textContent = `已拼 ${this.placed.size}/${window.MAP_DATA.provinces.length}`;
    }
    if (elErr) elErr.textContent = "❌ " + this.errors;
  }

  _toggleStat(id, show) {
    const elem = document.getElementById(id);
    if (elem) elem.classList.toggle("hidden", !show);
  }
};
