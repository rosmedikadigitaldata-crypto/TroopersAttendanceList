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

// URL Web App Google Apps Script (wajib berakhiran /exec)
window.__ROS_BACKEND_URL__ = 'https://script.google.com/macros/s/AKfycby5H5G8RUhPuGw-cJFXR3wZE7wXv5DH1ulzgCy2FLX_ViPze-bd6h1rJSPbHAtlctBGOw/exec';

// URL Publik Frontend (GitHub Pages) agar QR Code selalu membuka halaman HTTPS ber-kamera
window.__ROS_PUBLIC_FRONTEND_URL__ = 'https://teamros08.github.io/Ros/';
