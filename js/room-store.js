import { firebaseConfig, isFirebaseConfigured } from "./firebase-config.js";

const LOCAL_PREFIX = "warattara_room_v1_";
const CHANNEL_NAME = "warattara_room_sync_v1";

/**
 * Firebase Realtime Database / ローカル同期 の共通ストア
 */
export class RoomStore {
  constructor() {
    this.mode = isFirebaseConfigured() ? "firebase" : "local";
    this.db = null;
    this.fb = null;
    this.uid = null;
    this.channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel(CHANNEL_NAME) : null;
    this.localListeners = new Map();
    this._initPromise = null;
  }

  async init() {
    if (this._initPromise) return this._initPromise;
    this._initPromise = (async () => {
      if (this.mode === "firebase") {
        try {
          const [{ initializeApp }, fbDb] = await Promise.all([
            import("https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js"),
            import("https://www.gstatic.com/firebasejs/10.12.5/firebase-database.js")
          ]);
          const app = initializeApp(firebaseConfig);
          this.db = fbDb.getDatabase(app);
          this.fb = fbDb;
          this.uid = await this._signIn(app);
        } catch (err) {
          console.error("Firebase initialization failed, falling back to local mode:", err);
          this.mode = "local";
        }
      }

      if (this.mode === "local") {
        if (this.channel) {
          this.channel.onmessage = (event) => {
            const { roomCode } = event.data || {};
            if (roomCode) this._notifyLocal(roomCode);
          };
        }
        window.addEventListener("storage", (event) => {
          if (event.key && event.key.startsWith(LOCAL_PREFIX)) {
            const roomCode = event.key.slice(LOCAL_PREFIX.length);
            this._notifyLocal(roomCode);
          }
        });
      }
      return this.mode;
    })();
    return this._initPromise;
  }

  /**
   * 匿名ログインしてユーザーIDを返す。データベースのルールで参加者を見分けるために使う。
   * Firebase側で匿名ログインが無効な場合は null を返し、ログインなしで続行する。
   */
  async _signIn(app) {
    try {
      const { initializeAuth, browserSessionPersistence, signInAnonymously } = await import(
        "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js"
      );
      // タブごとに別プレイヤーとして扱い、再読み込みでは同じIDを保つ
      const auth = initializeAuth(app, { persistence: browserSessionPersistence });
      const { user } = await signInAnonymously(auth);
      return user.uid;
    } catch (err) {
      console.warn("Anonymous sign-in is unavailable, continuing without it:", err);
      return null;
    }
  }

  _localKey(roomCode) {
    return `${LOCAL_PREFIX}${roomCode}`;
  }

  _readLocal(roomCode) {
    const raw = localStorage.getItem(this._localKey(roomCode));
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  _writeLocal(roomCode, data) {
    if (data === null) {
      localStorage.removeItem(this._localKey(roomCode));
    } else {
      localStorage.setItem(this._localKey(roomCode), JSON.stringify(data));
    }
    this._notifyLocal(roomCode);
    if (this.channel) {
      this.channel.postMessage({ roomCode });
    }
  }

  _notifyLocal(roomCode) {
    const listeners = this.localListeners.get(roomCode);
    if (!listeners || listeners.size === 0) return;
    const data = this._readLocal(roomCode);
    listeners.forEach((cb) => cb(data));
  }

  async getRoom(roomCode) {
    await this.init();
    if (this.mode === "firebase") {
      const snap = await this.fb.get(this.fb.ref(this.db, `rooms/${roomCode}`));
      return snap.exists() ? snap.val() : null;
    }
    return this._readLocal(roomCode);
  }

  async setRoom(roomCode, roomData) {
    await this.init();
    if (this.mode === "firebase") {
      await this.fb.set(this.fb.ref(this.db, `rooms/${roomCode}`), roomData);
      return;
    }
    this._writeLocal(roomCode, roomData);
  }

  async updateRoom(roomCode, updater) {
    await this.init();
    if (this.mode === "firebase") {
      const roomRef = this.fb.ref(this.db, `rooms/${roomCode}`);
      const result = await this.fb.runTransaction(roomRef, (current) => {
        if (current === null) return current;
        return updater(structuredClone(current));
      });
      return result.snapshot.val();
    }
    const current = this._readLocal(roomCode);
    if (!current) return null;
    const next = updater(structuredClone(current));
    this._writeLocal(roomCode, next);
    return next;
  }

  /**
   * プレイヤーの接続状態を players/{id}/online に反映する。
   * 戻り値の関数を呼ぶと監視をやめる（退出時は退出の書き込みより先に呼ぶこと）。
   */
  trackPresence(roomCode, playerId) {
    if (this.mode === "firebase") {
      const playerRef = this.fb.ref(this.db, `rooms/${roomCode}/players/${playerId}`);
      const disconnect = this.fb.onDisconnect(this.fb.child(playerRef, "online"));
      const unsub = this.fb.onValue(this.fb.ref(this.db, ".info/connected"), async (snap) => {
        if (snap.val() !== true) return;
        try {
          await disconnect.set(false);
          await this.fb.runTransaction(playerRef, (player) => (player ? { ...player, online: true } : player));
        } catch (err) {
          console.warn("Failed to update presence:", err);
        }
      });
      return async () => {
        unsub();
        await disconnect.cancel();
      };
    }

    // ページを閉じる途中でも確実に書き込めるよう、同期的に更新する
    const setOnline = (online) => {
      const room = this._readLocal(roomCode);
      if (!room?.players?.[playerId]) return;
      room.players[playerId].online = online;
      this._writeLocal(roomCode, room);
    };
    const onHide = () => setOnline(false);
    const onShow = () => setOnline(true);
    window.addEventListener("pagehide", onHide);
    window.addEventListener("pageshow", onShow);
    setOnline(true);
    return async () => {
      window.removeEventListener("pagehide", onHide);
      window.removeEventListener("pageshow", onShow);
    };
  }

  subscribeRoom(roomCode, callback) {
    if (this.mode === "firebase") {
      const roomRef = this.fb.ref(this.db, `rooms/${roomCode}`);
      const unsub = this.fb.onValue(roomRef, (snap) => {
        callback(snap.exists() ? snap.val() : null);
      });
      return () => unsub();
    }

    if (!this.localListeners.has(roomCode)) {
      this.localListeners.set(roomCode, new Set());
    }
    this.localListeners.get(roomCode).add(callback);
    // 即座に現在の状態を通知
    callback(this._readLocal(roomCode));

    return () => {
      const set = this.localListeners.get(roomCode);
      if (set) {
        set.delete(callback);
        if (set.size === 0) this.localListeners.delete(roomCode);
      }
    };
  }
}
