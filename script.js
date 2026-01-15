import { ThreeScene, VIS_STATE } from "./three-scene.js";

/** ---------- DOM ---------- */
const $ = (id) => document.getElementById(id);

const canvas = $("bg");
const scene = new ThreeScene(canvas);

const scorePanel = $("scorePanel");
const timeEl = $("timeValue");
const resultMsg = $("resultMsg");

const startBtn = $("startBtn");
const retryBtn = $("retryBtn");
const resetBtn = $("resetBtn");
const shareBtn = $("shareBtn");

const modeSelect = $("modeSelect");
const focusBtn = $("focusBtn");
const toast = $("toast");

const attemptsEl = $("attempts");
const bestEl = $("best");
const avgEl = $("avg");
const lastEl = $("last");
const badgeEl = $("qualityBadge");

const debugEl = $("debug");
const dbgState = $("dbgState");
const dbgDelay = $("dbgDelay");
const dbgFps = $("dbgFps");

/** ---------- GAME STATES ---------- */
const STATE = Object.freeze({
  IDLE: "IDLE",
  WAITING: "WAITING",
  READY: "READY",
  RESULT: "RESULT",
  ERROR: "ERROR",
});

const QUALITY = Object.freeze({
  ELITE: "ELITE",
  EXCELLENT: "EXCELLENT",
  GOOD: "GOOD",
  AVERAGE: "AVERAGE",
  SLOW: "SLOW",
  FALSE: "FALSE",
});

const QUALITY_META = {
  [QUALITY.ELITE]: { label: "Elite", css: "cool" },
  [QUALITY.EXCELLENT]: { label: "Excellent", css: "blue" },
  [QUALITY.GOOD]: { label: "Good", css: "blue" },
  [QUALITY.AVERAGE]: { label: "Average", css: "wait" },
  [QUALITY.SLOW]: { label: "Slow", css: "bad" },
  [QUALITY.FALSE]: { label: "False Start", css: "bad" },
};

/** ---------- MODE SETTINGS ---------- */
const MODES = {
  human: { min: 1200, max: 2600, fakeFlashes: 0 },
  athlete: { min: 800, max: 1700, fakeFlashes: 0 },
  elite: { min: 900, max: 2200, fakeFlashes: 1 },
  chaos: { min: 900, max: 2600, fakeFlashes: 2 },
};

/** ---------- SESSION STATS ---------- */
let attempts = 0;
let best = null;
let total = 0;
let last = null;

/** ---------- RUNTIME ---------- */
let state = STATE.IDLE;
let startTime = 0;
let timeoutId = null;
let plannedDelay = null;
let debugOn = false;
let focusOn = false;

/** ---------- Helpers ---------- */
function now() {
  return performance.now();
}

function setToast(message, ms = 1400) {
  toast.textContent = message;
  toast.classList.remove("hidden");
  clearTimeout(setToast._t);
  setToast._t = setTimeout(() => toast.classList.add("hidden"), ms);
}

function setBadge(q) {
  badgeEl.textContent = q ? QUALITY_META[q].label : "—";
}

function classify(reactionMs) {
  if (reactionMs < 200) return QUALITY.ELITE;
  if (reactionMs < 300) return QUALITY.EXCELLENT;
  if (reactionMs < 450) return QUALITY.GOOD;
  if (reactionMs < 700) return QUALITY.AVERAGE;
  return QUALITY.SLOW;
}

function resetScorePop() {
  scorePanel.classList.remove("pop");
  void scorePanel.offsetWidth; // reflow to restart animation
}

function updateStatsUI() {
  attemptsEl.textContent = attempts;
  bestEl.textContent = best == null ? "—" : `${best} ms`;
  avgEl.textContent =
    attempts === 0 ? "—" : `${Math.round(total / attempts)} ms`;
  lastEl.textContent = last == null ? "—" : `${last} ms`;
}

function setState(next) {
  state = next;
  dbgState.textContent = next;
  // map to visuals
  const v =
    next === STATE.IDLE
      ? VIS_STATE.IDLE
      : next === STATE.WAITING
      ? VIS_STATE.WAITING
      : next === STATE.READY
      ? VIS_STATE.READY
      : next === STATE.ERROR
      ? VIS_STATE.ERROR
      : VIS_STATE.RESULT;

  scene.setState(v);
}

function stopTimers() {
  if (timeoutId) {
    clearTimeout(timeoutId);
    timeoutId = null;
  }
}

/** ---------- Game flow ---------- */
function startGame() {
  if (
    !(state === STATE.IDLE || state === STATE.RESULT || state === STATE.ERROR)
  )
    return;

  stopTimers();
  resetScorePop();
  timeEl.textContent = "—";
  setBadge(null);

  setState(STATE.WAITING);
  resultMsg.innerHTML = `Hold steady… <b>wait for GO</b>.`;
  scene.setQuality("neutral");

  const mode = MODES[modeSelect.value] || MODES.human;
  plannedDelay = Math.round(mode.min + Math.random() * (mode.max - mode.min));
  dbgDelay.textContent = `${plannedDelay} ms`;

  // Optional fake flashes (Chaos / Elite) to increase difficulty but keep logic deterministic.
  const flashes = mode.fakeFlashes;
  if (flashes > 0) {
    for (let i = 0; i < flashes; i++) {
      const t = Math.round(plannedDelay * (0.25 + Math.random() * 0.4));
      setTimeout(() => {
        if (state !== STATE.WAITING) return;
        // a subtle “almost-go” flash, never starts timer
        scene.fakeGoPulse();
      }, t);
    }
  }

  timeoutId = setTimeout(() => {
    if (state !== STATE.WAITING) return;

    setState(STATE.READY);
    resultMsg.innerHTML = `<b>GO!</b> Click or press <b>Space/Enter</b>.`;
    startTime = now();
    scene.setQuality("ready");
    scene.scoreMomentKick(); // small anticipation kick
  }, plannedDelay);
}

function react() {
  if (state === STATE.WAITING) {
    stopTimers();
    setState(STATE.ERROR);
    timeEl.textContent = "—";
    setBadge(QUALITY.FALSE);
    resultMsg.textContent = "Too soon — false start.";
    scene.setQuality("bad");
    scene.onNewAttempt(null, false); // register false-start as attempt marker
    return;
  }

  if (state !== STATE.READY) return;

  const reaction = Math.round(now() - startTime);
  last = reaction;

  attempts += 1;
  total += reaction;

  const wasBest = best == null || reaction < best;
  best = wasBest ? reaction : best;

  const q = classify(reaction);
  setBadge(q);

  timeEl.textContent = reaction;

  resetScorePop();
  scorePanel.classList.add("pop");

  // message
  resultMsg.textContent =
    q === QUALITY.ELITE
      ? "Elite reflexes 🚀"
      : q === QUALITY.EXCELLENT
      ? "Excellent reaction"
      : q === QUALITY.GOOD
      ? "Good reaction"
      : q === QUALITY.AVERAGE
      ? "Average — you can do better"
      : "Slow — stay focused";

  updateStatsUI();
  setState(STATE.RESULT);

  // visuals sync
  scene.setQuality(q.toLowerCase());
  scene.onNewAttempt(reaction, wasBest);

  if (wasBest) {
    setToast("New Personal Best ✨");
  }
}

function retry() {
  // quick loop: go back to idle look but keep stats
  stopTimers();
  setState(STATE.IDLE);
  scene.setQuality("neutral");
  resultMsg.innerHTML = `Press <b>Start</b>, then react as soon as you see <b>GO</b>.`;
  resetScorePop();
  timeEl.textContent = "—";
  setBadge(null);
}

function resetAll() {
  stopTimers();
  attempts = 0;
  best = null;
  total = 0;
  last = null;
  updateStatsUI();
  setToast("Session reset");
  retry();
  scene.resetAttempts();
}

async function shareResult() {
  if (last == null) {
    setToast("Play once to share a result");
    return;
  }
  const payload = {
    title: "3D Reaction Timer",
    value: `${last} ms`,
    quality: badgeEl.textContent,
    best: best == null ? "—" : `${best} ms`,
    avg: attempts === 0 ? "—" : `${Math.round(total / attempts)} ms`,
    attempts: String(attempts),
  };

  const url = await scene.renderShareCard(payload);
  // download
  const a = document.createElement("a");
  a.href = url;
  a.download = `reaction-${last}ms.png`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setToast("Saved share card");
}

/** ---------- Input reliability ---------- */
function onPointerDown(e) {
  // ignore buttons and controls
  const tag = e.target.tagName;
  if (tag === "BUTTON" || tag === "SELECT" || tag === "OPTION") return;
  react();
}

/** ---------- Debug + Focus ---------- */
function toggleDebug() {
  debugOn = !debugOn;
  debugEl.classList.toggle("hidden", !debugOn);
  debugEl.setAttribute("aria-hidden", String(!debugOn));
  setToast(debugOn ? "Debug ON" : "Debug OFF", 900);
}

function toggleFocus() {
  focusOn = !focusOn;
  document.body.classList.toggle("focus", focusOn);
  focusBtn.setAttribute("aria-pressed", String(focusOn));
  scene.setFocusMode(focusOn);
  setToast(focusOn ? "Focus Mode ON" : "Focus Mode OFF", 900);
}

/** ---------- Wire up UI ---------- */
startBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  startGame();
});
retryBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  retry();
});
resetBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  resetAll();
});
shareBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  shareResult();
});

modeSelect.addEventListener("change", () => {
  setToast(`Mode: ${modeSelect.options[modeSelect.selectedIndex].text}`, 900);
});

focusBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  toggleFocus();
});

window.addEventListener("pointerdown", onPointerDown, { passive: true });
window.addEventListener("keydown", (e) => {
  if (e.code === "Space" || e.code === "Enter") {
    e.preventDefault();
    react();
  }
  if (e.key.toLowerCase() === "s") startGame();
  if (e.key.toLowerCase() === "r") retry();
  if (e.key.toLowerCase() === "f") toggleFocus();
  if (e.key.toLowerCase() === "d") toggleDebug();
});

/** ---------- FPS for debug ---------- */
let lastFpsT = now();
let frames = 0;
function fpsTick() {
  frames++;
  const t = now();
  if (t - lastFpsT >= 500) {
    const fps = Math.round((frames * 1000) / (t - lastFpsT));
    dbgFps.textContent = `${fps}`;
    frames = 0;
    lastFpsT = t;
  }
  requestAnimationFrame(fpsTick);
}
fpsTick();

/** ---------- init ---------- */
updateStatsUI();
retry();
