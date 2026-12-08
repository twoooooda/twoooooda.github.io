"use strict";

const TARGET = 200;
const STORAGE_KEY = "flip7-counter-v1";
const MIN_PLAYERS = 3;
const MAX_PLAYERS = 8;
const POINTS = [1, 5, 10];

const byId = (id) => document.getElementById(id);
const setup = byId("setup");
const gamePanel = byId("game-panel");
const players = byId("players");
const playerTemplate = byId("player-card");
const start = byId("start-game");
const finish = byId("finish-round");
const undo = byId("undo");
const roundHeading = byId("round-heading");
const resetDialog = byId("reset-dialog");
const renameDialog = byId("rename-dialog");
const winnerDialog = byId("winner-dialog");
const installDialog = byId("install-dialog");
const installNow = byId("install-now");
const countOptions = byId("count-options");

let state = { count: 4, game: null };
let cards = [];
let totals = [];
let editingPlayer = null;
let installPrompt = null;

const defaultName = (index) => `プレイヤー ${index + 1}`;
const zeroes = () => Array(state.count).fill(0);
const validScore = (points) => Number.isSafeInteger(points) && points >= 0;

function decodeState(raw) {
  if (!raw) return null;
  try {
    const saved = JSON.parse(raw);
    if (!Number.isInteger(saved.count) || saved.count < MIN_PLAYERS || saved.count > MAX_PLAYERS) return null;
    const game = saved.game;
    if (game === null) return saved;
    if (!game || !Array.isArray(game.names) || game.names.length !== saved.count) return null;
    if (!game.names.every((name) => typeof name === "string" && name.length <= 24)) return null;
    const validScores = (scores) => Array.isArray(scores) && scores.length === saved.count && scores.every(validScore);
    if (!validScores(game.pending) || !Array.isArray(game.rounds) || !game.rounds.every(validScores)) return null;
    if (!Array.isArray(game.history) || !game.history.every((entry) => {
      if (!entry) return false;
      if (entry.type === "round") return true;
      if (!Number.isInteger(entry.player) || entry.player < 0 || entry.player >= saved.count) return false;
      if (entry.type === "score") return POINTS.includes(entry.points);
      return entry.type === "correction" && validScore(entry.previous);
    })) return null;
    return saved;
  } catch {
    return null;
  }
}

function setStorageAvailability(available) {
  byId("storage-label").textContent = available ? "端末に自動保存" : "この端末では自動保存できません";
  byId("storage-label").parentElement.classList.toggle("unavailable", !available);
}

function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    setStorageAvailability(true);
  } catch {
    setStorageAvailability(false);
  }
}

function announce(message) {
  byId("announcement").textContent = message;
}

function buildCards() {
  players.replaceChildren();
  cards = Array.from({ length: state.count }, (_, index) => {
    const card = playerTemplate.content.firstElementChild.cloneNode(true);
    const edit = card.querySelector(".edit-player");
    const clearScore = card.querySelector(".clear-score");
    const buttons = Array.from(card.querySelectorAll("[data-points]"));
    edit.addEventListener("click", () => openRename(index));
    clearScore.addEventListener("click", () => clearRoundScore(index));
    for (const button of buttons) {
      button.addEventListener("click", () => addPoints(index, Number(button.dataset.points)));
    }
    players.append(card);
    return {
      card,
      name: card.querySelector(".player-name"),
      score: card.querySelector(".score"),
      progress: card.querySelector(".progress-fill"),
      roundScore: card.querySelector(".round-score"),
      edit,
      clearScore,
      buttons,
    };
  });
}

function render() {
  const game = state.game;
  const committed = zeroes();
  for (const round of game?.rounds ?? []) {
    round.forEach((points, index) => { committed[index] += points; });
  }
  const highScore = Math.max(...committed);
  const completed = highScore >= TARGET;
  const active = Boolean(game) && !completed;
  totals = committed.map((points, index) => points + (game?.pending[index] ?? 0));

  document.body.classList.toggle("game-started", Boolean(game));
  setup.hidden = Boolean(game);
  gamePanel.hidden = !game;
  byId("reset-game").hidden = !active;
  byId("new-game").hidden = !completed;
  byId("board-note").hidden = !active;
  finish.hidden = !active;
  undo.disabled = !game?.history.length;
  const lastAction = game?.history.at(-1)?.type;
  const undoLabels = {
    round: "ラウンド確定を元に戻す",
    score: "直前の加点を元に戻す",
    correction: "直前の得点訂正を元に戻す",
  };
  undo.setAttribute("aria-label", undoLabels[lastAction] ?? "元に戻す");
  if (game) {
    roundHeading.textContent = completed ? "ゲーム終了" : `ラウンド ${game.rounds.length + 1}`;
    byId("round-description").textContent = completed
      ? `確定 ${game.rounds.length}ラウンド ｜ ${state.count}人`
      : `${state.count}人でプレイ中`;
  }
  for (const radio of countOptions.querySelectorAll("input")) {
    radio.checked = Number(radio.value) === state.count;
  }

  players.dataset.count = state.count;
  if (cards.length !== state.count) buildCards();
  cards.forEach((view, index) => {
    const name = game?.names[index] ?? defaultName(index);
    const pending = game?.pending[index] ?? 0;
    const winner = completed && committed[index] === highScore;
    view.name.textContent = name;
    view.name.title = name;
    view.score.textContent = totals[index].toLocaleString("ja-JP");
    view.progress.style.width = `${Math.min(100, totals[index] / TARGET * 100)}%`;
    if (totals[index] < TARGET) view.card.classList.remove("threshold-flash");
    view.roundScore.textContent = winner ? "勝者" : active ? `今回 +${pending}` : "";
    view.roundScore.setAttribute("aria-label", winner ? "勝者" : active ? `このラウンドの入力 ${pending}点` : "");
    view.card.classList.toggle("is-winner", winner);
    view.edit.hidden = !game;
    view.edit.setAttribute("aria-label", `${name}の名前を変更`);
    view.clearScore.hidden = !active;
    view.clearScore.disabled = pending === 0;
    view.clearScore.setAttribute("aria-label", `${name}の今回を0点にする`);
    view.buttons.forEach((button) => {
      button.disabled = !active;
      button.setAttribute("aria-label", `${name}に${button.dataset.points}点を加算`);
    });
  });

  return { completed, highScore };
}

function addPoints(index, points) {
  if (!state.game || finish.hidden) return;
  const next = state.game.pending[index] + points;
  if (!updatePendingScore(index, next, { type: "score", player: index, points })) {
    announce("入力できる得点の上限です");
  }
}

function clearRoundScore(index) {
  const previous = state.game?.pending[index];
  if (!previous || finish.hidden) return;
  updatePendingScore(index, 0, { type: "correction", player: index, previous });
}

function updatePendingScore(index, points, historyEntry) {
  const game = state.game;
  const previous = totals[index];
  if (!validScore(previous - game.pending[index] + points)) return false;

  game.pending[index] = points;
  game.history.push(historyEntry);
  save();
  render();
  const reachedTarget = previous < TARGET && totals[index] >= TARGET;
  if (reachedTarget) {
    const card = cards[index].card;
    card.classList.remove("threshold-flash");
    void card.offsetWidth;
    card.classList.add("threshold-flash");
  }
  announce(`${game.names[index]}、今回${points}点、合計${totals[index]}点${reachedTarget ? "、200点に到達" : ""}`);
  return true;
}

function showWinners(highScore) {
  const winners = state.game.names.filter((_, index) => totals[index] === highScore);
  byId("winner-label").textContent = winners.length === 1 ? "勝者" : "同点首位";
  byId("winner-title").textContent = winners.join("、");
  byId("winner-score").textContent = highScore.toLocaleString("ja-JP");

  const confetti = winnerDialog.querySelector(".confetti");
  confetti.replaceChildren();
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
    const colors = ["#f6be70", "#f4849d", "#82b3a3", "#f9dcbd"];
    for (let index = 0; index < 34; index += 1) {
      const piece = document.createElement("i");
      piece.style.setProperty("--x", `${Math.random() * 100}%`);
      piece.style.setProperty("--drift", `${Math.random() * 160 - 80}px`);
      piece.style.setProperty("--duration", `${900 + Math.random() * 1000}ms`);
      piece.style.setProperty("--delay", `${Math.random() * 450}ms`);
      piece.style.setProperty("--color", colors[index % colors.length]);
      confetti.append(piece);
    }
  }
  winnerDialog.showModal();
}

function openRename(index) {
  editingPlayer = index;
  byId("name-input").value = state.game.names[index];
  renameDialog.showModal();
  byId("name-input").select();
}

function showSetup() {
  state.game = null;
  save();
  render();
  countOptions.querySelector(":checked").focus();
}

try {
  state = decodeState(localStorage.getItem(STORAGE_KEY)) ?? state;
} catch {
  setStorageAvailability(false);
}
render();

window.addEventListener("storage", (event) => {
  if (event.key !== STORAGE_KEY) return;
  const saved = decodeState(event.newValue);
  if (!saved) return;
  if (renameDialog.open) renameDialog.close();
  if (winnerDialog.open) winnerDialog.close();
  if (resetDialog.open) resetDialog.close();
  state = saved;
  render();
});

countOptions.addEventListener("change", (event) => {
  state.count = Number(event.target.value);
  save();
  render();
});

start.addEventListener("click", () => {
  state.game = {
    names: Array.from({ length: state.count }, (_, index) => defaultName(index)),
    rounds: [],
    pending: zeroes(),
    history: [],
  };
  save();
  render();
  roundHeading.focus();
});

finish.addEventListener("click", () => {
  const game = state.game;
  game.rounds.push(game.pending);
  game.pending = zeroes();
  game.history.push({ type: "round" });
  save();
  const { completed, highScore } = render();
  if (completed) {
    showWinners(highScore);
  } else {
    announce(`ラウンドを確定しました。ラウンド${game.rounds.length + 1}の得点を入力できます。`);
  }
});

undo.addEventListener("click", () => {
  const game = state.game;
  const entry = game.history.pop();
  if (!entry) return;
  if (entry.type === "round") {
    game.pending = game.rounds.pop();
    announce("ラウンド確定を元に戻しました");
  } else if (entry.type === "correction") {
    game.pending[entry.player] = entry.previous;
    announce(`${game.names[entry.player]}の得点訂正を元に戻しました。今回${entry.previous}点`);
  } else {
    game.pending[entry.player] -= entry.points;
    announce(`${game.names[entry.player]}の${entry.points}点の加算を元に戻しました`);
  }
  save();
  render();
});

byId("rename-form").addEventListener("submit", (event) => {
  if (event.submitter?.value === "cancel") return;
  event.preventDefault();
  const input = byId("name-input");
  const name = input.value.trim() || defaultName(editingPlayer);
  state.game.names[editingPlayer] = name;
  save();
  render();
  renameDialog.close();
});

byId("open-rules").addEventListener("click", () => byId("rules-dialog").showModal());
byId("open-install").addEventListener("click", () => installDialog.showModal());
byId("reset-game").addEventListener("click", () => resetDialog.showModal());
byId("confirm-reset").addEventListener("click", () => {
  resetDialog.close();
  showSetup();
});
byId("new-game").addEventListener("click", showSetup);
winnerDialog.addEventListener("close", () => byId("scoreboard-title").focus());

window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  installPrompt = event;
  installNow.hidden = false;
});
window.addEventListener("appinstalled", () => {
  installPrompt = null;
  byId("open-install").hidden = true;
  if (installDialog.open) installDialog.close();
});
installNow.addEventListener("click", async () => {
  const prompt = installPrompt;
  installPrompt = null;
  installNow.hidden = true;
  if (prompt) await prompt.prompt();
});
if (matchMedia("(display-mode: standalone)").matches || navigator.standalone) {
  byId("open-install").hidden = true;
}

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js?v=7").catch((error) => {
    console.warn("オフライン用ファイルを準備できませんでした。", error);
  });
}
