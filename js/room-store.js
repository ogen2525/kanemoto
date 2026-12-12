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
