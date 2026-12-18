/**
 * ============================================================================
 * BACKEND SERVER PROXY & STATIC HOST — SISTEM ABSENSI & LOGISTIK (ROS TEAM)
 * ============================================================================
 * Zero-dependency Node.js server (>= v18) untuk menjalankan repository ini
 * secara lokal (http://localhost:3000) atau di VPS / Render / Railway.
 *
 * Fitur Utama:
 * 1. Melayani file statis frontend (`index.html`, aset) dengan header
 *    `Permissions-Policy: camera=(self)` agar kamera barcode/QR langsung aktif.
 * 2. Menyediakan endpoint `GET /backend/config.js` dinamis sehingga frontend
 *    otomatis tersambung ke `/backend` tanpa aturan konfigurasi API di UI.
 * 3. Mem-proxy seluruh permintaan `POST /backend` (atau `/api`) ke Google
 *    Apps Script (`GAS_WEB_APP_URL`) termasuk mengikuti redirect 302 Google.
 * 4. Menyimpan `GAS_API_SECRET` di sisi server agar tidak terekspos ke browser.
 * 5. Mendukung file `backend/.env` otomatis dan opsional HTTPS lokal.
 * ============================================================================
 */

'use strict';

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');

const BACKEND_DIR = __dirname;
const ROOT_DIR = path.resolve(__dirname, '..');
const ENV_FILE_PATH = path.join(BACKEND_DIR, '.env');

/**
 * Memuat variabel environment sederhana dari `backend/.env` (tanpa library luar).
 */
function loadDotEnv(filePath) {
  try {
    if (!fs.existsSync(filePath)) return;
    const raw = fs.readFileSync(filePath, 'utf8');
    raw.split(/\r?\n/).forEach((line) => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) return;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx === -1) return;
      const key = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (key && typeof process.env[key] === 'undefined') {
        process.env[key] = val;
      }
    });
  } catch (err) {
    console.warn('[ROS Backend] Gagal membaca file .env:', err.message);
  }
}

loadDotEnv(ENV_FILE_PATH);

const PORT = parseInt(process.env.PORT || '3000', 10);
const GAS_WEB_APP_URL = String(process.env.GAS_WEB_APP_URL || '').trim();
const GAS_API_SECRET = String(process.env.GAS_API_SECRET || '').trim();
const PUBLIC_FRONTEND_URL = String(process.env.PUBLIC_FRONTEND_URL || '').trim();
const TLS_KEY_PATH = String(process.env.TLS_KEY_PATH || '').trim();
const TLS_CERT_PATH = String(process.env.TLS_CERT_PATH || '').trim();
const MAX_BODY_BYTES = 10 * 1024 * 1024; // 10 MB untuk unggahan file peserta/HT
const REQUEST_TIMEOUT_MS = 30000;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8'
};

/**
 * Header keamanan standar + izin eksplisit kamera untuk origin aplikasi sendiri.
 */
function applyCommonHeaders(res, extraHeaders = {}) {
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=()');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-API-Key');
  Object.entries(extraHeaders).forEach(([k, v]) => res.setHeader(k, v));
}

function sendJson(res, statusCode, payload) {
  applyCommonHeaders(res, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.writeHead(statusCode);
  res.end(JSON.stringify(payload));
}

/**
 * Membaca body permintaan HTTP dengan batas ukuran aman.
 */
function readRequestBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalBytes = 0;

    req.on('data', (chunk) => {
      totalBytes += chunk.length;
      if (totalBytes > MAX_BODY_BYTES) {
        reject(new Error('Ukuran permintaan melebihi batas maksimal 10 MB.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      resolve(Buffer.concat(chunks).toString('utf8'));
    });

    req.on('error', (err) => reject(err));
  });
}

/**
 * Memeriksa apakah URL Google Apps Script sudah diisi dengan benar.
 */
function isGasConfigured() {
  if (!GAS_WEB_APP_URL) return false;
  if (/GANTI_DENGAN|PASTE_URL|YOUR_GAS_URL/i.test(GAS_WEB_APP_URL)) return false;
  return /^https:\/\/script\.google\.com\/macros\/s\/.+\/exec/i.test(GAS_WEB_APP_URL) ||
    /^https?:\/\//i.test(GAS_WEB_APP_URL);
}

/**
 * Meneruskan permintaan API JSON ke Google Apps Script `doPost(e)`.
 * Node 18+ `fetch` dengan `redirect: 'follow'` otomatis menangani 302 Google.
 */
async function forwardToGoogleAppsScript(payload) {
  if (!isGasConfigured()) {
    throw new Error(
      'GAS_WEB_APP_URL belum diisi pada backend/.env. Isi dengan URL Web App Google Apps Script (.../exec).'
    );
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const forwardBody = {
      action: payload.action,
      args: (payload.args && typeof payload.args === 'object') ? payload.args : {},
      apiKey: GAS_API_SECRET || payload.apiKey || ''
    };

    const gasRes = await fetch(GAS_WEB_APP_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(forwardBody),
      redirect: 'follow',
      signal: controller.signal
    });

    const rawText = await gasRes.text();
    let json;
    try {
      json = JSON.parse(rawText);
    } catch (parseErr) {
      throw new Error(
        'Respons Google Apps Script bukan JSON. Pastikan Code.gs sudah memiliki doPost(e) dan di-deploy dengan "Who has access: Anyone".'
      );
    }

    return {
      statusCode: gasRes.ok ? 200 : gasRes.status,
      body: json
    };
  } catch (err) {
    if (err && err.name === 'AbortError') {
      throw new Error('Koneksi ke Google Apps Script timeout (>30 detik). Silakan coba lagi.');
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Menangani endpoint konfigurasi dinamis `GET /backend/config.js`
 * sehingga frontend langsung mengarah ke `/backend` same-origin proxy.
 */
function handleDynamicConfigJs(res) {
  const safeFrontend = JSON.stringify(PUBLIC_FRONTEND_URL);
  const scriptContent = [
    '// Dihasilkan otomatis oleh backend/server.js',
    'window.__ROS_BACKEND_URL__ = "/backend";',
    PUBLIC_FRONTEND_URL ? `window.__ROS_PUBLIC_FRONTEND_URL__ = ${safeFrontend};` : ''
  ].filter(Boolean).join('\n');

  applyCommonHeaders(res, {
    'Content-Type': 'application/javascript; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.writeHead(200);
  res.end(scriptContent);
}

/**
 * Melayani file statis frontend (`index.html` dan aset publik di root repository)
 * sambil memblokir akses langsung ke folder `/backend` dan file tersembunyi (dotfile).
 */
function serveStaticFile(reqPath, res) {
  let cleanPath;
  try {
    cleanPath = decodeURIComponent(reqPath.split('?')[0]);
  } catch (e) {
    sendJson(res, 400, { ok: false, error: 'URL tidak valid.' });
    return;
  }

  if (cleanPath === '/' || cleanPath === '') {
    cleanPath = '/index.html';
  }

  // Blokir akses ke file rahasia, dotfile, atau kode sumber server di dalam /backend
  const lowerPath = cleanPath.toLowerCase();
  if (
    lowerPath.startsWith('/backend/') ||
    lowerPath === '/backend' ||
    lowerPath.includes('/.') ||
    lowerPath.endsWith('.gs')
  ) {
    sendJson(res, 403, { ok: false, error: 'Akses ke path ini dibatasi.' });
    return;
  }

  const resolvedPath = path.resolve(ROOT_DIR, '.' + cleanPath);
  if (!resolvedPath.startsWith(ROOT_DIR + path.sep) && resolvedPath !== path.join(ROOT_DIR, 'index.html')) {
    sendJson(res, 403, { ok: false, error: 'Path di luar direktori proyek tidak diizinkan.' });
    return;
  }

  fs.stat(resolvedPath, (statErr, stats) => {
    if (statErr || !stats.isFile()) {
      // Fallback SPA ke index.html untuk route navigasi non-file
      const fallbackIndex = path.join(ROOT_DIR, 'index.html');
      if (!path.extname(cleanPath) && fs.existsSync(fallbackIndex)) {
        applyCommonHeaders(res, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-cache'
        });
        res.writeHead(200);
        fs.createReadStream(fallbackIndex).pipe(res);
        return;
      }
      sendJson(res, 404, { ok: false, error: 'File tidak ditemukan.' });
      return;
    }

    const ext = path.extname(resolvedPath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    applyCommonHeaders(res, {
      'Content-Type': contentType,
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600'
    });
    res.writeHead(200);
    fs.createReadStream(resolvedPath).pipe(res);
  });
}

/**
 * Router utama HTTP/HTTPS server.
 */
async function requestHandler(req, res) {
  const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = reqUrl.pathname;

  if (req.method === 'OPTIONS') {
    applyCommonHeaders(res);
    res.writeHead(204);
    res.end();
    return;
  }

  try {
    // 1. Endpoint konfigurasi frontend otomatis
    if (req.method === 'GET' && pathname === '/backend/config.js') {
      handleDynamicConfigJs(res);
      return;
    }

    // 2. Endpoint pemeriksaan status server & koneksi Google Apps Script
    if (req.method === 'GET' && (pathname === '/backend/health' || pathname === '/api/health')) {
      sendJson(res, 200, {
        ok: true,
        data: {
          status: 'ok',
          service: 'ROS Team /backend Proxy Server',
          gasConfigured: isGasConfigured(),
          cameraPolicy: 'camera=(self)',
          timestamp: new Date().toISOString()
        }
      });
      return;
    }

    // 3. Endpoint proxy utama ke Google Apps Script `doPost`
    if (req.method === 'POST' && (pathname === '/backend' || pathname === '/backend/' || pathname === '/api' || pathname === '/api/')) {
      const rawBody = await readRequestBody(req);
      let payload;
      try {
        payload = JSON.parse(rawBody || '{}');
      } catch (e) {
        sendJson(res, 400, { ok: false, error: 'Body permintaan harus berupa JSON valid.' });
        return;
      }

      if (!payload || !payload.action) {
        sendJson(res, 400, { ok: false, error: 'Parameter action wajib diisi.' });
        return;
      }

      const result = await forwardToGoogleAppsScript(payload);
      sendJson(res, result.statusCode, result.body);
      return;
    }

    // 4. Sajikan frontend statis (`index.html` & aset)
    if (req.method === 'GET' || req.method === 'HEAD') {
      serveStaticFile(pathname, res);
      return;
    }

    sendJson(res, 405, { ok: false, error: 'Metode HTTP tidak didukung.' });
  } catch (err) {
    console.error('[ROS Backend Error]', err.message);
    sendJson(res, 502, {
      ok: false,
      error: (err && err.message) || 'Terjadi kesalahan pada server /backend.'
    });
  }
}

/**
 * Inisialisasi server (HTTPS otomatis jika TLS_KEY_PATH & TLS_CERT_PATH tersedia).
 */
let server;
let protocol = 'http';

if (TLS_KEY_PATH && TLS_CERT_PATH && fs.existsSync(TLS_KEY_PATH) && fs.existsSync(TLS_CERT_PATH)) {
  server = https.createServer(
    {
      key: fs.readFileSync(TLS_KEY_PATH),
      cert: fs.readFileSync(TLS_CERT_PATH)
    },
    requestHandler
  );
  protocol = 'https';
} else {
  server = http.createServer(requestHandler);
}

server.listen(PORT, '0.0.0.0', () => {
  console.log('============================================================');
  console.log(` ROS Team /backend berjalan di ${protocol}://localhost:${PORT}`);
  console.log(` Status GAS_WEB_APP_URL : ${isGasConfigured() ? 'TERHUBUNG' : 'BELUM DIISI (cek backend/.env)'}`);
  console.log(` Header Kamera          : Permissions-Policy: camera=(self)`);
  console.log('============================================================');
});

function shutdownGracefully() {
  console.log('\n[ROS Backend] Menghentikan server...');
  server.close(() => process.exit(0));
}

process.on('SIGINT', shutdownGracefully);
process.on('SIGTERM', shutdownGracefully);
