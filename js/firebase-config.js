/**
 * Firebase Realtime Database 設定ファイル
 *
 * スマホ同士でオンライン対戦する場合は、Firebase Console から取得した
 * ウェブアプリの設定値を以下に貼り付けてください。
 * 未設定（空のまま）の場合は、自動的に「ローカルテストモード」で動作します。
 */
export const firebaseConfig = {
  apiKey: "AIzaSyDvvjYz842ROlF_PvEL69sWFScvpfu2CHM",
  authDomain: "kanemoto-f6355.firebaseapp.com",
  databaseURL: "https://kanemoto-f6355-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "kanemoto-f6355",
  storageBucket: "kanemoto-f6355.firebasestorage.app",
  messagingSenderId: "754736074235",
  appId: "1:754736074235:web:317e47950f4211d6e70f5e",
  measurementId: "G-QE9L93RJV5"
};

export function isFirebaseConfigured() {
  return Boolean(
    firebaseConfig.apiKey &&
    firebaseConfig.databaseURL &&
    !firebaseConfig.apiKey.includes("YOUR_") &&
    !firebaseConfig.databaseURL.includes("YOUR_")
  );
}
