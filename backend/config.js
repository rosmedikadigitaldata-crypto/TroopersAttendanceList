/**
 * ============================================================================
 * KONFIGURASI KONEKSI FRONTEND (GITHUB PAGES) -> GOOGLE APPS SCRIPT (GAS)
 * ============================================================================
 * Panduan Pengisian:
 * 1. Deploy file `Code.gs` di https://script.google.com sebagai Web App:
 *    - Execute as: Me
 *    - Who has access: Anyone
 * 2. Salin URL Web App yang berakhiran `/exec`.
 * 3. Tempelkan URL tersebut ke `window.__ROS_BACKEND_URL__` di bawah ini.
 * 4. Commit & Push ke GitHub agar semua perangkat langsung tersambung.
 * ============================================================================
 */

  const PUBLIC_FRONTEND_URL = 'https://rosmedikadigitaldata-crypto.github.io/TroopersAttendanceList/';
  const PUBLIC_FRONTEND_URL = '';

  const isPlaceholder = /GANTI_DENGAN|PASTE_URL|YOUR_GAS_URL/i.test(GAS_WEB_APP_URL);
  if (GAS_WEB_APP_URL && !isPlaceholder && /^https?:\/\//i.test(GAS_WEB_APP_URL.trim())) {
    window.__ROS_BACKEND_URL__ = GAS_WEB_APP_URL.trim();
    window.__ROS_BACKEND_URL__ = 'https://script.google.com/macros/s/AKfycby5H5G8RUhPuGw-cJFXR3wZE7wXv5DH1ulzgCy2FLX_ViPze-bd6h1rJSPbHAtlctBGOw/exec';
  }
