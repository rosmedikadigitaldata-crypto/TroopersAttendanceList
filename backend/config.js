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
    window.__ROS_BACKEND_URL__ = 'https://script.google.com/macros/s/AKfycby5H5G8RUhPuGw-cJFXR3wZE7wXv5DH1ulzgCy2FLX_ViPze-bd6h1rJSPbHAtlctBGOw/exec'.trim();
    window.__ROS_BACKEND_URL__ = 'https://script.google.com/macros/s/AKfycby5H5G8RUhPuGw-cJFXR3wZE7wXv5DH1ulzgCy2FLX_ViPze-bd6h1rJSPbHAtlctBGOw/exec';

/**
 * Menentukan URL publik frontend untuk QR Code Portal Peserta secara otomatis.
 * Mencegah error 404 akibat URL hardcoded yang berbeda huruf besar/kecil (mis. /Ros/ vs /ros/),
 * berbeda nama repository, atau berbeda domain hosting (GitHub Pages / Vercel / localhost).
 */
window.__ROS_FRONTEND_URL__ = (function () {
  // Isi MANUAL_FRONTEND_URL hanya jika ingin memaksa domain publik tertentu (mis. saat diakses dari file://).
  // Biarkan kosong ('') agar otomatis mengikuti alamat halaman index.html yang sedang aktif.
  var MANUAL_FRONTEND_URL = '';
  var FALLBACK_FRONTEND_URL = 'https://teamros08.github.io/Ros/';

  try {
    // 1. Prioritaskan URL manual apabila sudah diisi dengan URL HTTP/HTTPS yang valid.
    var manual = String(MANUAL_FRONTEND_URL || '').trim();
    if (manual && /^https?:\/\//i.test(manual)) {
      return manual.replace(/#.*$/, '').replace(/\?.*$/, '');
    }

    // 2. Deteksi otomatis dari window.location jika tidak berada di dalam sandbox Google Apps Script.
    if (typeof window !== 'undefined' && window.location) {
      var loc = window.location;
      var href = String(loc.href || '');
      var origin = String(
        loc.origin || (loc.protocol && loc.host ? loc.protocol + '//' + loc.host : '')
      );
      var pathname = String(loc.pathname || '/');
      var isHttp = /^https?:\/\//i.test(href);
      var isGasSandbox = /script\.google\.com|googleusercontent\.com/i.test(origin);

      if (isHttp && origin && !isGasSandbox) {
        // Jika config.js dimuat dari halaman .html lain (mis. database.html), arahkan ke index.html di folder yang sama.
        if (/\.html?$/i.test(pathname) && !/\/index\.html?$/i.test(pathname)) {
          pathname = pathname.replace(/[^/]*$/, 'index.html');
        } else if (!pathname.endsWith('/') && !/\.html?$/i.test(pathname)) {
          // Pastikan path direktori berakhiran "/" agar URL QR Code tidak salah resolve atau 404.
          pathname = pathname + '/';
        }
        return origin + pathname;
      }
    }

    // 3. Jika berjalan di dalam iframe Google Apps Script dan __ROS_APP_URL__ tersedia, gunakan URL tersebut.
    if (
      typeof window !== 'undefined' &&
      window.__ROS_APP_URL__ &&
      /^https?:\/\//i.test(String(window.__ROS_APP_URL__))
    ) {
      return String(window.__ROS_APP_URL__).trim().replace(/#.*$/, '').replace(/\?.*$/, '');
    }
  } catch (err) {
    console.warn('[ROS config] Gagal mendeteksi URL frontend otomatis:', err);
  }

  // 4. Fallback terakhir (mis. ketika index.html dibuka lewat protokol lokal file://).
  return FALLBACK_FRONTEND_URL;
})();
