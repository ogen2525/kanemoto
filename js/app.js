import { RoomStore } from "./room-store.js";
import { SAMPLE_DECK } from "./sample-deck.js";

const store = new RoomStore();

// 読み手の接続が切れてから、自動で次の人へ進むまでの待ち時間
const OFFLINE_SKIP_MS = 8000;

// セッション（タブ）ごとに固有のプレイヤーIDを発行（複数タブでのテスト対応）
function getOrCreatePlayerId() {
  let id = sessionStorage.getItem("warattara_player_id");
  if (!id) {
    id = "p_" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
    sessionStorage.setItem("warattara_player_id", id);
  }
  return id;
}

const state = {
  playerId: null,
  roomCode: null,
  room: null,
  unsubscribe: null,
  stopPresence: null,
  offlineSkip: { key: null, timer: null },
  lastHandledEventId: null,
  deckEditorContext: "room",
  solo: {
    active: false,
    sourceDeck: null,
    shuffledDeck: [],
    cursor: 0,
    streak: 0,
    best: Number(localStorage.getItem("warattara_solo_best") || 0)
  }
};

// DOM References
const el = {
  modeIndicator: document.getElementById("mode-indicator"),
  localModeNotice: document.getElementById("local-mode-notice"),
  views: {
    home: document.getElementById("view-home"),
    lobby: document.getElementById("view-lobby"),
    game: document.getElementById("view-game"),
    result: document.getElementById("view-result"),
    solo: document.getElementById("view-solo"),
    soloResult: document.getElementById("view-solo-result")
  },
  // Home
  inputNickname: document.getElementById("input-nickname"),
  inputRoomCode: document.getElementById("input-room-code"),
  btnCreateRoom: document.getElementById("btn-create-room"),
  btnJoinRoom: document.getElementById("btn-join-room"),
  btnStartSolo: document.getElementById("btn-start-solo"),
  // Lobby
  lobbyRoomCode: document.getElementById("lobby-room-code"),
  btnCopyInvite: document.getElementById("btn-copy-invite"),
  btnLeaveLobby: document.getElementById("btn-leave-lobby"),
  lobbyPlayerCount: document.getElementById("lobby-player-count"),
  lobbyPlayerList: document.getElementById("lobby-player-list"),
  hostOnlyBadge: document.getElementById("host-only-badge"),
  settingLives: document.getElementById("setting-lives"),
  settingVisibility: document.getElementById("setting-visibility"),
  deckCountLabel: document.getElementById("deck-count-label"),
  btnOpenDeck: document.getElementById("btn-open-deck"),
  btnStartGame: document.getElementById("btn-start-game"),
  lobbyWaitMsg: document.getElementById("lobby-wait-msg"),
  // Game
  gameRoundNum: document.getElementById("game-round-num"),
  gameAliveCount: document.getElementById("game-alive-count"),
  gamePlayersStrip: document.getElementById("game-players-strip"),
  turnBanner: document.getElementById("turn-banner"),
  turnBannerText: document.getElementById("turn-banner-text"),
  cardReaderLabel: document.getElementById("card-reader-label"),
  cardIndexLabel: document.getElementById("card-index-label"),
  promptText: document.getElementById("prompt-text"),
  promptNote: document.getElementById("prompt-note"),
  promptNoteText: document.getElementById("prompt-note-text"),
  btnRevealCard: document.getElementById("btn-reveal-card"),
  readerControls: document.getElementById("reader-controls"),
  btnNextTurn: document.getElementById("btn-next-turn"),
  btnSelfLaugh: document.getElementById("btn-self-laugh"),
  btnReportLaugh: document.getElementById("btn-report-laugh"),
  // Result
  resultWinnerName: document.getElementById("result-winner-name"),
  resultLogList: document.getElementById("result-log-list"),
  resultRankingList: document.getElementById("result-ranking-list"),
  btnBackToLobby: document.getElementById("btn-back-to-lobby"),
  btnExitGame: document.getElementById("btn-exit-game"),
  // Solo
  soloStreakNum: document.getElementById("solo-streak-num"),
  soloBestNum: document.getElementById("solo-best-num"),
  soloCardProgress: document.getElementById("solo-card-progress"),
  soloPromptText: document.getElementById("solo-prompt-text"),
  soloPromptNote: document.getElementById("solo-prompt-note"),
  soloPromptNoteText: document.getElementById("solo-prompt-note-text"),
  btnSoloNext: document.getElementById("btn-solo-next"),
  btnSoloLaugh: document.getElementById("btn-solo-laugh"),
  btnSoloEditDeck: document.getElementById("btn-solo-edit-deck"),
  btnSoloExit: document.getElementById("btn-solo-exit"),
  soloResultKicker: document.getElementById("solo-result-kicker"),
  soloResultScore: document.getElementById("solo-result-score"),
  soloResultCaption: document.getElementById("solo-result-caption"),
  soloNewRecord: document.getElementById("solo-new-record"),
  soloOutPanel: document.getElementById("solo-out-panel"),
  soloOutPrompt: document.getElementById("solo-out-prompt"),
  soloOutNote: document.getElementById("solo-out-note"),
  btnSoloRetry: document.getElementById("btn-solo-retry"),
  btnSoloHome: document.getElementById("btn-solo-home"),
  // Modals & Overlays
  modalDeck: document.getElementById("modal-deck"),
  deckTextarea: document.getElementById("deck-textarea"),
  deckEditorCount: document.getElementById("deck-editor-count"),
  btnResetSampleDeck: document.getElementById("btn-reset-sample-deck"),
  btnSaveDeck: document.getElementById("btn-save-deck"),
  modalReport: document.getElementById("modal-report"),
  reportPlayerList: document.getElementById("report-player-list"),
  modalSetup: document.getElementById("modal-setup"),
  btnSetupHelp: document.getElementById("btn-setup-help"),
  laughFlash: document.getElementById("laugh-flash"),
  laughFlashName: document.getElementById("laugh-flash-name"),
  laughFlashDetail: document.getElementById("laugh-flash-detail"),
  toastContainer: document.getElementById("toast-container")
};

// Utilities
function generateRoomCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 4; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

function shuffleArray(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function showToast(message) {
  const toast = document.createElement("div");
  toast.className = "toast";
  toast.textContent = message;
  el.toastContainer.appendChild(toast);
  setTimeout(() => {
    toast.remove();
  }, 2600);
}

function switchView(viewName) {
  Object.entries(el.views).forEach(([key, node]) => {
    node.classList.toggle("active", key === viewName);
  });
}

function openModal(modalEl) {
  modalEl.classList.remove("hidden");
}

function closeModal(modalEl) {
  modalEl.classList.add("hidden");
}

function getPlayersArray(room) {
  const map = room?.players || {};
  return Object.values(map).sort((a, b) => (a.joinedAt || 0) - (b.joinedAt || 0));
}

function getAlivePlayers(room) {
  return getPlayersArray(room).filter((p) => (p.lives ?? 0) > 0);
}

function isOffline(player) {
  return player?.online === false;
}

function getRanking(room) {
  const players = getPlayersArray(room);
  const alive = players.filter((p) => p.lives > 0);
  const eliminated = players
    .filter((p) => p.lives <= 0)
    .sort((a, b) => (b.eliminatedAt || 0) - (a.eliminatedAt || 0));
  return [...alive, ...eliminated].map((p) => ({ id: p.id, name: p.name }));
}

function getCurrentReaderId(room) {
  const order = room?.game?.turnOrder || [];
  if (order.length === 0) return null;
  return order[room.game.turnIndex % order.length] || null;
}

function parsePromptEntry(entry) {
  if (entry && typeof entry === "object") {
    return {
      text: String(entry.text || "").trim(),
      note: String(entry.note || "").trim()
    };
  }
  const str = String(entry ?? "").trim();
  const sepIdx = str.search(/[|｜]/);
  if (sepIdx !== -1) {
    return {
      text: str.slice(0, sepIdx).trim(),
      note: str.slice(sepIdx + 1).trim()
    };
  }
  return { text: str, note: "" };
}

function formatPromptForEditor(entry) {
  const { text, note } = parsePromptEntry(entry);
  return note ? `${text} | ${note}` : text;
}

function getCurrentPrompt(room) {
  const deck = room?.game?.shuffledDeck || [];
  if (deck.length === 0) return { text: "お題がありません", note: "" };
  const idx = (room.game.deckCursor || 0) % deck.length;
  return parsePromptEntry(deck[idx]);
}

const FONT_SPEC = '400 32px "Dela Gothic One"';
let fontRenderSeq = 0;

function preloadDisplayFont(text, timeoutMs = 450) {
  if (!text || !document.fonts || typeof document.fonts.load !== "function") {
    return Promise.resolve();
  }
  const loadPromise = document.fonts.load(FONT_SPEC, text).catch(() => {});
  const timeoutPromise = new Promise((resolve) => setTimeout(resolve, timeoutMs));
  return Promise.race([loadPromise, timeoutPromise]);
}

function preloadUpcomingPrompts(deck, startIdx, count = 6) {
  if (!Array.isArray(deck) || deck.length === 0) return;
  let combined = "";
  const limit = Math.min(count, deck.length);
  for (let i = 0; i < limit; i++) {
    const entry = parsePromptEntry(deck[(startIdx + i) % deck.length]);
    combined += entry.text;
  }
  if (combined) {
    preloadDisplayFont(combined, 1200);
  }
}

function setPromptTextSafely(targetEl, text) {
  const mySeq = ++fontRenderSeq;
  targetEl.dataset.renderSeq = String(mySeq);

  if (!text || !document.fonts || typeof document.fonts.check !== "function" || document.fonts.check(FONT_SPEC, text)) {
    targetEl.classList.remove("is-font-loading");
    targetEl.textContent = text;
    return;
  }

  targetEl.classList.add("is-font-loading");
  targetEl.textContent = text;
  preloadDisplayFont(text, 450).then(() => {
    if (targetEl.dataset.renderSeq === String(mySeq)) {
      targetEl.classList.remove("is-font-loading");
    }
  });
}

function renderHearts(lives, maxLives) {
  if (lives <= 0) return "OUT";
  return "♥".repeat(lives) + "♡".repeat(Math.max(0, maxLives - lives));
}

function triggerLaughFlash(event) {
  if (!event || !event.id || event.id === state.lastHandledEventId) return;
  state.lastHandledEventId = event.id;
  el.laughFlashName.textContent = `${event.targetName} が笑った！`;
  el.laughFlashDetail.textContent =
    event.remainingLives <= 0
      ? `「${event.prompt}」で脱落！`
      : `「${event.prompt}」でライフ -1（残り ${event.remainingLives}）`;
  el.laughFlash.classList.remove("hidden");
  setTimeout(() => {
    el.laughFlash.classList.add("hidden");
  }, 1900);
}

// Room Operations
async function createRoom() {
  const nickname = el.inputNickname.value.trim();
  if (!nickname) {
    showToast("ニックネームを入力してください");
    el.inputNickname.focus();
    return;
  }
  localStorage.setItem("warattara_nickname", nickname);

  const code = generateRoomCode();
  const initialRoom = {
    code,
    hostId: state.playerId,
    status: "lobby",
    createdAt: Date.now(),
    settings: {
      lives: 1,
      visibility: "all"
    },
    deck: [...SAMPLE_DECK],
    players: {
      [state.playerId]: {
        id: state.playerId,
        name: nickname,
        joinedAt: Date.now(),
        lives: 1,
        eliminatedAt: null
      }
    },
    game: null
  };

  try {
    await store.setRoom(code, initialRoom);
  } catch (err) {
    console.error("Failed to create room:", err);
    showToast("部屋を作れませんでした。もう一度お試しください");
    return;
  }
  enterRoom(code);
}

async function joinRoom() {
  const nickname = el.inputNickname.value.trim();
  const code = el.inputRoomCode.value.trim().toUpperCase();
  if (!nickname) {
    showToast("ニックネームを入力してください");
    el.inputNickname.focus();
    return;
  }
  if (!code) {
    showToast("部屋コードを入力してください");
    el.inputRoomCode.focus();
    return;
  }
  localStorage.setItem("warattara_nickname", nickname);

  const existing = await store.getRoom(code);
  if (!existing) {
    showToast(`部屋「${code}」が見つかりません`);
    return;
  }
  if (existing.status !== "lobby" && !(existing.players && existing.players[state.playerId])) {
    showToast("この部屋はすでにゲーム進行中です");
    return;
  }

  await store.updateRoom(code, (room) => {
    room.players = room.players || {};
    if (!room.players[state.playerId]) {
      room.players[state.playerId] = {
        id: state.playerId,
        name: nickname,
        joinedAt: Date.now(),
        lives: room.settings?.lives || 1,
        eliminatedAt: null
      };
    } else {
      room.players[state.playerId].name = nickname;
    }
    return room;
  });

  enterRoom(code);
}

function enterRoom(code) {
  if (state.unsubscribe) {
    state.unsubscribe();
    state.unsubscribe = null;
  }
  state.roomCode = code;
  state.lastHandledEventId = null;

  const url = new URL(window.location.href);
  url.searchParams.set("room", code);
  window.history.replaceState({}, "", url);

  state.unsubscribe = store.subscribeRoom(code, (room) => {
    state.room = room;
    if (!room) {
      showToast("部屋が解散されました");
      leaveLocalState();
      return;
    }
    renderRoom(room);
    scheduleOfflineSkip(room);
  });
  state.stopPresence = store.trackPresence(code, state.playerId);
}

async function stopPresence() {
  const stop = state.stopPresence;
  state.stopPresence = null;
  if (!stop) return;
  try {
    await stop();
  } catch (err) {
    console.warn("Failed to stop presence:", err);
  }
}

function leaveLocalState() {
  stopPresence();
  clearOfflineSkip();
  if (state.unsubscribe) {
    state.unsubscribe();
    state.unsubscribe = null;
  }
  state.roomCode = null;
  state.room = null;
  const url = new URL(window.location.href);
  url.searchParams.delete("room");
  window.history.replaceState({}, "", url);
  switchView("home");
}

async function leaveRoom() {
  const code = state.roomCode;
  if (!code) {
    leaveLocalState();
    return;
  }
  await stopPresence();
  await store.updateRoom(code, (room) => {
    if (!room.players) return room;
    delete room.players[state.playerId];
    const remaining = Object.values(room.players).sort((a, b) => a.joinedAt - b.joinedAt);
    if (remaining.length === 0) {
      return null;
    }
    if (room.hostId === state.playerId) {
      room.hostId = remaining[0].id;
    }
    return room;
  });
  leaveLocalState();
}

async function updateSetting(key, value) {
  if (!state.roomCode || !state.room || state.room.hostId !== state.playerId) return;
  await store.updateRoom(state.roomCode, (room) => {
    room.settings = room.settings || { lives: 1, visibility: "all" };
    room.settings[key] = value;
    if (key === "lives" && room.players) {
      Object.values(room.players).forEach((p) => {
        p.lives = value;
      });
    }
    return room;
  });
}

async function saveDeck(lines) {
  if (!state.roomCode) return;
  await store.updateRoom(state.roomCode, (room) => {
    room.deck = lines;
    return room;
  });
  showToast(`お題を ${lines.length} 件保存しました`);
}

async function startGame() {
  if (!state.roomCode || !state.room) return;
  const players = getPlayersArray(state.room);
  if (players.length < 2) {
    showToast("ゲームを開始するには2人以上の参加が必要です");
    return;
  }
  const deck = state.room.deck || [];
  if (deck.length === 0) {
    showToast("お題を1件以上登録してください");
    return;
  }

  await store.updateRoom(state.roomCode, (room) => {
    const maxLives = room.settings?.lives || 1;
    const playerList = Object.values(room.players || {});
    playerList.forEach((p) => {
      p.lives = maxLives;
      p.eliminatedAt = null;
    });
    const order = shuffleArray(playerList.map((p) => p.id));
    room.status = "playing";
    room.game = {
      round: 1,
      turnOrder: order,
      turnIndex: 0,
      shuffledDeck: shuffleArray(room.deck || SAMPLE_DECK),
      deckCursor: 0,
      revealed: false,
      lastEvent: null,
      logs: []
    };
    return room;
  });
}

async function revealCurrentCard() {
  if (!state.roomCode || !state.room) return;
  const readerId = getCurrentReaderId(state.room);
  if (readerId !== state.playerId) return;

  await store.updateRoom(state.roomCode, (room) => {
    if (room.game) {
      room.game.revealed = true;
    }
    return room;
  });
}

function advanceTurnOnRoom(room) {
  const order = room.game.turnOrder || [];
  const total = order.length;
  if (total === 0) return;

  // 接続中の生存者を優先し、誰もいなければ接続が切れている生存者に回す
  const steps = Array.from({ length: total }, (_, i) => i + 1);
  const playerAt = (step) => room.players?.[order[(room.game.turnIndex + step) % total]];
  const isAlive = (step) => (playerAt(step)?.lives ?? 0) > 0;
  const nextStep = steps.find((step) => isAlive(step) && !isOffline(playerAt(step))) ?? steps.find(isAlive) ?? total;
  const nextIdx = (room.game.turnIndex + nextStep) % total;
  const wrapped = nextIdx <= room.game.turnIndex;

  room.game.turnIndex = nextIdx;
  if (wrapped) {
    room.game.round = (room.game.round || 1) + 1;
  }

  const nextCursor = (room.game.deckCursor || 0) + 1;
  if (nextCursor >= (room.game.shuffledDeck?.length || 1)) {
    room.game.shuffledDeck = shuffleArray(room.deck || SAMPLE_DECK);
    room.game.deckCursor = 0;
  } else {
    room.game.deckCursor = nextCursor;
  }
  room.game.revealed = false;
}

async function nextTurn() {
  if (!state.roomCode || !state.room) return;
  const readerId = getCurrentReaderId(state.room);
  if (readerId !== state.playerId) return;

  await store.updateRoom(state.roomCode, (room) => {
    if (room.status !== "playing" || !room.game) return room;
    advanceTurnOnRoom(room);
    return room;
  });
}

function getTurnKey(room) {
  return `${room.game.round}:${room.game.turnIndex}:${room.game.deckCursor}`;
}

function clearOfflineSkip() {
  clearTimeout(state.offlineSkip.timer);
  state.offlineSkip = { key: null, timer: null };
}

// 読み手の接続が切れたままなら、残っている人の端末が次の人へ進める
function scheduleOfflineSkip(room) {
  const readerId = room.status === "playing" ? getCurrentReaderId(room) : null;
  if (!readerId || readerId === state.playerId || !isOffline(room.players?.[readerId])) {
    clearOfflineSkip();
    return;
  }
  const key = getTurnKey(room);
  if (state.offlineSkip.key === key) return;
  clearOfflineSkip();
  const code = state.roomCode;
  const timer = setTimeout(() => {
    clearOfflineSkip();
    store
      .updateRoom(code, (latest) => {
        // 複数の端末が同時に実行しても、進むのは1回だけ
        if (latest.status !== "playing" || !latest.game || getTurnKey(latest) !== key) return latest;
        if (!isOffline(latest.players?.[getCurrentReaderId(latest)])) return latest;
        advanceTurnOnRoom(latest);
        return latest;
      })
      .catch((err) => console.error("Failed to skip offline reader:", err));
  }, OFFLINE_SKIP_MS);
  state.offlineSkip = { key, timer };
}

async function recordLaugh(targetPlayerId) {
  if (!state.roomCode || !state.room) return;

  await store.updateRoom(state.roomCode, (room) => {
    if (room.status !== "playing" || !room.game) return room;
    const target = room.players?.[targetPlayerId];
    if (!target || target.lives <= 0) return room;

    const currentPrompt = getCurrentPrompt(room).text;
    target.lives = Math.max(0, target.lives - 1);
    if (target.lives === 0) {
      target.eliminatedAt = Date.now();
    }

    room.game.logs = room.game.logs || [];
    room.game.logs.push({
      round: room.game.round || 1,
      targetId: target.id,
      targetName: target.name,
      prompt: currentPrompt,
      remainingLives: target.lives,
      timestamp: Date.now()
    });

    room.game.lastEvent = {
      id: "ev_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
      type: "laugh",
      targetId: target.id,
      targetName: target.name,
      remainingLives: target.lives,
      prompt: currentPrompt,
      timestamp: Date.now()
    };

    const alive = Object.values(room.players || {}).filter((p) => p.lives > 0);
    if (alive.length <= 1) {
      room.status = "finished";
      // 後から誰かが退出しても順位が変わらないよう、終了時点の順位を残す
      room.game.ranking = getRanking(room);
    } else if (target.lives === 0 && getCurrentReaderId(room) === target.id) {
      advanceTurnOnRoom(room);
    }
    return room;
  });
}

async function returnToLobby() {
  if (!state.roomCode || !state.room) return;
  await store.updateRoom(state.roomCode, (room) => {
    const maxLives = room.settings?.lives || 1;
    Object.values(room.players || {}).forEach((p) => {
      p.lives = maxLives;
      p.eliminatedAt = null;
    });
    room.status = "lobby";
    room.game = null;
    return room;
  });
}

// Rendering
function renderRoom(room) {
  if (room.status === "lobby") {
    renderLobby(room);
    switchView("lobby");
  } else if (room.status === "playing") {
    renderGame(room);
    switchView("game");
    if (room.game?.lastEvent) {
      triggerLaughFlash(room.game.lastEvent);
    }
  } else if (room.status === "finished") {
    renderResult(room);
    switchView("result");
    if (room.game?.lastEvent) {
      triggerLaughFlash(room.game.lastEvent);
    }
  }
}

function renderLobby(room) {
  const isHost = room.hostId === state.playerId;
  const players = getPlayersArray(room);

  el.lobbyRoomCode.textContent = room.code;
  el.lobbyPlayerCount.textContent = String(players.length);

  el.lobbyPlayerList.innerHTML = "";
  players.forEach((p) => {
    const li = document.createElement("li");
    li.className = "player-item";

    const left = document.createElement("div");
    left.className = "player-item-left";

    const avatar = document.createElement("span");
    avatar.className = "player-avatar";
    avatar.textContent = p.name.slice(0, 1);

    const nameSpan = document.createElement("span");
    nameSpan.textContent = p.name;

    left.append(avatar, nameSpan);

    const right = document.createElement("div");
    if (p.id === room.hostId) {
      const badge = document.createElement("span");
      badge.className = "role-badge";
      badge.textContent = "ホスト";
      right.appendChild(badge);
    } else if (p.id === state.playerId) {
      const me = document.createElement("span");
      me.className = "me-badge";
      me.textContent = "あなた";
      right.appendChild(me);
    }

    li.append(left, right);
    el.lobbyPlayerList.appendChild(li);
  });

  // Settings
  const lives = room.settings?.lives || 1;
  const visibility = room.settings?.visibility || "all";

  el.settingLives.querySelectorAll(".seg-btn").forEach((btn) => {
    btn.classList.toggle("active", Number(btn.dataset.value) === lives);
    btn.disabled = !isHost;
  });
  el.settingVisibility.querySelectorAll(".seg-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.value === visibility);
    btn.disabled = !isHost;
  });

  el.hostOnlyBadge.textContent = isHost ? "あなたがホストです" : "ホストが変更可能";
  el.deckCountLabel.textContent = String((room.deck || []).length);

  el.btnStartGame.classList.toggle("hidden", !isHost);
  el.btnStartGame.disabled = players.length < 2;
  el.lobbyWaitMsg.classList.toggle("hidden", isHost);
}

function renderGame(room) {
  const players = getPlayersArray(room);
  const alive = getAlivePlayers(room);
  const maxLives = room.settings?.lives || 1;
  const readerId = getCurrentReaderId(room);
  const reader = room.players?.[readerId];
  const isMyTurn = readerId === state.playerId;
  const myPlayer = room.players?.[state.playerId];
  const amIAlive = (myPlayer?.lives ?? 0) > 0;
  const revealed = Boolean(room.game?.revealed);
  const visibility = room.settings?.visibility || "all";
  const prompt = getCurrentPrompt(room);

  el.gameRoundNum.textContent = String(room.game?.round || 1);
  el.gameAliveCount.textContent = String(alive.length);

  // Players strip
  el.gamePlayersStrip.innerHTML = "";
  players.forEach((p) => {
    const chip = document.createElement("div");
    chip.className = "strip-chip";
    if (p.id === readerId) chip.classList.add("is-turn");
    if (p.lives <= 0) chip.classList.add("is-out");
    if (isOffline(p)) chip.classList.add("is-offline");

    const name = document.createElement("div");
    name.className = "strip-name";
    name.textContent = p.id === state.playerId ? `${p.name} (自分)` : p.name;

    const livesEl = document.createElement("div");
    livesEl.className = "strip-lives";
    livesEl.textContent = isOffline(p) && p.lives > 0 ? "接続切れ" : renderHearts(p.lives, maxLives);

    chip.append(name, livesEl);
    el.gamePlayersStrip.appendChild(chip);
  });

  // Turn banner
  el.turnBanner.classList.toggle("is-my-turn", isMyTurn);
  el.turnBannerText.textContent = isMyTurn
    ? "あなたの番です！お題を声に出して読み上げよう"
    : isOffline(reader)
      ? `${reader.name} さんの接続が切れました。まもなく次の人へ進みます`
      : `${reader ? reader.name : "---"} さんの読み上げターン`;

  // Card
  el.cardReaderLabel.textContent = `読み手: ${reader ? reader.name : "---"}`;
  el.cardIndexLabel.textContent = `#${(room.game?.deckCursor || 0) + 1}`;
  preloadUpcomingPrompts(room.game?.shuffledDeck || [], room.game?.deckCursor || 0, 6);

  if (isMyTurn) {
    el.btnRevealCard.classList.toggle("hidden", revealed);
    el.promptText.classList.remove("is-hidden-text");
    setPromptTextSafely(el.promptText, prompt.text);
    el.promptNote.classList.toggle("hidden", !prompt.note);
    el.promptNoteText.textContent = prompt.note;
  } else {
    el.btnRevealCard.classList.add("hidden");
    if (!revealed) {
      el.promptText.classList.remove("is-font-loading");
      el.promptText.classList.add("is-hidden-text");
      el.promptText.textContent = `${reader ? reader.name : "読み手"} がカードをめくるのを待っています…`;
      el.promptNote.classList.add("hidden");
      el.promptNoteText.textContent = "";
    } else if (visibility === "reader") {
      el.promptText.classList.remove("is-font-loading");
      el.promptText.classList.add("is-hidden-text");
      el.promptText.textContent = "読み上げを聞いて耐えてください！";
      el.promptNote.classList.add("hidden");
      el.promptNoteText.textContent = "";
    } else {
      el.promptText.classList.remove("is-hidden-text");
      setPromptTextSafely(el.promptText, prompt.text);
      el.promptNote.classList.toggle("hidden", !prompt.note);
      el.promptNoteText.textContent = prompt.note;
    }
  }

  // Controls
  el.readerControls.classList.toggle("hidden", !isMyTurn);
  el.btnNextTurn.disabled = !revealed;
  el.btnSelfLaugh.disabled = !amIAlive;
  el.btnSelfLaugh.textContent = amIAlive ? "自分が笑ってしまった！" : "あなたは脱落済みです";
}

function renderResult(room) {
  const ranking = room.game?.ranking || getRanking(room);
  const winner = ranking[0];
  el.resultWinnerName.textContent = winner ? winner.name : "引き分け";

  // Ranking
  el.resultRankingList.innerHTML = "";
  ranking.forEach((p, idx) => {
    const li = document.createElement("li");
    li.textContent = `${p.name}${idx === 0 ? "（優勝）" : ""}`;
    el.resultRankingList.appendChild(li);
  });

  // Logs
  const logs = room.game?.logs || [];
  el.resultLogList.innerHTML = "";
  if (logs.length === 0) {
    const li = document.createElement("li");
    li.textContent = "記録がありません";
    el.resultLogList.appendChild(li);
  } else {
    logs.forEach((item) => {
      const li = document.createElement("li");
      li.innerHTML = `R${item.round}: <strong>${escapeHtml(item.targetName)}</strong> が <span class="log-prompt">${escapeHtml(item.prompt)}</span> で笑った（${item.remainingLives <= 0 ? "脱落" : `残ライフ ${item.remainingLives}`}）`;
      el.resultLogList.appendChild(li);
    });
  }

  const isHost = room.hostId === state.playerId;
  el.btnBackToLobby.classList.toggle("hidden", !isHost);
}

function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

// Solo Mode
function getSoloSourceDeck() {
  if (state.solo.sourceDeck && state.solo.sourceDeck.length > 0) {
    return state.solo.sourceDeck;
  }
  return SAMPLE_DECK;
}

function startSolo() {
  const deck = getSoloSourceDeck();
  if (!deck || deck.length === 0) {
    showToast("お題がありません");
    return;
  }
  state.solo.active = true;
  state.solo.shuffledDeck = shuffleArray(deck);
  state.solo.cursor = 0;
  state.solo.streak = 0;
  renderSolo();
  switchView("solo");
}

function renderSolo() {
  const total = state.solo.shuffledDeck.length;
  const entry = parsePromptEntry(state.solo.shuffledDeck[state.solo.cursor]);
  preloadUpcomingPrompts(state.solo.shuffledDeck, state.solo.cursor, 6);
  el.soloStreakNum.textContent = String(state.solo.streak);
  el.soloBestNum.textContent = String(state.solo.best);
  el.soloCardProgress.textContent = `${state.solo.cursor + 1} / ${total}`;
  setPromptTextSafely(el.soloPromptText, entry.text);
  el.soloPromptNote.classList.toggle("hidden", !entry.note);
  el.soloPromptNoteText.textContent = entry.note;
}

function soloNext() {
  if (!state.solo.active) return;
  state.solo.streak += 1;
  if (state.solo.cursor + 1 >= state.solo.shuffledDeck.length) {
    showSoloResult(true, null);
    return;
  }
  state.solo.cursor += 1;
  renderSolo();
}

function soloLaugh() {
  if (!state.solo.active) return;
  const entry = parsePromptEntry(state.solo.shuffledDeck[state.solo.cursor]);
  triggerLaughFlash({
    id: "solo_" + Date.now(),
    targetName: "あなた",
    remainingLives: 0,
    prompt: entry.text
  });
  showSoloResult(false, entry);
}

function showSoloResult(allCleared, outEntry) {
  state.solo.active = false;
  const isNewRecord = state.solo.streak > state.solo.best;
  if (isNewRecord) {
    state.solo.best = state.solo.streak;
    localStorage.setItem("warattara_solo_best", String(state.solo.best));
  }

  el.soloResultKicker.textContent = allCleared ? "ALL CLEAR!" : "SOLO RESULT";
  el.soloResultScore.textContent = `${state.solo.streak} 問連続クリア`;
  el.soloResultCaption.textContent = allCleared
    ? `全 ${state.solo.shuffledDeck.length} 問を真顔で完全制覇！`
    : `自己ベスト: ${state.solo.best} 問`;
  el.soloNewRecord.classList.toggle("hidden", !isNewRecord);

  if (allCleared || !outEntry) {
    el.soloOutPanel.classList.add("hidden");
  } else {
    el.soloOutPanel.classList.remove("hidden");
    el.soloOutPrompt.textContent = outEntry.text;
    el.soloOutNote.textContent = outEntry.note;
    el.soloOutNote.classList.toggle("hidden", !outEntry.note);
  }

  switchView("soloResult");
}

function exitSolo() {
  state.solo.active = false;
  switchView("home");
}

// Event Listeners
function bindEvents() {
  el.btnCreateRoom.addEventListener("click", createRoom);
  el.btnJoinRoom.addEventListener("click", joinRoom);
  el.btnStartSolo.addEventListener("click", startSolo);
  el.inputRoomCode.addEventListener("keydown", (e) => {
    if (e.key === "Enter") joinRoom();
  });

  el.btnCopyInvite.addEventListener("click", async () => {
    const shareUrl = window.location.href;
    try {
      await navigator.clipboard.writeText(shareUrl);
      showToast("招待リンクをコピーしました！");
    } catch {
      showToast(`コード: ${state.roomCode} を共有してください`);
    }
  });

  el.btnLeaveLobby.addEventListener("click", leaveRoom);

  el.settingLives.addEventListener("click", (e) => {
    const btn = e.target.closest(".seg-btn");
    if (!btn || btn.disabled) return;
    updateSetting("lives", Number(btn.dataset.value));
  });

  el.settingVisibility.addEventListener("click", (e) => {
    const btn = e.target.closest(".seg-btn");
    if (!btn || btn.disabled) return;
    updateSetting("visibility", btn.dataset.value);
  });

  // Deck Modal
  el.btnOpenDeck.addEventListener("click", () => {
    state.deckEditorContext = "room";
    const currentDeck = state.room?.deck || SAMPLE_DECK;
    el.deckTextarea.value = currentDeck.map(formatPromptForEditor).join("\n");
    el.deckEditorCount.textContent = String(currentDeck.length);
    openModal(el.modalDeck);
  });

  el.btnSoloEditDeck.addEventListener("click", () => {
    state.deckEditorContext = "solo";
    const currentDeck = getSoloSourceDeck();
    el.deckTextarea.value = currentDeck.map(formatPromptForEditor).join("\n");
    el.deckEditorCount.textContent = String(currentDeck.length);
    openModal(el.modalDeck);
  });

  el.deckTextarea.addEventListener("input", () => {
    const lines = el.deckTextarea.value
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    el.deckEditorCount.textContent = String(lines.length);
  });

  el.btnResetSampleDeck.addEventListener("click", () => {
    el.deckTextarea.value = SAMPLE_DECK.map(formatPromptForEditor).join("\n");
    el.deckEditorCount.textContent = String(SAMPLE_DECK.length);
  });

  el.btnSaveDeck.addEventListener("click", async () => {
    const lines = el.deckTextarea.value
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (lines.length === 0) {
      showToast("お題を1件以上入力してください");
      return;
    }
    if (state.deckEditorContext === "solo") {
      state.solo.sourceDeck = lines;
      closeModal(el.modalDeck);
      showToast(`ソロ用お題を ${lines.length} 件でリスタートしました`);
      startSolo();
      return;
    }
    await saveDeck(lines);
    closeModal(el.modalDeck);
  });

  // Solo Controls
  el.btnSoloNext.addEventListener("click", soloNext);
  el.btnSoloLaugh.addEventListener("click", soloLaugh);
  el.btnSoloExit.addEventListener("click", exitSolo);
  el.btnSoloRetry.addEventListener("click", startSolo);
  el.btnSoloHome.addEventListener("click", exitSolo);

  // Start & Play
  el.btnStartGame.addEventListener("click", startGame);
  el.btnRevealCard.addEventListener("click", revealCurrentCard);
  el.btnNextTurn.addEventListener("click", nextTurn);

  el.btnSelfLaugh.addEventListener("click", () => {
    recordLaugh(state.playerId);
  });

  el.btnReportLaugh.addEventListener("click", () => {
    if (!state.room) return;
    const alive = getAlivePlayers(state.room);
    el.reportPlayerList.innerHTML = "";
    alive.forEach((p) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "report-target-btn";
      btn.innerHTML = `<span>${escapeHtml(p.name)}${p.id === state.playerId ? "（自分）" : ""}</span><span>${renderHearts(p.lives, state.room.settings?.lives || 1)}</span>`;
      btn.addEventListener("click", async () => {
        closeModal(el.modalReport);
        await recordLaugh(p.id);
      });
      el.reportPlayerList.appendChild(btn);
    });
    openModal(el.modalReport);
  });

  el.btnBackToLobby.addEventListener("click", returnToLobby);
  el.btnExitGame.addEventListener("click", leaveRoom);

  el.btnSetupHelp.addEventListener("click", () => openModal(el.modalSetup));

  document.querySelectorAll("[data-close-modal]").forEach((node) => {
    node.addEventListener("click", () => {
      const targetId = node.getAttribute("data-close-modal");
      const modal = document.getElementById(targetId);
      if (modal) closeModal(modal);
    });
  });
}

// Bootstrap
async function init() {
  const mode = await store.init();
  state.playerId = store.uid || getOrCreatePlayerId();
  if (mode === "firebase") {
    el.modeIndicator.textContent = "Firebase接続";
    el.modeIndicator.classList.add("is-firebase");
    el.localModeNotice.classList.add("hidden");
  } else {
    el.modeIndicator.textContent = "ローカルテスト";
    el.localModeNotice.classList.remove("hidden");
  }

  const savedName = localStorage.getItem("warattara_nickname");
  if (savedName) {
    el.inputNickname.value = savedName;
  }

  const params = new URLSearchParams(window.location.search);
  const roomParam = params.get("room");
  if (roomParam) {
    el.inputRoomCode.value = roomParam.toUpperCase();
  }

  bindEvents();
}

init();
