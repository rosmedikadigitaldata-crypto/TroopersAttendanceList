/**
 * ============================================================================
 * Konfigurasi URL Backend & Frontend — ROS Event Attendance & Logistics
 * ============================================================================
 * File ini dimuat otomatis oleh index.html (lokasi utama: backend/config.js,
 * dengan cadangan otomatis di root: config.js).
 *
 * Cara mengganti backend:
 * Ubah nilai window.__ROS_BACKEND_URL__ di bawah ini dengan URL Web App
 * Google Apps Script terbaru Anda yang berakhiran /exec.
 */

(function () {
  'use strict';

  // Pastikan skrip hanya mengakses objek window saat berjalan di browser.
  if (typeof window === 'undefined') {
    return;
  }

  /**
   * 1. URL Backend Google Apps Script Web App (/exec)
   * Ganti nilai ini jika Anda membuat deployment Web App baru.
   */
  var BACKEND_EXEC_URL = 'https://script.google.com/macros/s/AKfycby5H5G8RUhPuGw-cJFXR3wZE7wXv5DH1ulzgCy2FLX_ViPze-bd6h1rJSPbHAtlctBGOw/exec';

  try {
    var cleanBackendUrl = String(BACKEND_EXEC_URL || '').trim();
    window.__ROS_BACKEND_URL__ = cleanBackendUrl;

    // Peringatan ringan di console apabila URL backend masih kosong/placeholder.
    if (
      !cleanBackendUrl ||
      !/^https?:\/\//i.test(cleanBackendUrl) ||
      /GANTI_DENGAN_DEPLOYMENT_ID|YOUR_DEPLOYMENT_ID|PLACEHOLDER/i.test(cleanBackendUrl)
    ) {
      console.warn('[ROS config] window.__ROS_BACKEND_URL__ belum berisi URL /exec Google Apps Script yang valid.');
    }
  } catch (backendErr) {
    console.warn('[ROS config] Gagal menetapkan URL backend:', backendErr);
    window.__ROS_BACKEND_URL__ = BACKEND_EXEC_URL;
  }

  /**
   * 2. URL Publik Frontend untuk QR Code Portal Peserta
   * Terdeteksi otomatis dari alamat halaman aktif untuk mencegah error 404
   * akibat perbedaan huruf besar/kecil (mis. /Ros/ vs /ros/), nama repo,
   * atau pergantian domain hosting (GitHub Pages / Vercel / localhost).
   */
  var MANUAL_FRONTEND_URL = ''; // Isi hanya jika ingin memaksa domain publik tertentu.
  var FALLBACK_FRONTEND_URL = 'https://teamros08.github.io/Ros/';

  /**
   * Menormalisasi URL publik frontend non-GAS agar selalu mengarah ke root folder
   * (berakhiran "/") atau file index.html yang tepat.
   */
  function normalizePublicFrontendUrl(rawUrl) {
    var clean = String(rawUrl || '').trim();
    if (
      !clean ||
      !/^https?:\/\//i.test(clean) ||
      /script\.google\.com|googleusercontent\.com/i.test(clean)
    ) {
      return '';
    }

    // Hapus query string dan hash agar URL dasar QR tetap bersih.
    clean = clean.replace(/#.*$/, '').replace(/\?.*$/, '');

    try {
      var parsed = new URL(clean);
      var pathname = String(parsed.pathname || '/');

      // Jika diakses dari halaman .html lain (mis. database.html), arahkan ke index.html.
      if (/\.html?$/i.test(pathname) && !/\/index\.html?$/i.test(pathname)) {
        pathname = pathname.replace(/[^/]*$/, 'index.html');
      } else if (!pathname.endsWith('/') && !/\.html?$/i.test(pathname)) {
        // Pastikan path direktori berakhiran "/" agar QR tidak gagal resolve.
        pathname = pathname + '/';
      }

      return parsed.origin + pathname;
    } catch (urlErr) {
      // Cadangan berbasis regex untuk browser lama yang tidak mendukung new URL().
      var pathPart = clean.replace(/^https?:\/\/[^/]+/, '');
      if (/\.html?$/i.test(pathPart) && !/\/index\.html?$/i.test(pathPart)) {
        return clean.replace(/[^/]*$/, 'index.html');
      }
      if (!/\/$/.test(clean) && !/\.html?$/i.test(pathPart)) {
        return clean + '/';
      }
      return clean;
    }
  }

  window.__ROS_FRONTEND_URL__ = (function () {
    try {
      // Prioritas 1: URL manual apabila diisi oleh admin.
      var normalizedManual = normalizePublicFrontendUrl(MANUAL_FRONTEND_URL);
      if (normalizedManual) {
        return normalizedManual;
      }

      // Prioritas 2: Deteksi otomatis dari window.location jika bukan sandbox GAS / file://.
      if (window.location) {
        var href = String(window.location.href || '');
        var origin = String(
          window.location.origin ||
            (window.location.protocol && window.location.host
              ? window.location.protocol + '//' + window.location.host
              : '')
        );
        var pathname = String(window.location.pathname || '/');
        var isHttp = /^https?:\/\//i.test(href);
        var hasValidOrigin = Boolean(origin) && origin !== 'null';
        var isGasSandbox = /script\.google\.com|googleusercontent\.com/i.test(origin);

        if (isHttp && hasValidOrigin && !isGasSandbox) {
          var normalizedCurrent = normalizePublicFrontendUrl(origin + pathname);
          if (normalizedCurrent) {
            return normalizedCurrent;
          }
        }
      }

      // Prioritas 3: Gunakan __ROS_APP_URL__ jika dijalankan dari dalam iframe Google Apps Script.
      var gasAppUrl = String(window.__ROS_APP_URL__ || '').trim();
      if (gasAppUrl && /^https?:\/\//i.test(gasAppUrl)) {
        return gasAppUrl.replace(/#.*$/, '').replace(/\?.*$/, '');
      }
    } catch (err) {
      console.warn('[ROS config] Gagal mendeteksi URL frontend otomatis:', err);
    }

    // Prioritas 4: Fallback terakhir (mis. ketika dibuka secara lokal via protokol file://).
    return FALLBACK_FRONTEND_URL;
  })();
})();
