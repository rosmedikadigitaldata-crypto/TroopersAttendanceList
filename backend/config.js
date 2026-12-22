/**
 * ============================================================================
 * KONFIGURASI OTOMATIS /backend UNTUK GITHUB PAGES & HOSTING STATIS (HTTPS)
 * ============================================================================
 * File ini dimuat otomatis oleh index.html saat dijalankan di luar iframe
 * Google Apps Script (misalnya GitHub Pages, Netlify, Cloudflare Pages, dll).
 *
 * CARA PAKAI (CUKUP 1 BARIS):
 * 1. Deploy file Code.gs di Google Apps Script sebagai Web app:
 *    - Execute as: Me
 *    - Who has access: Anyone
 * 2. Salin URL Web App yang berakhiran `/exec`.
 * 3. Tempelkan URL tersebut ke variabel GAS_WEB_APP_URL di bawah ini.
 * 4. Commit & push ke repository GitHub Anda.
 *
 * CATATAN:
 * - Jika proyek dijalankan melalui `node backend/server.js`, endpoint dinamis
 *   GET /backend/config.js pada server.js akan otomatis menggantikan file ini
 *   dengan path `/backend` (same-origin proxy).
 * - Tidak ada menu pengaturan API ataupun peringatan mode lokal di tampilan UI.
 * ============================================================================
 */
(function () {
  // Ganti teks di bawah dengan URL Web App Google Apps Script Anda (.../exec)
  const GAS_WEB_APP_URL = 'https://script.google.com/macros/s/AKfycby5H5G8RUhPuGw-cJFXR3wZE7wXv5DH1ulzgCy2FLX_ViPze-bd6h1rJSPbHAtlctBGOw/exec';

  // Opsional: isi URL publik GitHub Pages Anda (contoh: 'https://username.github.io/nama-repo/')
  // Biarkan kosong ('') agar otomatis mengikuti domain halaman aktif.
  const PUBLIC_FRONTEND_URL = '';

  const isPlaceholder = /GANTI_DENGAN|PASTE_URL|YOUR_GAS_URL/i.test(GAS_WEB_APP_URL);
  if (GAS_WEB_APP_URL && !isPlaceholder && /^https?:\/\//i.test(GAS_WEB_APP_URL.trim())) {
    window.__ROS_BACKEND_URL__ = 'https://script.google.com/macros/s/AKfycby5H5G8RUhPuGw-cJFXR3wZE7wXv5DH1ulzgCy2FLX_ViPze-bd6h1rJSPbHAtlctBGOw/exec';
  }

  if (PUBLIC_FRONTEND_URL && /^https?:\/\//i.test(PUBLIC_FRONTEND_URL.trim())) {
    window.__ROS_PUBLIC_FRONTEND_URL__ = PUBLIC_FRONTEND_URL.trim();
  }
})();
