/**
 * ============================================================================
 * BACKEND GOOGLE APPS SCRIPT — SISTEM ABSENSI & LOGISTIK EVENT (ROS TEAM)
 * ============================================================================
 * Panduan Pemasangan di Google Apps Script:
 * 1. Buka https://script.google.com dan buat proyek baru.
 * 2. Salin seluruh kode ini ke dalam file `Code.gs`.
 * 3. Buat file HTML baru bernama `index` (`index.html`) dan tempelkan kode frontend.
 * 4. Jalankan fungsi `setupPermissionsAndFolder()` satu kali di editor untuk
 *    memberikan izin akses Google Drive dan Google Sheets.
 * 5. Klik Deploy -> New deployment -> Web app:
 *    - Execute as: Me
 *    - Who has access: Anyone
 * ============================================================================
 */

const MASTER_FOLDER_NAME = 'Data Absensi';
const PROP_KEY_REGISTRY = 'ROS_EVENT_REGISTRY_V5';
const MAX_ACTIVE_EVENTS = 5;
// Token opsional untuk mengamankan endpoint REST API dari GitHub Pages (biarkan kosong jika tidak dipakai)
const API_SECRET_TOKEN = '';
// Opsional: URL publik GitHub Pages repository Anda (contoh: 'https://username.github.io/ros-event-attendance-logistics/')
// Jika diisi, QR Code yang dicetak dari Apps Script langsung mengarahkan peserta ke halaman HTTPS agar kamera HP tidak terblokir iframe sandbox GAS.
const PUBLIC_FRONTEND_URL = 'https://rosmedikadigitaldata-crypto.github.io/TroopersAttendanceList/';

const PROFESSIONS_LIST = [
  'Dokter',
  'Perawat',
  'Bidan',
  'Apoteker',
  'Fisioterapis',
  'Psikolog',
  'Driver Ambulance',
  'Henchmen'
];

/**
 * Database bawaan 100 unit HT (#ROS-HT01 s/d #ROS-HT100) untuk validasi barcode.
 */
const DEFAULT_HT_INVENTORY_DATABASE_ = (function () {
  const list = [];
  for (let i = 1; i <= 100; i++) {
    const code = '#ROS-HT' + (i < 10 ? '0' + i : String(i));
    list.push({
      htNumber: code,
      qrPayload: code,
      labelSheetPage: i <= 50 ? 1 : 2,
      color: ''
    });
  }
  return list;
})();

/**
 * Menormalkan daftar inventaris nomor HT dari database bawaan maupun unggahan Excel/CSV.
 */
function normalizeHtDatabaseList_(list) {
  if (!Array.isArray(list) || !list.length) {
    return DEFAULT_HT_INVENTORY_DATABASE_.map(item => Object.assign({}, item));
  }
  const seen = {};
  const result = [];
  list.forEach((item, idx) => {
    if (!item) return;
    const rawCode = String(item.htNumber || item.assetId || item.qrPayload || item.barcode || '').trim().toUpperCase();
    if (!rawCode) return;
    const key = rawCode.replace(/^#/, '');
    if (seen[key]) return;
    seen[key] = true;

    const rawColor = String(item.color || item.htColor || '').trim().toLowerCase();
    let color = '';
    if (rawColor.indexOf('merah') !== -1) color = 'Merah';
    else if (rawColor.indexOf('army') !== -1 || rawColor.indexOf('hijau') !== -1) color = 'Army Hijau';
    else if (rawColor.indexOf('hitam') !== -1) color = 'Hitam';

    const pageNum = parseInt(item.labelSheetPage, 10) || (idx < 50 ? 1 : 2);
    result.push({
      htNumber: rawCode,
      qrPayload: String(item.qrPayload || rawCode).trim(),
      labelSheetPage: pageNum,
      color: color
    });
  });
  return result.length ? result : DEFAULT_HT_INVENTORY_DATABASE_.map(item => Object.assign({}, item));
}

/**
 * Mencari kode barcode/QR HT di dalam database inventaris event aktif.
 */
function findHtInDatabase_(htDatabase, rawScanValue) {
  const clean = String(rawScanValue || '').trim().toUpperCase();
  if (!clean) return null;
  const stripped = clean.replace(/^#/, '');
  const db = normalizeHtDatabaseList_(htDatabase);

  let found = db.find(item => {
    const itemCode = String(item.htNumber || '').trim().toUpperCase();
    const itemQr = String(item.qrPayload || itemCode).trim().toUpperCase();
    return (
      itemCode === clean ||
      itemQr === clean ||
      itemCode.replace(/^#/, '') === stripped ||
      itemQr.replace(/^#/, '') === stripped
    );
  });

  if (!found) {
    const m = stripped.match(/^ROS-HT0*(\d{1,3})$/);
    if (m) {
      const num = parseInt(m[1], 10);
      const targetCode = '#ROS-HT' + (num < 10 ? '0' + num : String(num));
      found = db.find(item => String(item.htNumber || '').trim().toUpperCase() === targetCode);
    }
  }
  return found || null;
}

// ============================================================================
// 1. ENTRY POINT WEB APP (DO GET) & INISIALISASI IZIN GOOGLE DRIVE
// ============================================================================

/**
 * Menyajikan halaman utama index.html serta menyuntikkan URL Web App aktif
 * dan parameter URL (seperti ?mode=peserta&type=DATANG&eventId=...) agar
 * halaman peserta langsung terbuka setelah scan QR di dalam iframe GAS.
 */
function doGet(e) {
  // Mode JSON Health check baca-saja untuk verifikasi koneksi dari /backend atau browser
  if (e && e.parameter && (e.parameter.api === '1' || e.parameter.action)) {
    try {
      const action = String(e.parameter.action || 'health').trim();
      if (action !== 'health' && action !== 'ping') {
        return createJsonOutput_({
          ok: false,
          error: 'Gunakan metode HTTP POST untuk menjalankan action selain health/ping.'
        });
      }
      const result = routeApiAction_(action, {});
      return createJsonOutput_({ ok: true, data: result });
    } catch (err) {
      return createJsonOutput_({ ok: false, error: err.message || String(err) });
    }
  }

  const template = HtmlService.createTemplateFromFile('index');
  let webAppUrl = '';
  try {
    webAppUrl = ScriptApp.getService().getUrl() || '';
  } catch (err) {
    webAppUrl = '';
  }

  const htmlOutput = template.evaluate()
    .setTitle('Sistem Absensi & Logistik Event — ROS Team')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1.0, maximum-scale=5.0');

  const urlParams = (e && e.parameter) ? e.parameter : {};
  const rawHtml = htmlOutput.getContent();
  const safeJson = (val) => JSON.stringify(val).replace(/</g, '\\u003c');
  const injectionScript = [
    '<script>',
    `window.__GAS_WEB_APP_URL__ = ${safeJson(webAppUrl)};`,
    `window.__GAS_URL_PARAMS__ = ${safeJson(urlParams)};`,
    `window.__ROS_PUBLIC_FRONTEND_URL__ = ${safeJson(PUBLIC_FRONTEND_URL)};`,
    '</script>'
  ].join('\n');

  const modifiedHtml = rawHtml.includes('<head>')
    ? rawHtml.replace('<head>', `<head>\n${injectionScript}`)
    : rawHtml.replace('</head>', `${injectionScript}\n</head>`);

  return HtmlService.createHtmlOutput(modifiedHtml)
    .setTitle('Sistem Absensi & Logistik Event — ROS Team')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1.0, maximum-scale=5.0');
}

/**
 * Fungsi bantu yang dijalankan satu kali di editor Google Apps Script
 * untuk membuat folder utama "Data Absensi" dan memicu persetujuan izin akses.
 */
function setupPermissionsAndFolder() {
  const folder = getOrCreateMasterFolder_();
  Logger.log('Folder Google Drive siap: ' + folder.getName() + ' (ID: ' + folder.getId() + ')');
  return {
    folderName: folder.getName(),
    folderId: folder.getId(),
    status: 'OK'
  };
}

// ============================================================================
// 2. UTILITAS HELPER, CONCURRENCY LOCK & REGISTRY MULTI-EVENT
// ============================================================================

/**
 * Menjalankan operasi penulisan di dalam ScriptLock untuk mencegah tabrakan data
 * saat petugas (ROS00-ROS10) dan peserta (QR) mengirim data bersamaan.
 */
function withScriptLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

/**
 * Menstandarkan kode profil petugas menjadi format ROS00 - ROS10.
 */
function normalizeRoleCode_(role) {
  const r = String(role || '').trim().toUpperCase();
  if (r === 'ROS0' || r === 'ROSA0' || r === 'ROSS00') return 'ROS00';
  if (/^ROS([1-9])$/.test(r)) return 'ROS0' + r.slice(3);
  return r;
}

/**
 * Menormalisasi nomor HP agar selalu diawali angka "08"
 * (contoh: 812... -> 0812..., 62812... -> 0812..., +62812... -> 0812...).
 */
function formatPhoneLeadingZero_(phone) {
  let digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('6208')) {
    digits = '08' + digits.slice(4);
  } else if (digits.startsWith('628')) {
    digits = '08' + digits.slice(3);
  } else if (digits.startsWith('62')) {
    digits = '08' + digits.slice(2).replace(/^0+/, '');
  } else if (digits.startsWith('008')) {
    digits = '08' + digits.slice(3);
  } else if (digits.startsWith('08')) {
    // Sudah berawalan 08
  } else if (digits.startsWith('8')) {
    digits = '0' + digits;
  } else if (digits.startsWith('0')) {
    digits = '08' + digits.slice(1);
  } else {
    digits = '08' + digits;
  }
  return digits;
}

/**
 * Pemetaan otomatis warna Rompi berdasarkan Profesi peserta:
 * - Putih: Dokter, Psikolog
 * - Merah Hitam: Perawat, Bidan, Apoteker, Fisioterapis, Driver Ambulance
 * - Biru: Henchmen
 */
function getRompiColorByProfession_(profession) {
  const prof = String(profession || '').trim();
  if (prof === 'Dokter' || prof === 'Psikolog') return 'Putih';
  if (prof === 'Henchmen') return 'Biru';
  if (['Perawat', 'Bidan', 'Apoteker', 'Fisioterapis', 'Driver Ambulance'].includes(prof)) {
    return 'Merah Hitam';
  }
  return 'Merah Hitam';
}

/**
 * Menghasilkan stempel waktu standar Waktu Indonesia Barat (WIB).
 */
function formatTimestampWIB_(dateObj) {
  const d = dateObj || new Date();
  return Utilities.formatDate(d, 'Asia/Jakarta', 'dd/MM/yyyy, HH:mm:ss') + ' WIB';
}

/**
 * Mengambil atau membuat folder utama "Data Absensi" di Google Drive.
 */
function getOrCreateMasterFolder_() {
  const folders = DriveApp.getFoldersByName(MASTER_FOLDER_NAME);
  if (folders.hasNext()) {
    return folders.next();
  }
  return DriveApp.createFolder(MASTER_FOLDER_NAME);
}

/**
 * Membaca daftar registry multi-event aktif dari ScriptProperties.
 */
function getRegistry_() {
  const props = PropertiesService.getScriptProperties();
  const raw = props.getProperty(PROP_KEY_REGISTRY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.events)) {
        return parsed;
      }
    } catch (e) {}
  }
  return { activeEventId: null, events: [] };
}

/**
 * Menyimpan daftar registry multi-event aktif ke ScriptProperties.
 */
function saveRegistry_(registry) {
  const props = PropertiesService.getScriptProperties();
  props.setProperty(PROP_KEY_REGISTRY, JSON.stringify(registry));
}

/**
 * Menormalkan struktur objek stok logistik HT (Hitam, Merah, Army Hijau)
 * dan Rompi (Putih, Merah Hitam, Biru) agar bekerja simetris.
 */
function normalizeStockObject_(stock) {
  const s = stock || {};
  const htHitam = Math.max(0, parseInt(s.htHitam, 10) || 0);
  const htMerah = Math.max(0, parseInt(s.htMerah, 10) || 0);
  const htArmyHijau = Math.max(0, parseInt(s.htArmyHijau, 10) || 0);
  const rawHtTotal = parseInt(s.htTotal, 10);
  const htTotal = !isNaN(rawHtTotal)
    ? Math.max(0, rawHtTotal)
    : (htHitam + htMerah + htArmyHijau);

  const rompiPutih = Math.max(0, parseInt(s.rompiPutih, 10) || 0);
  const rompiMerahHitam = Math.max(0, parseInt(s.rompiMerahHitam, 10) || 0);
  const rompiBiru = Math.max(0, parseInt(s.rompiBiru, 10) || 0);
  const rawRompiTotal = parseInt(s.rompiTotal, 10);
  const rompiTotal = !isNaN(rawRompiTotal)
    ? Math.max(0, rawRompiTotal)
    : (rompiPutih + rompiMerahHitam + rompiBiru);

  return {
    htTotal: htTotal,
    htHitam: htHitam,
    htMerah: htMerah,
    htArmyHijau: htArmyHijau,
    htDatabase: normalizeHtDatabaseList_(s.htDatabase),
    htDatabaseFileName: s.htDatabaseFileName || 'ros_ht_inventory_database.xlsx (#ROS-HT01 – #ROS-HT100)',
    htIsSubmitted: Boolean(s.htIsSubmitted),
    htUpdatedBy: s.htUpdatedBy || null,
    htUpdatedAt: s.htUpdatedAt || null,
    rompiTotal: rompiTotal,
    rompiPutih: rompiPutih,
    rompiMerahHitam: rompiMerahHitam,
    rompiBiru: rompiBiru,
    rompiIsSubmitted: Boolean(s.rompiIsSubmitted),
    rompiUpdatedBy: s.rompiUpdatedBy || null,
    rompiUpdatedAt: s.rompiUpdatedAt || null
  };
}

function getDefaultMealQuotas_() {
  return {
    'Makan Pagi': { qty: 0, isSubmitted: false, updatedBy: null, updatedAt: null },
    'Makan Siang': { qty: 0, isSubmitted: false, updatedBy: null, updatedAt: null },
    'Makan Malam': { qty: 0, isSubmitted: false, updatedBy: null, updatedAt: null }
  };
}

// ============================================================================
// 3. MANAJEMEN GOOGLE SPREADSHEET PER EVENT (REKAM SELURUH AKTIVITAS)
// ============================================================================

/**
 * Membuat file Google Spreadsheet baru bernama "{Nama Event} - {Tanggal Event}"
 * di dalam folder Google Drive "Data Absensi" dengan 4 sheet standar:
 * - Info_Event
 * - Daftar_Peserta
 * - Konsumsi_Event
 * - Log_Aktivitas_Event
 */
function createEventSpreadsheet_(eventMeta) {
  const folder = getOrCreateMasterFolder_();
  const ssTitle = `${eventMeta.name} - ${eventMeta.date}`;
  const ss = SpreadsheetApp.create(ssTitle);
  const file = DriveApp.getFileById(ss.getId());
  file.moveTo(folder);

  // Sheet 1: Info_Event
  const sheetInfo = ss.getSheets()[0];
  sheetInfo.setName('Info_Event');
  sheetInfo.getRange(1, 1, 1, 2)
    .setValues([['Key', 'Value']])
    .setFontWeight('bold')
    .setBackground('#232b20')
    .setFontColor('#F09b49');
  sheetInfo.setFrozenRows(1);

  // Sheet 2: Daftar_Peserta
  const sheetPeserta = ss.insertSheet('Daftar_Peserta');
  const pesertaHeaders = [
    'ID', 'EventID', 'Nama_Lengkap', 'No_HP', 'Profesi', 'Tim',
    'Absen_Datang', 'Absen_Pulang',
    'Status_HT', 'Nomor_HT', 'Warna_HT', 'Opsi_Headset', 'HT_Ambil_At', 'HT_Ambil_By', 'HT_Kembali_At', 'HT_Kembali_By',
    'Status_Rompi', 'Warna_Rompi', 'Rompi_Ambil_At', 'Rompi_Ambil_By', 'Rompi_Kembali_At', 'Rompi_Kembali_By',
    'Logs_JSON'
  ];
  sheetPeserta.getRange(1, 1, 1, pesertaHeaders.length)
    .setValues([pesertaHeaders])
    .setFontWeight('bold')
    .setBackground('#232b20')
    .setFontColor('#F09b49');
  sheetPeserta.getRange('D:D').setNumberFormat('@');
  sheetPeserta.getRange('J:J').setNumberFormat('@');
  sheetPeserta.setFrozenRows(1);

  // Sheet 3: Konsumsi_Event
  const sheetKonsumsi = ss.insertSheet('Konsumsi_Event');
  const konsumsiHeaders = [
    'ID', 'EventID', 'Sesi_Makan', 'Nama_Katim', 'Tim_Sektor', 'Jumlah_Porsi', 'Petugas', 'Timestamp'
  ];
  sheetKonsumsi.getRange(1, 1, 1, konsumsiHeaders.length)
    .setValues([konsumsiHeaders])
    .setFontWeight('bold')
    .setBackground('#232b20')
    .setFontColor('#F09b49');
  sheetKonsumsi.setFrozenRows(1);

  // Sheet 4: Log_Aktivitas_Event (Rekam jejak seluruh aktivitas event per Spreadsheet)
  const sheetLog = ss.insertSheet('Log_Aktivitas_Event');
  const logHeaders = [
    'Timestamp', 'Kategori', 'Petugas_Aktor', 'Detail_Aktivitas', 'Data_Terkait'
  ];
  sheetLog.getRange(1, 1, 1, logHeaders.length)
    .setValues([logHeaders])
    .setFontWeight('bold')
    .setBackground('#232b20')
    .setFontColor('#F09b49');
  sheetLog.setFrozenRows(1);

  syncEventMetaToSheet_(ss, eventMeta);
  appendEventActivityLog_(ss, 'EVENT_CREATED', 'ROS00', `Event "${eventMeta.name}" dibuat & diaktifkan di ${eventMeta.location}`, eventMeta.date);
  return ss.getId();
}

/**
 * Mencatat setiap aktivitas operasional event ke worksheet Log_Aktivitas_Event
 * di dalam Spreadsheet masing-masing event agar seluruh riwayat terekam permanen.
 */
function appendEventActivityLog_(ss, category, actor, detail, relatedData) {
  if (!ss) return;
  let sheet = ss.getSheetByName('Log_Aktivitas_Event');
  if (!sheet) {
    sheet = ss.insertSheet('Log_Aktivitas_Event');
    const logHeaders = ['Timestamp', 'Kategori', 'Petugas_Aktor', 'Detail_Aktivitas', 'Data_Terkait'];
    sheet.getRange(1, 1, 1, logHeaders.length)
      .setValues([logHeaders])
      .setFontWeight('bold')
      .setBackground('#232b20')
      .setFontColor('#F09b49');
    sheet.setFrozenRows(1);
  }
  const ts = formatTimestampWIB_();
  sheet.appendRow([
    ts,
    String(category || 'AKTIVITAS'),
    String(actor || '-'),
    String(detail || ''),
    String(relatedData || '-')
  ]);
}

/**
 * Memastikan event memiliki file Google Spreadsheet aktif di folder "Data Absensi".
 */
function ensureEventSpreadsheet_(evt, registry) {
  if (!evt) return null;
  let ss = openEventSpreadsheet_(evt.spreadsheetId);
  if (!ss) {
    evt.spreadsheetId = createEventSpreadsheet_(evt);
    if (registry) saveRegistry_(registry);
    ss = openEventSpreadsheet_(evt.spreadsheetId);
  }
  return ss;
}

/**
 * Menyinkronkan identitas event, status aktivasi/penyelesaian, stok logistik,
 * dan kuota konsumsi ke worksheet Info_Event.
 */
function syncEventMetaToSheet_(ss, eventMeta) {
  const sheet = ss.getSheetByName('Info_Event');
  if (!sheet) return;
  const stock = normalizeStockObject_(eventMeta.logisticsStock);
  const quotas = eventMeta.mealQuotas || getDefaultMealQuotas_();

  const rows = [
    ['Key', 'Value'],
    ['id', eventMeta.id],
    ['name', eventMeta.name],
    ['date', eventMeta.date],
    ['location', eventMeta.location],
    ['isActivated', String(eventMeta.isActivated !== false)],
    ['isEnded', String(Boolean(eventMeta.isEnded))],
    ['endedBy', eventMeta.endedBy || ''],
    ['endedAt', eventMeta.endedAt || ''],
    ['createdAt', eventMeta.createdAt || ''],
    ['stock_HT_Summary', `Total: ${stock.htTotal} (Hitam: ${stock.htHitam}, Merah: ${stock.htMerah}, Army Hijau: ${stock.htArmyHijau})`],
    ['stock_Rompi_Summary', `Total: ${stock.rompiTotal} (Putih: ${stock.rompiPutih}, Merah Hitam: ${stock.rompiMerahHitam}, Biru: ${stock.rompiBiru})`],
    ['kuota_Konsumsi_Summary', `Pagi: ${(quotas['Makan Pagi'] && quotas['Makan Pagi'].qty) || 0}, Siang: ${(quotas['Makan Siang'] && quotas['Makan Siang'].qty) || 0}, Malam: ${(quotas['Makan Malam'] && quotas['Makan Malam'].qty) || 0}`],
    ['last_Synced_At', formatTimestampWIB_()],
    ['logisticsStock_JSON', JSON.stringify(stock)],
    ['mealQuotas_JSON', JSON.stringify(quotas)]
  ];

  sheet.clearContents();
  sheet.getRange(1, 1, rows.length, 2).setValues(rows);
  sheet.getRange(1, 1, 1, 2)
    .setFontWeight('bold')
    .setBackground('#232b20')
    .setFontColor('#F09b49');
}

function openEventSpreadsheet_(spreadsheetId) {
  if (!spreadsheetId) return null;
  try {
    return SpreadsheetApp.openById(spreadsheetId);
  } catch (e) {
    return null;
  }
}

/**
 * Membaca daftar peserta dari sheet Daftar_Peserta.
 */
function readParticipantsFromSheet_(ss, eventId) {
  const sheet = ss.getSheetByName('Daftar_Peserta');
  if (!sheet) return [];
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];

  const lastCol = Math.max(22, sheet.getLastColumn());
  const hasNomorHtCol = lastCol >= 23;
  const values = sheet.getRange(2, 1, lastRow - 1, hasNomorHtCol ? 23 : 22).getValues();
  return values
    .filter(r => String(r[0] || '').trim() !== '')
    .map(r => {
      let logs = [];
      const logsRaw = hasNomorHtCol ? r[22] : r[21];
      try {
        logs = logsRaw ? JSON.parse(String(logsRaw)) : [];
      } catch (e) {
        logs = [];
      }
      const prof = String(r[4] || 'Dokter');
      return {
        id: String(r[0]),
        eventId: String(r[1] || eventId),
        name: String(r[2] || ''),
        phone: formatPhoneLeadingZero_(r[3]),
        profession: prof,
        team: String(r[5] || '-'),
        datangAt: r[6] ? String(r[6]) : null,
        pulangAt: r[7] ? String(r[7]) : null,
        htStatus: String(r[8] || 'Belum Diambil'),
        htNumber: hasNomorHtCol ? String(r[9] || '-') : '-',
        htColor: String((hasNomorHtCol ? r[10] : r[9]) || '-'),
        htHeadset: String((hasNomorHtCol ? r[11] : r[10]) || '-'),
        htAmbilAt: (hasNomorHtCol ? r[12] : r[11]) ? String(hasNomorHtCol ? r[12] : r[11]) : null,
        htAmbilBy: (hasNomorHtCol ? r[13] : r[12]) ? String(hasNomorHtCol ? r[13] : r[12]) : null,
        htKembaliAt: (hasNomorHtCol ? r[14] : r[13]) ? String(hasNomorHtCol ? r[14] : r[13]) : null,
        htKembaliBy: (hasNomorHtCol ? r[15] : r[14]) ? String(hasNomorHtCol ? r[15] : r[14]) : null,
        rompiStatus: String((hasNomorHtCol ? r[16] : r[15]) || 'Belum Diambil'),
        rompiColor: (hasNomorHtCol ? r[17] : r[16]) ? String(hasNomorHtCol ? r[17] : r[16]) : getRompiColorByProfession_(prof),
        rompiAmbilAt: (hasNomorHtCol ? r[18] : r[17]) ? String(hasNomorHtCol ? r[18] : r[17]) : null,
        rompiAmbilBy: (hasNomorHtCol ? r[19] : r[18]) ? String(hasNomorHtCol ? r[19] : r[18]) : null,
        rompiKembaliAt: (hasNomorHtCol ? r[20] : r[19]) ? String(hasNomorHtCol ? r[20] : r[19]) : null,
        rompiKembaliBy: (hasNomorHtCol ? r[21] : r[20]) ? String(hasNomorHtCol ? r[21] : r[20]) : null,
        logs: Array.isArray(logs) ? logs : []
      };
    });
}

/**
 * Menulis seluruh daftar peserta ke sheet Daftar_Peserta dengan kolom No_HP
 * dan Nomor_HT diformat sebagai teks bersih (@) agar angka 0 di depan ('08...') tidak hilang.
 */
function writeParticipantsToSheet_(ss, participants) {
  const sheet = ss.getSheetByName('Daftar_Peserta');
  if (!sheet) return;
  const lastRow = sheet.getLastRow();
  if (lastRow >= 2) {
    sheet.getRange(2, 1, lastRow - 1, Math.max(23, sheet.getLastColumn())).clearContent();
  }
  if (!participants || !participants.length) return;

  const pesertaHeaders = [
    'ID', 'EventID', 'Nama_Lengkap', 'No_HP', 'Profesi', 'Tim',
    'Absen_Datang', 'Absen_Pulang',
    'Status_HT', 'Nomor_HT', 'Warna_HT', 'Opsi_Headset', 'HT_Ambil_At', 'HT_Ambil_By', 'HT_Kembali_At', 'HT_Kembali_By',
    'Status_Rompi', 'Warna_Rompi', 'Rompi_Ambil_At', 'Rompi_Ambil_By', 'Rompi_Kembali_At', 'Rompi_Kembali_By',
    'Logs_JSON'
  ];
  sheet.getRange(1, 1, 1, pesertaHeaders.length).setValues([pesertaHeaders]);

  const rows = participants.map(p => {
    const cleanPhone = formatPhoneLeadingZero_(p.phone);
    return [
      p.id,
      p.eventId,
      p.name,
      cleanPhone || '',
      p.profession,
      p.team || '-',
      p.datangAt || '',
      p.pulangAt || '',
      p.htStatus || 'Belum Diambil',
      p.htNumber || '-',
      p.htColor || '-',
      p.htHeadset || '-',
      p.htAmbilAt || '',
      p.htAmbilBy || '',
      p.htKembaliAt || '',
      p.htKembaliBy || '',
      p.rompiStatus || 'Belum Diambil',
      p.rompiColor || getRompiColorByProfession_(p.profession),
      p.rompiAmbilAt || '',
      p.rompiAmbilBy || '',
      p.rompiKembaliAt || '',
      p.rompiKembaliBy || '',
      JSON.stringify(p.logs || [])
    ];
  });

  sheet.getRange(2, 4, rows.length, 1).setNumberFormat('@');
  sheet.getRange(2, 10, rows.length, 1).setNumberFormat('@');
  sheet.getRange(2, 1, rows.length, 23).setValues(rows);
}

/**
 * Membaca daftar catatan konsumsi dari sheet Konsumsi_Event.
 */
function readConsumptionsFromSheet_(ss, eventId) {
  const sheet = ss.getSheetByName('Konsumsi_Event');
  if (!sheet) return [];
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];

  const values = sheet.getRange(2, 1, lastRow - 1, 8).getValues();
  return values
    .filter(r => String(r[0] || '').trim() !== '')
    .map(r => ({
      id: String(r[0]),
      eventId: String(r[1] || eventId),
      mealType: String(r[2] || 'Makan Siang'),
      katimName: String(r[3] || ''),
      team: String(r[4] || '-'),
      qty: Math.max(1, parseInt(r[5], 10) || 1),
      recordedBy: String(r[6] || '-'),
      timestamp: String(r[7] || '')
    }));
}

/**
 * Menulis daftar catatan konsumsi ke sheet Konsumsi_Event.
 */
function writeConsumptionsToSheet_(ss, consumptions) {
  const sheet = ss.getSheetByName('Konsumsi_Event');
  if (!sheet) return;
  const lastRow = sheet.getLastRow();
  if (lastRow >= 2) {
    sheet.getRange(2, 1, lastRow - 1, 8).clearContent();
  }
  if (!consumptions || !consumptions.length) return;

  const rows = consumptions.map(c => [
    c.id,
    c.eventId,
    c.mealType,
    c.katimName,
    c.team || '-',
    Math.max(1, parseInt(c.qty, 10) || 1),
    c.recordedBy || '-',
    c.timestamp || ''
  ]);

  sheet.getRange(2, 1, rows.length, 8).setValues(rows);
}

// ============================================================================
// 4. ENDPOINT API UNTUK FRONTEND (DIPANGGIL MELALUI google.script.run)
// ============================================================================

/**
 * Mengambil state awal dan pembaruan realtime dashboard petugas (ROS00 - ROS10).
 */
function apiGetInitialState(targetEventId, role) {
  const registry = getRegistry_();
  const normRole = normalizeRoleCode_(role);
  const events = (registry.events || []).map(e => ({
    ...e,
    logisticsStock: normalizeStockObject_(e.logisticsStock),
    mealQuotas: e.mealQuotas || getDefaultMealQuotas_()
  }));
  const activeEvents = events.filter(e => e.isActivated !== false && !e.isEnded);

  let chosen = null;
  if (normRole === 'ROS00') {
    if (targetEventId) {
      chosen = events.find(e => e.id === targetEventId) || null;
      if (chosen && registry.activeEventId !== chosen.id) {
        registry.activeEventId = chosen.id;
        saveRegistry_(registry);
      }
    }
    if (!chosen) {
      chosen = events.find(e => e.id === registry.activeEventId) || events[0] || null;
    }
  } else {
    if (targetEventId) {
      chosen = activeEvents.find(e => e.id === targetEventId) || null;
    }
    if (!chosen) {
      chosen = activeEvents.find(e => e.id === registry.activeEventId) || activeEvents[0] || events[0] || null;
    }
  }

  let participants = [];
  let consumptions = [];
  if (chosen && chosen.spreadsheetId) {
    const ss = openEventSpreadsheet_(chosen.spreadsheetId);
    if (ss) {
      participants = readParticipantsFromSheet_(ss, chosen.id);
      consumptions = readConsumptionsFromSheet_(ss, chosen.id);
    }
  }

  return {
    activeEvent: chosen,
    activeEvents: activeEvents,
    events: events,
    participants: participants,
    consumptions: consumptions
  };
}

/**
 * Mengambil data khusus Portal Peserta saat QR Code dipindai.
 */
function apiGetParticipantPortalData(targetEventId) {
  const registry = getRegistry_();
  const events = (registry.events || []).map(e => ({
    ...e,
    logisticsStock: normalizeStockObject_(e.logisticsStock),
    mealQuotas: e.mealQuotas || getDefaultMealQuotas_()
  }));
  const activeEvents = events.filter(e => e.isActivated !== false && !e.isEnded);

  let chosen = null;
  if (targetEventId) {
    chosen = events.find(e => e.id === targetEventId) || null;
  }
  if (!chosen) {
    chosen = activeEvents.find(e => e.id === registry.activeEventId) || activeEvents[0] || events[0] || null;
  }

  let participants = [];
  if (chosen && chosen.spreadsheetId) {
    const ss = openEventSpreadsheet_(chosen.spreadsheetId);
    if (ss) {
      participants = readParticipantsFromSheet_(ss, chosen.id);
    }
  }

  return {
    activeEvent: chosen,
    activeEvents: activeEvents,
    events: events,
    participants: participants,
    consumptions: []
  };
}

/**
 * Menyimpan & mengaktifkan event baru atau mengaktifkan kembali event tersimpan (Khusus ROS00).
 * Otomatis membuat file Google Spreadsheet baru bernama "{Nama Event} - {Tanggal Event}"
 * di dalam folder "Data Absensi" di Google Drive.
 */
function apiSaveEventSetting(role, payload) {
  return withScriptLock_(() => {
    if (normalizeRoleCode_(role) !== 'ROS00') {
      throw new Error('Hanya ROS00 yang dapat mengatur dan mengaktifkan event.');
    }

    const name = String((payload && payload.name) || '').trim();
    const date = String((payload && payload.date) || '').trim();
    const location = String((payload && payload.location) || '').trim();
    if (!name || !date || !location) {
      throw new Error('Nama Event, Tanggal Event, dan Venue wajib diisi.');
    }

    const registry = getRegistry_();
    const forceCreateNew = Boolean(payload && payload.createNew);

    let target = forceCreateNew
      ? null
      : registry.events.find(
          e => e.name.toLowerCase() === name.toLowerCase() &&
               e.date === date &&
               e.location.toLowerCase() === location.toLowerCase()
        );

    if (!target) {
      const activeCount = registry.events.filter(e => e.isActivated !== false && !e.isEnded).length;
      if (activeCount >= MAX_ACTIVE_EVENTS) {
        throw new Error(`Maksimal ${MAX_ACTIVE_EVENTS} event dapat aktif bersamaan. Nonaktifkan salah satu event terlebih dahulu.`);
      }

      const newId = 'EVT_' + Date.now();
      target = {
        id: newId,
        name: name,
        date: date,
        location: location,
        folderName: MASTER_FOLDER_NAME,
        spreadsheetName: `${name} - ${date}`,
        spreadsheetId: null,
        isActivated: true,
        isEnded: false,
        createdAt: formatTimestampWIB_(),
        logisticsStock: normalizeStockObject_({}),
        mealQuotas: getDefaultMealQuotas_()
      };

      target.spreadsheetId = createEventSpreadsheet_(target);
      registry.events.unshift(target);
    } else {
      if (target.isActivated === false) {
        const activeCount = registry.events.filter(e => e.id !== target.id && e.isActivated !== false && !e.isEnded).length;
        if (activeCount >= MAX_ACTIVE_EVENTS) {
          throw new Error(`Maksimal ${MAX_ACTIVE_EVENTS} event dapat aktif bersamaan.`);
        }
      }
      target.isActivated = true;
      const ss = ensureEventSpreadsheet_(target, registry);
      if (ss) {
        syncEventMetaToSheet_(ss, target);
        appendEventActivityLog_(ss, 'EVENT_ACTIVATED', 'ROS00', `Event "${target.name}" diaktifkan kembali`, target.location);
      }
    }

    registry.activeEventId = target.id;
    saveRegistry_(registry);
    return target;
  });
}

/**
 * Mengubah status aktivasi event (ON/OFF) secara realtime untuk ROS01-ROS10 (Khusus ROS00).
 */
function apiSetEventActivatedStatus(role, eventId, isActivated) {
  return withScriptLock_(() => {
    if (normalizeRoleCode_(role) !== 'ROS00') {
      throw new Error('Hanya ROS00 yang dapat mengubah status aktivasi event.');
    }

    const registry = getRegistry_();
    const target = registry.events.find(e => e.id === eventId);
    if (!target) throw new Error('Event tidak ditemukan.');

    if (Boolean(isActivated)) {
      const otherActive = registry.events.filter(e => e.id !== eventId && e.isActivated !== false && !e.isEnded).length;
      if (otherActive >= MAX_ACTIVE_EVENTS) {
        throw new Error(`Maksimal ${MAX_ACTIVE_EVENTS} event dapat aktif bersamaan.`);
      }
    }

    target.isActivated = Boolean(isActivated);
    const ss = ensureEventSpreadsheet_(target, registry);
    if (ss) {
      syncEventMetaToSheet_(ss, target);
      appendEventActivityLog_(
        ss,
        'EVENT_STATUS',
        'ROS00',
        `Status aktivasi event diubah menjadi ${target.isActivated ? 'AKTIF (ON)' : 'NONAKTIF (OFF)'}`,
        target.name
      );
    }

    saveRegistry_(registry);
    return target;
  });
}

/**
 * Menghapus 1 event dari daftar dashboard (file Spreadsheet di Google Drive tetap aman).
 */
function apiDeleteEvent(role, eventId) {
  return withScriptLock_(() => {
    if (normalizeRoleCode_(role) !== 'ROS00') {
      throw new Error('Hanya ROS00 yang dapat menghapus event tersimpan.');
    }

    const registry = getRegistry_();
    const idx = registry.events.findIndex(e => e.id === eventId);
    if (idx === -1) throw new Error('Event tidak ditemukan.');

    registry.events.splice(idx, 1);
    if (!registry.events.length) {
      registry.activeEventId = null;
    } else if (registry.activeEventId === eventId || !registry.events.some(e => e.id === registry.activeEventId)) {
      registry.activeEventId = registry.events[0].id;
    }

    saveRegistry_(registry);
    return { deletedEventId: eventId, nextActiveEventId: registry.activeEventId };
  });
}

/**
 * Menghapus semua event dari daftar dashboard (file Spreadsheet di Google Drive tetap aman).
 */
function apiDeleteAllEvents(role) {
  return withScriptLock_(() => {
    if (normalizeRoleCode_(role) !== 'ROS00') {
      throw new Error('Hanya ROS00 yang dapat menghapus semua event tersimpan.');
    }

    const registry = getRegistry_();
    registry.events = [];
    registry.activeEventId = null;
    saveRegistry_(registry);
    return { deletedAll: true, nextActiveEventId: null };
  });
}

/**
 * Mengunggah atau menambahkan daftar peserta ke event terpilih (Khusus ROS00).
 * Otomatis memformat nomor HP ke awalan "08..." dan memetakan warna Rompi sesuai profesi.
 */
function apiUploadParticipants(role, eventId, rows) {
  return withScriptLock_(() => {
    if (normalizeRoleCode_(role) !== 'ROS00') {
      throw new Error('Hanya ROS00 yang dapat menambahkan peserta.');
    }

    const registry = getRegistry_();
    const evt = registry.events.find(e => e.id === eventId);
    if (!evt) throw new Error('Event aktif tidak ditemukan.');
    if (evt.isEnded) throw new Error('Pengisian data untuk event ini sudah diakhiri.');

    const ss = ensureEventSpreadsheet_(evt, registry);
    if (!ss) throw new Error('Spreadsheet event tidak ditemukan di Google Drive.');

    const participants = readParticipantsFromSheet_(ss, evt.id);
    let addedCount = 0;

    (rows || []).forEach((r, idx) => {
      const cleanName = String((r && r.name) || '').trim();
      const cleanPhone = formatPhoneLeadingZero_(r && r.phone);
      const cleanProf = PROFESSIONS_LIST.includes(r && r.profession) ? r.profession : 'Dokter';
      const cleanTeam = String((r && r.team) || '-').trim() || '-';
      if (!cleanName) return;

      const existing = participants.find(
        p => p.name.trim().toLowerCase() === cleanName.toLowerCase()
      );

      if (existing) {
        if (cleanPhone) existing.phone = cleanPhone;
        if (r && r.profession) {
          existing.profession = cleanProf;
          existing.rompiColor = getRompiColorByProfession_(cleanProf);
        }
        if (cleanTeam !== '-') existing.team = cleanTeam;
      } else {
        participants.push({
          id: 'PART_' + Date.now() + '_' + idx + '_' + Math.floor(Math.random() * 1000),
          eventId: evt.id,
          name: cleanName,
          phone: cleanPhone,
          profession: cleanProf,
          team: cleanTeam,
          datangAt: null,
          pulangAt: null,
          htStatus: 'Belum Diambil',
          htNumber: '-',
          htColor: '-',
          htHeadset: '-',
          htAmbilAt: null,
          htAmbilBy: null,
          htKembaliAt: null,
          htKembaliBy: null,
          rompiStatus: 'Belum Diambil',
          rompiColor: getRompiColorByProfession_(cleanProf),
          rompiAmbilAt: null,
          rompiAmbilBy: null,
          rompiKembaliAt: null,
          rompiKembaliBy: null,
          logs: []
        });
        addedCount++;
      }
    });

    writeParticipantsToSheet_(ss, participants);
    syncEventMetaToSheet_(ss, evt);
    appendEventActivityLog_(ss, 'PESERTA_UPLOAD', 'ROS00', `Menambahkan/memperbarui ${addedCount} peserta baru (Total: ${participants.length})`, evt.name);
    return addedCount;
  });
}

/**
 * Memperbarui data peserta satuan (Nama Lengkap, No HP, Profesi) oleh petugas ROS00-ROS10.
 */
function apiUpdateParticipant(role, eventId, participantId, payload) {
  return withScriptLock_(() => {
    const normRole = normalizeRoleCode_(role);
    if (!normRole) {
      throw new Error('Sesi petugas tidak valid.');
    }

    const registry = getRegistry_();
    const evt = registry.events.find(e => e.id === eventId);
    if (!evt) throw new Error('Event tidak ditemukan.');
    if (evt.isEnded) throw new Error('Pengisian data untuk event ini sudah diakhiri.');

    const ss = ensureEventSpreadsheet_(evt, registry);
    if (!ss) throw new Error('Spreadsheet event tidak ditemukan.');

    const participants = readParticipantsFromSheet_(ss, evt.id);
    const p = participants.find(item => item.id === participantId);
    if (!p) throw new Error('Data peserta tidak ditemukan.');

    const cleanName = String((payload && payload.name) || '').trim();
    const cleanPhone = formatPhoneLeadingZero_(payload && payload.phone);
    const cleanProf = PROFESSIONS_LIST.includes(payload && payload.profession) ? payload.profession : p.profession;

    if (!cleanName) throw new Error('Nama lengkap wajib diisi.');
    if (!cleanPhone || !cleanPhone.startsWith('08') || cleanPhone.length < 9) {
      throw new Error('Nomor HP wajib diawali 08 dan minimal 9 digit.');
    }

    const oldSummary = `${p.name} (${p.profession}, ${p.phone})`;
    p.name = cleanName;
    p.phone = cleanPhone;
    p.profession = cleanProf;
    p.team = '-';
    p.rompiColor = getRompiColorByProfession_(cleanProf);

    const ts = formatTimestampWIB_();
    p.logs = Array.isArray(p.logs) ? p.logs : [];
    p.logs.unshift(`[${ts}] Data peserta diedit oleh ${normRole}: ${oldSummary} -> ${cleanName} (${cleanProf}, ${cleanPhone})`);

    writeParticipantsToSheet_(ss, participants);
    appendEventActivityLog_(ss, 'PESERTA_EDIT', normRole, `Edit data peserta: ${oldSummary} -> ${cleanName} (${cleanProf}, ${cleanPhone})`, p.id);
    return p;
  });
}

/**
 * Menyimpan database nomor HT (#ROS-HT01 - #ROS-HT100 atau unggahan Excel/CSV) khusus ROS00.
 */
function apiSaveHtDatabase(role, eventId, htList, fileName) {
  return withScriptLock_(() => {
    if (normalizeRoleCode_(role) !== 'ROS00') {
      throw new Error('Upload database HT hanya berlaku untuk ROS00.');
    }

    const registry = getRegistry_();
    const evt = registry.events.find(e => e.id === eventId);
    if (!evt) throw new Error('Event aktif tidak ditemukan.');

    evt.logisticsStock = normalizeStockObject_(evt.logisticsStock);
    evt.logisticsStock.htDatabase = normalizeHtDatabaseList_(htList);
    evt.logisticsStock.htDatabaseFileName = String(fileName || 'Database HT Custom');

    const ss = ensureEventSpreadsheet_(evt, registry);
    if (ss) {
      syncEventMetaToSheet_(ss, evt);
      appendEventActivityLog_(ss, 'HT_DATABASE_UPLOAD', 'ROS00', `Database nomor HT diperbarui (${evt.logisticsStock.htDatabase.length} unit)`, evt.logisticsStock.htDatabaseFileName);
    }

    saveRegistry_(registry);
    return evt;
  });
}

/**
 * Menghapus 1 peserta satuan dari daftar event (Khusus ROS00).
 */
function apiDeleteParticipant(role, eventId, participantId) {
  return withScriptLock_(() => {
    if (normalizeRoleCode_(role) !== 'ROS00') {
      throw new Error('Hanya ROS00 yang dapat menghapus peserta satuan.');
    }

    const registry = getRegistry_();
    const evt = registry.events.find(e => e.id === eventId);
    if (!evt) throw new Error('Event tidak ditemukan.');

    const ss = ensureEventSpreadsheet_(evt, registry);
    if (!ss) throw new Error('Spreadsheet event tidak ditemukan.');

    const participants = readParticipantsFromSheet_(ss, evt.id);
    const idx = participants.findIndex(p => p.id === participantId);
    if (idx === -1) throw new Error('Data peserta tidak ditemukan.');

    const removed = participants.splice(idx, 1)[0];
    writeParticipantsToSheet_(ss, participants);
    appendEventActivityLog_(ss, 'PESERTA_DELETE', 'ROS00', `Menghapus peserta satuan: ${removed.name}`, removed.phone || '-');
    return removed;
  });
}

/**
 * Menghapus seluruh daftar peserta pada event terpilih (Khusus ROS00).
 */
function apiDeleteAllParticipants(role, eventId) {
  return withScriptLock_(() => {
    if (normalizeRoleCode_(role) !== 'ROS00') {
      throw new Error('Hanya ROS00 yang dapat menghapus daftar peserta.');
    }

    const registry = getRegistry_();
    const evt = registry.events.find(e => e.id === eventId);
    if (!evt) throw new Error('Event tidak ditemukan.');

    const ss = ensureEventSpreadsheet_(evt, registry);
    if (!ss) throw new Error('Spreadsheet event tidak ditemukan.');

    writeParticipantsToSheet_(ss, []);
    appendEventActivityLog_(ss, 'PESERTA_DELETE_ALL', 'ROS00', `Menghapus seluruh daftar peserta pada event "${evt.name}"`, evt.id);
    return { deletedAll: true, eventId: eventId };
  });
}

/**
 * Menyimpan Stock HT per warna (Hitam, Merah, Army Hijau) untuk event aktif.
 * Bersifat 1x isi bagi petugas ROS01-ROS10, dapat diedit oleh ROS00.
 */
function apiSaveHtStock(role, eventId, htPayload) {
  return withScriptLock_(() => {
    const normRole = normalizeRoleCode_(role);
    const registry = getRegistry_();
    const evt = registry.events.find(e => e.id === eventId);
    if (!evt) throw new Error('Event aktif tidak ditemukan.');
    if (evt.isActivated === false) throw new Error('Stock hanya dapat diisi untuk event yang sedang diaktivasi.');
    if (evt.isEnded) throw new Error('Pengisian data untuk event ini sudah diakhiri.');

    evt.logisticsStock = normalizeStockObject_(evt.logisticsStock);
    if (normRole !== 'ROS00' && evt.logisticsStock.htIsSubmitted) {
      throw new Error('Stock HT hanya bersifat 1x isi. Edit hanya dapat dilakukan oleh ROS00.');
    }

    const htHitam = Math.max(0, parseInt(htPayload.htHitam, 10) || 0);
    const htMerah = Math.max(0, parseInt(htPayload.htMerah, 10) || 0);
    const htArmyHijau = Math.max(0, parseInt(htPayload.htArmyHijau, 10) || 0);
    const sumColors = htHitam + htMerah + htArmyHijau;
    const htTotal = Math.max(0, parseInt(htPayload.htTotal, 10) || 0);

    if (htTotal !== sumColors) {
      throw new Error(`Jumlah Total HT (${htTotal}) harus sama dengan jumlah HT Hitam + Merah + Army Hijau (${sumColors}).`);
    }

    evt.logisticsStock.htTotal = htTotal;
    evt.logisticsStock.htHitam = htHitam;
    evt.logisticsStock.htMerah = htMerah;
    evt.logisticsStock.htArmyHijau = htArmyHijau;
    evt.logisticsStock.htIsSubmitted = true;
    evt.logisticsStock.htUpdatedBy = normRole;
    evt.logisticsStock.htUpdatedAt = formatTimestampWIB_();

    const ss = ensureEventSpreadsheet_(evt, registry);
    if (ss) {
      syncEventMetaToSheet_(ss, evt);
      appendEventActivityLog_(ss, 'STOCK_HT', normRole, `Simpan Stock HT Total: ${htTotal} (Hitam: ${htHitam}, Merah: ${htMerah}, Army Hijau: ${htArmyHijau})`, evt.name);
    }

    saveRegistry_(registry);
    return evt;
  });
}

/**
 * Menyimpan Stock Rompi per warna (Putih, Merah Hitam, Biru) untuk event aktif.
 * Bersifat 1x isi bagi petugas ROS01-ROS10, dapat diedit oleh ROS00.
 */
function apiSaveRompiStock(role, eventId, rompiPayload) {
  return withScriptLock_(() => {
    const normRole = normalizeRoleCode_(role);
    const registry = getRegistry_();
    const evt = registry.events.find(e => e.id === eventId);
    if (!evt) throw new Error('Event aktif tidak ditemukan.');
    if (evt.isActivated === false) throw new Error('Stock hanya dapat diisi untuk event yang sedang diaktivasi.');
    if (evt.isEnded) throw new Error('Pengisian data untuk event ini sudah diakhiri.');

    evt.logisticsStock = normalizeStockObject_(evt.logisticsStock);
    if (normRole !== 'ROS00' && evt.logisticsStock.rompiIsSubmitted) {
      throw new Error('Stock Rompi hanya bersifat 1x isi. Edit hanya dapat dilakukan oleh ROS00.');
    }

    const rompiPutih = Math.max(0, parseInt(rompiPayload.rompiPutih, 10) || 0);
    const rompiMerahHitam = Math.max(0, parseInt(rompiPayload.rompiMerahHitam, 10) || 0);
    const rompiBiru = Math.max(0, parseInt(rompiPayload.rompiBiru, 10) || 0);
    const sumColors = rompiPutih + rompiMerahHitam + rompiBiru;
    const rompiTotal = Math.max(0, parseInt(rompiPayload.rompiTotal, 10) || 0);

    if (rompiTotal !== sumColors) {
      throw new Error(`Jumlah Total Rompi (${rompiTotal}) harus sama dengan jumlah Rompi Putih + Merah Hitam + Biru (${sumColors}).`);
    }

    evt.logisticsStock.rompiTotal = rompiTotal;
    evt.logisticsStock.rompiPutih = rompiPutih;
    evt.logisticsStock.rompiMerahHitam = rompiMerahHitam;
    evt.logisticsStock.rompiBiru = rompiBiru;
    evt.logisticsStock.rompiIsSubmitted = true;
    evt.logisticsStock.rompiUpdatedBy = normRole;
    evt.logisticsStock.rompiUpdatedAt = formatTimestampWIB_();

    const ss = ensureEventSpreadsheet_(evt, registry);
    if (ss) {
      syncEventMetaToSheet_(ss, evt);
      appendEventActivityLog_(ss, 'STOCK_ROMPI', normRole, `Simpan Stock Rompi Total: ${rompiTotal} (Putih: ${rompiPutih}, Merah Hitam: ${rompiMerahHitam}, Biru: ${rompiBiru})`, evt.name);
    }

    saveRegistry_(registry);
    return evt;
  });
}

/**
 * Menyimpan kuota total konsumsi didapatkan per sesi makan (Makan Pagi, Siang, Malam).
 */
function apiSaveMealQuota(role, eventId, mealType, qty) {
  return withScriptLock_(() => {
    const normRole = normalizeRoleCode_(role);
    const registry = getRegistry_();
    const evt = registry.events.find(e => e.id === eventId);
    if (!evt) throw new Error('Event aktif tidak ditemukan.');
    if (evt.isEnded) throw new Error('Pengisian data untuk event ini sudah diakhiri.');

    evt.mealQuotas = evt.mealQuotas || getDefaultMealQuotas_();
    const anyStaffSubmitted = Object.keys(evt.mealQuotas).some(k => {
      const slot = evt.mealQuotas[k];
      return slot && slot.isSubmitted && slot.updatedBy && slot.updatedBy !== 'ROS00';
    });
    const currentSlot = evt.mealQuotas[mealType] || { qty: 0, isSubmitted: false };

    if (normRole !== 'ROS00' && (currentSlot.isSubmitted || anyStaffSubmitted)) {
      throw new Error('Salah satu petugas ROS01–ROS10 sudah mengisi total konsumsi yang didapatkan. 9 user lainnya tidak dapat menginput lagi (edit hanya oleh ROS00).');
    }

    const cleanQty = Math.max(0, parseInt(qty, 10) || 0);
    evt.mealQuotas[mealType] = {
      qty: cleanQty,
      isSubmitted: true,
      updatedBy: normRole,
      updatedAt: formatTimestampWIB_()
    };

    const ss = ensureEventSpreadsheet_(evt, registry);
    if (ss) {
      syncEventMetaToSheet_(ss, evt);
      appendEventActivityLog_(ss, 'KUOTA_KONSUMSI', normRole, `Set kuota ${mealType}: ${cleanQty} porsi`, evt.name);
    }

    saveRegistry_(registry);
    return evt;
  });
}

/**
 * Mencatat transaksi petugas (Ambil/Kembalikan HT beserta nomor & warna, Ambil/Kembalikan Rompi).
 */
function apiRecordStaffAction(role, eventId, participantId, actionType, extraPayload) {
  return withScriptLock_(() => {
    const normRole = normalizeRoleCode_(role);
    if (!normRole) throw new Error('Sesi petugas tidak valid.');

    const registry = getRegistry_();
    const evt = registry.events.find(e => e.id === eventId);
    if (!evt) throw new Error('Event aktif tidak ditemukan.');
    if (evt.isEnded) throw new Error('Pengisian data untuk event ini sudah diakhiri.');

    const ss = ensureEventSpreadsheet_(evt, registry);
    if (!ss) throw new Error('Spreadsheet event tidak ditemukan.');

    const participants = readParticipantsFromSheet_(ss, evt.id);
    const p = participants.find(item => item.id === participantId);
    if (!p) throw new Error('Data peserta tidak ditemukan.');

    const extra = extraPayload || {};
    const htDb = (evt.logisticsStock && evt.logisticsStock.htDatabase) || DEFAULT_HT_INVENTORY_DATABASE_;
    const ts = formatTimestampWIB_();
    p.logs = Array.isArray(p.logs) ? p.logs : [];

    if (actionType === 'HT_AMBIL') {
      if (normRole !== 'ROS00' && p.htAmbilAt) {
        throw new Error('Ambil HT hanya bersifat 1x isi (edit hanya oleh ROS00).');
      }
      const rawNum = String(extra.htNumber || '').trim();
      const matched = rawNum ? findHtInDatabase_(htDb, rawNum) : null;
      const finalNum = matched ? matched.htNumber : (rawNum ? rawNum.toUpperCase() : '-');
      if (finalNum !== '-') {
        const conflict = participants.find(
          o =>
            o.id !== p.id &&
            o.htStatus === 'Dipinjam' &&
            String(o.htNumber || '').toUpperCase() === finalNum.toUpperCase()
        );
        if (conflict) {
          throw new Error(`Nomor HT ${finalNum} sedang dipegang oleh ${conflict.name}.`);
        }
      }
      p.htStatus = 'Dipinjam';
      p.htNumber = finalNum;
      p.htColor = extra.htColor || (matched && matched.color) || 'Hitam';
      p.htHeadset = extra.headsetOption || 'Beserta Headset';
      p.htAmbilAt = ts;
      p.htAmbilBy = normRole;
      p.logs.unshift(`[${ts}] Ambil HT ${finalNum} (${p.htColor} • ${p.htHeadset}) oleh ${normRole}`);
      appendEventActivityLog_(ss, 'HT_AMBIL', normRole, `${p.name} menerima HT ${finalNum} (${p.htColor}, ${p.htHeadset})`, p.id);
    } else if (actionType === 'HT_KEMBALI') {
      if (normRole !== 'ROS00' && p.htKembaliAt) {
        throw new Error('Kembalikan HT hanya bersifat 1x isi (edit hanya oleh ROS00).');
      }
      const rawNum = String(extra.htNumber || '').trim();
      const matched = rawNum ? findHtInDatabase_(htDb, rawNum) : null;
      p.htStatus = 'Dikembalikan';
      p.htNumber = (p.htNumber && p.htNumber !== '-')
        ? p.htNumber
        : (matched ? matched.htNumber : (rawNum ? rawNum.toUpperCase() : '-'));
      p.htKembaliAt = ts;
      p.htKembaliBy = normRole;
      p.logs.unshift(`[${ts}] Kembalikan HT ${p.htNumber} oleh ${normRole}`);
      appendEventActivityLog_(ss, 'HT_KEMBALI', normRole, `${p.name} mengembalikan HT ${p.htNumber}`, p.id);
    } else if (actionType === 'ROMPI_AMBIL') {
      if (normRole !== 'ROS00' && p.rompiAmbilAt) {
        throw new Error('Ambil Rompi hanya bersifat 1x isi (edit hanya oleh ROS00).');
      }
      p.rompiStatus = 'Dipakai';
      p.rompiColor = getRompiColorByProfession_(p.profession);
      p.rompiAmbilAt = ts;
      p.rompiAmbilBy = normRole;
      p.logs.unshift(`[${ts}] Ambil Rompi (${p.rompiColor}) oleh ${normRole}`);
      appendEventActivityLog_(ss, 'ROMPI_AMBIL', normRole, `${p.name} menerima Rompi (${p.rompiColor})`, p.id);
    } else if (actionType === 'ROMPI_KEMBALI') {
      if (normRole !== 'ROS00' && p.rompiKembaliAt) {
        throw new Error('Kembalikan Rompi hanya bersifat 1x isi (edit hanya oleh ROS00).');
      }
      p.rompiStatus = 'Dikembalikan';
      p.rompiColor = p.rompiColor || getRompiColorByProfession_(p.profession);
      p.rompiKembaliAt = ts;
      p.rompiKembaliBy = normRole;
      p.logs.unshift(`[${ts}] Kembalikan Rompi (${p.rompiColor}) oleh ${normRole}`);
      appendEventActivityLog_(ss, 'ROMPI_KEMBALI', normRole, `${p.name} mengembalikan Rompi (${p.rompiColor})`, p.id);
    } else {
      throw new Error('Jenis aksi petugas tidak dikenal: ' + actionType);
    }

    writeParticipantsToSheet_(ss, participants);
    return p;
  });
}

/**
 * Mencatat pengambilan konsumsi oleh Katim ke sheet Konsumsi_Event.
 */
function apiRecordConsumption(role, eventId, payload) {
  return withScriptLock_(() => {
    const normRole = normalizeRoleCode_(role);
    if (!normRole) throw new Error('Sesi petugas tidak valid.');

    const registry = getRegistry_();
    const evt = registry.events.find(e => e.id === eventId);
    if (!evt) throw new Error('Event aktif tidak ditemukan.');
    if (evt.isEnded) throw new Error('Pengisian data untuk event ini sudah diakhiri.');

    const ss = ensureEventSpreadsheet_(evt, registry);
    if (!ss) throw new Error('Spreadsheet event tidak ditemukan.');

    const katimName = String((payload && payload.katimName) || '').trim();
    if (!katimName) throw new Error('Nama Katim wajib diisi.');

    const list = readConsumptionsFromSheet_(ss, evt.id);
    const record = {
      id: 'CONS_' + Date.now(),
      eventId: evt.id,
      mealType: String((payload && payload.mealType) || 'Makan Siang').trim(),
      katimName: katimName,
      team: String((payload && payload.team) || '-').trim() || '-',
      qty: Math.max(1, parseInt(payload && payload.qty, 10) || 1),
      recordedBy: normRole,
      timestamp: formatTimestampWIB_()
    };

    list.unshift(record);
    writeConsumptionsToSheet_(ss, list);
    appendEventActivityLog_(ss, 'KONSUMSI_CATAT', normRole, `${record.mealType}: ${record.qty} porsi oleh Katim ${record.katimName}`, record.id);
    return record;
  });
}

/**
 * Mengedit catatan pengambilan konsumsi (diizinkan untuk ROS00 maupun ROS01-ROS10).
 */
function apiUpdateConsumption(role, eventId, consumptionId, payload) {
  return withScriptLock_(() => {
    const normRole = normalizeRoleCode_(role);
    if (!normRole) throw new Error('Sesi petugas tidak valid.');

    const registry = getRegistry_();
    const evt = registry.events.find(e => e.id === eventId);
    if (!evt) throw new Error('Event aktif tidak ditemukan.');
    if (evt.isEnded) throw new Error('Pengisian data untuk event ini sudah diakhiri.');

    const ss = ensureEventSpreadsheet_(evt, registry);
    if (!ss) throw new Error('Spreadsheet event tidak ditemukan.');

    const list = readConsumptionsFromSheet_(ss, evt.id);
    const item = list.find(c => c.id === consumptionId);
    if (!item) throw new Error('Catatan konsumsi tidak ditemukan.');

    const baseRecorder = String(item.recordedBy || '').replace(/\s*\(Diedit[^)]*\)/g, '').trim() || normRole;
    item.mealType = String((payload && payload.mealType) || item.mealType).trim();
    item.katimName = String((payload && payload.katimName) || item.katimName).trim();
    item.qty = Math.max(1, parseInt(payload && payload.qty, 10) || 1);
    item.recordedBy = `${baseRecorder} (Diedit ${normRole})`;
    item.timestamp = formatTimestampWIB_();

    writeConsumptionsToSheet_(ss, list);
    appendEventActivityLog_(ss, 'KONSUMSI_EDIT', normRole, `Edit konsumsi ${item.mealType}: ${item.qty} porsi (Katim ${item.katimName})`, item.id);
    return item;
  });
}

/**
 * Memverifikasi dan merekam presensi mandiri peserta melalui Portal QR Code.
 */
function apiVerifyParticipantPortal(eventId, payload) {
  return withScriptLock_(() => {
    const registry = getRegistry_();
    const evt = registry.events.find(e => e.id === eventId) || registry.events[0];
    if (!evt) throw new Error('Event tidak ditemukan.');
    if (evt.isActivated === false) throw new Error('Event saat ini sedang dinonaktifkan oleh ROS00.');
    if (evt.isEnded) throw new Error('Pengisian data untuk event ini sudah diakhiri.');

    const ss = ensureEventSpreadsheet_(evt, registry);
    if (!ss) throw new Error('Spreadsheet event tidak ditemukan.');

    const participants = readParticipantsFromSheet_(ss, evt.id);
    const p = participants.find(item => item.id === (payload && payload.participantId));
    if (!p) throw new Error('Nama lengkap tidak ditemukan dalam daftar event.');

    const inputDigits = formatPhoneLeadingZero_(payload && payload.phone);
    if (!inputDigits || !inputDigits.startsWith('08') || inputDigits.length < 9) {
      throw new Error('Nomor HP verifikasi wajib diawali dengan 08 dan minimal 9 digit.');
    }
    if (formatPhoneLeadingZero_(p.phone) !== inputDigits) {
      throw new Error('Nomor HP tidak sesuai dengan nomor yang didaftarkan.');
    }

    const isPulang = String((payload && payload.attendanceType) || 'DATANG').toUpperCase() === 'PULANG';
    const htDb = (evt.logisticsStock && evt.logisticsStock.htDatabase) || DEFAULT_HT_INVENTORY_DATABASE_;
    const ts = formatTimestampWIB_();
    p.logs = Array.isArray(p.logs) ? p.logs : [];

    let verifiedHtNumber = '-';
    if (payload.htChoice === 'YES' || payload.htChoice === 'HT_ONLY') {
      const matchedHt = findHtInDatabase_(htDb, payload.htNumber);
      if (!matchedHt) {
        throw new Error('Nomor HT tidak valid atau belum dipindai dari database HT (#ROS-HT01 – #ROS-HT100).');
      }
      verifiedHtNumber = matchedHt.htNumber;
      if (!isPulang) {
        const conflict = participants.find(
          o =>
            o.id !== p.id &&
            o.htStatus === 'Dipinjam' &&
            String(o.htNumber || '').toUpperCase() === verifiedHtNumber.toUpperCase()
        );
        if (conflict) {
          throw new Error(`HT nomor ${verifiedHtNumber} sedang dipegang oleh ${conflict.name}.`);
        }
      } else if (
        p.htNumber &&
        p.htNumber !== '-' &&
        p.htNumber.toUpperCase() !== verifiedHtNumber.toUpperCase()
      ) {
        throw new Error(`Nomor HT tidak sesuai dengan yang Anda pinjam saat datang (${p.htNumber}).`);
      }
    }

    const assignedRompi = getRompiColorByProfession_(p.profession || payload.profession);

    if (!isPulang) {
      if (p.datangAt) throw new Error('Anda sudah melakukan Absen Datang sebelumnya.');
      p.datangAt = ts;
      if (payload.htChoice === 'YES' || payload.htChoice === 'HT_ONLY') {
        p.htStatus = 'Dipinjam';
        p.htNumber = verifiedHtNumber;
        p.htColor = payload.htColor || 'Hitam';
        p.htHeadset = payload.htChoice === 'YES' ? 'Beserta Headset' : 'Tidak Beserta Headset';
        p.htAmbilAt = ts;
        p.htAmbilBy = 'Peserta (QR)';
      } else {
        p.htStatus = 'Tidak Menerima';
        p.htNumber = '-';
        p.htColor = '-';
      }
      if (payload.rompiChoice === 'YES') {
        p.rompiStatus = 'Dipakai';
        p.rompiColor = assignedRompi;
        p.rompiAmbilAt = ts;
        p.rompiAmbilBy = 'Peserta (QR)';
      }
      p.logs.unshift(`[${ts}] Absen Datang (Mandiri QR • HT: ${p.htNumber})`);
      appendEventActivityLog_(ss, 'ABSEN_DATANG_QR', p.name, `Presensi datang mandiri (HT: ${p.htNumber}, Rompi: ${assignedRompi})`, p.phone);
    } else {
      if (p.pulangAt) throw new Error('Anda sudah melakukan Absen Pulang sebelumnya.');
      p.pulangAt = ts;
      if (payload.htChoice === 'YES' || payload.htChoice === 'HT_ONLY') {
        p.htStatus = 'Dikembalikan';
        p.htNumber = verifiedHtNumber;
        p.htKembaliAt = ts;
        p.htKembaliBy = 'Peserta (QR)';
      } else {
        p.htStatus = 'Tidak Mendapatkan';
      }
      if (payload.rompiChoice === 'YES') {
        p.rompiStatus = 'Dikembalikan';
        p.rompiKembaliAt = ts;
        p.rompiKembaliBy = 'Peserta (QR)';
      }
      p.logs.unshift(`[${ts}] Absen Pulang (Mandiri QR • HT: ${p.htNumber})`);
      appendEventActivityLog_(ss, 'ABSEN_PULANG_QR', p.name, `Presensi pulang mandiri (HT: ${p.htNumber}, Rompi: ${assignedRompi})`, p.phone);
    }

    writeParticipantsToSheet_(ss, participants);
    return p;
  });
}

/**
 * Mengakhiri pengisian data event (arsip di Google Drive tetap aman tersimpan,
 * sedangkan panel Web App kembali bersih ke tampilan default).
 */
function apiSetEventEndedStatus(role, eventId, isEnded) {
  return withScriptLock_(() => {
    const normRole = normalizeRoleCode_(role);
    if (!isEnded && normRole !== 'ROS00') {
      throw new Error('Hanya ROS00 yang dapat membuka kunci pengisian data.');
    }

    const registry = getRegistry_();
    const idx = registry.events.findIndex(e => e.id === eventId);
    if (idx === -1) throw new Error('Event aktif tidak ditemukan.');

    const evt = registry.events[idx];
    const endFlag = Boolean(isEnded);
    evt.isEnded = endFlag;
    evt.isActivated = !endFlag;
    evt.endedBy = endFlag ? normRole : null;
    evt.endedAt = endFlag ? formatTimestampWIB_() : null;

    const ss = openEventSpreadsheet_(evt.spreadsheetId);
    if (ss) {
      syncEventMetaToSheet_(ss, evt);
      appendEventActivityLog_(
        ss,
        endFlag ? 'EVENT_ENDED' : 'EVENT_REOPENED',
        normRole,
        endFlag
          ? `Event "${evt.name}" diakhiri. Arsip Google Spreadsheet tetap aman di folder ${MASTER_FOLDER_NAME}.`
          : `Kunci pengisian data event "${evt.name}" dibuka kembali.`,
        evt.date
      );
    }

    if (endFlag) {
      registry.events.splice(idx, 1);
      if (!registry.events.length) {
        registry.activeEventId = null;
      } else if (registry.activeEventId === eventId || !registry.events.some(e => e.id === registry.activeEventId)) {
        registry.activeEventId = registry.events[0].id;
      }
      saveRegistry_(registry);
      return { completedEventId: eventId, nextActiveEventId: registry.activeEventId, isEnded: true };
    }

    saveRegistry_(registry);
    return evt;
  });
}

// ============================================================================
// 5. ENDPOINT REST API (`doPost`) UNTUK GITHUB PAGES & NODE.JS `/backend`
// ============================================================================

/**
 * Mengembalikan response JSON bersih dengan ContentService (kompatibel lintas origin
 * saat dipanggil dengan Content-Type: text/plain;charset=utf-8 dari GitHub Pages).
 */
function createJsonOutput_(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * Entry point HTTP POST untuk frontend yang di-deploy di GitHub Pages atau Node.js proxy.
 * Menerima JSON: { action: "namaAction", args: { ... }, apiKey?: "..." }
 */
function doPost(e) {
  try {
    const rawBody = (e && e.postData && e.postData.contents) ? String(e.postData.contents) : '{}';
    const body = JSON.parse(rawBody);
    const action = String((body && body.action) || '').trim();
    const args = (body && body.args && typeof body.args === 'object') ? body.args : {};

    if (!action) {
      return createJsonOutput_({ ok: false, error: 'Parameter action wajib diisi.' });
    }

    if (API_SECRET_TOKEN && action !== 'health' && action !== 'ping') {
      const suppliedKey = String((body && body.apiKey) || '').trim();
      if (suppliedKey !== API_SECRET_TOKEN) {
        return createJsonOutput_({ ok: false, error: 'API Key tidak valid.' });
      }
    }

    const data = routeApiAction_(action, args);
    return createJsonOutput_({ ok: true, data: data });
  } catch (err) {
    return createJsonOutput_({
      ok: false,
      error: (err && err.message) ? err.message : String(err)
    });
  }
}

/**
 * Memetakan action REST ke fungsi internal Google Apps Script yang sudah ada.
 */
function routeApiAction_(action, args) {
  const a = args || {};
  switch (action) {
    case 'ping':
    case 'health':
      return {
        status: 'ok',
        service: 'ROS Team Google Apps Script Backend',
        publicFrontendUrl: PUBLIC_FRONTEND_URL || '',
        maxActiveEvents: MAX_ACTIVE_EVENTS,
        timestamp: formatTimestampWIB_()
      };
    case 'getInitialState':
      return apiGetInitialState(a.targetEventId || null, a.role || null);
    case 'getParticipantPortalData':
      return apiGetParticipantPortalData(a.targetEventId || null);
    case 'saveEventSetting':
      return apiSaveEventSetting(a.role, a.payload);
    case 'setEventActivatedStatus':
      return apiSetEventActivatedStatus(a.role, a.eventId, a.isActivated);
    case 'deleteEvent':
      return apiDeleteEvent(a.role, a.eventId);
    case 'deleteAllEvents':
      return apiDeleteAllEvents(a.role);
    case 'uploadParticipants':
      return apiUploadParticipants(a.role, a.eventId, a.rows);
    case 'updateParticipant':
      return apiUpdateParticipant(a.role, a.eventId, a.participantId, a.payload);
    case 'saveHtDatabase':
      return apiSaveHtDatabase(a.role, a.eventId, a.htList, a.fileName);
    case 'deleteParticipant':
      return apiDeleteParticipant(a.role, a.eventId, a.participantId);
    case 'deleteAllParticipants':
      return apiDeleteAllParticipants(a.role, a.eventId);
    case 'saveHtStock':
      return apiSaveHtStock(a.role, a.eventId, a.htPayload);
    case 'saveRompiStock':
      return apiSaveRompiStock(a.role, a.eventId, a.rompiPayload);
    case 'saveMealQuota':
      return apiSaveMealQuota(a.role, a.eventId, a.mealType, a.qty);
    case 'recordStaffAction':
      return apiRecordStaffAction(a.role, a.eventId, a.participantId, a.actionType, a.extraPayload);
    case 'recordConsumption':
      return apiRecordConsumption(a.role, a.eventId, a.payload);
    case 'updateConsumption':
      return apiUpdateConsumption(a.role, a.eventId, a.consumptionId, a.payload);
    case 'verifyParticipantPortal':
      return apiVerifyParticipantPortal(a.eventId, a.payload);
    case 'setEventEndedStatus':
    return apiSetEventEndedStatus(a.role, a.eventId, a.isEnded);
  case 'getMasterHTData':
    return getMasterHTData();
  default:
    throw new Error('Action REST API tidak dikenal: ' + action);
}
}
const MASTER_SHEET_NAME = 'MASTER_HT';

/**
 * Jalankan fungsi ini SEKALI di editor Apps Script untuk membuat
 * daftar master #ROS-HT01 s/d #ROS-HT100 di Google Sheets.
 */
function initMasterHT() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(MASTER_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(MASTER_SHEET_NAME);
  }
  sheet.clear();
  sheet.appendRow(['KODE_QR', 'NAMA_UNIT', 'MERK_TIPE', 'WARNA', 'STATUS', 'PEMEGANG_SAAT_INI', 'LAST_UPDATE']);

  const rows = [];
  for (let i = 1; i <= 100; i++) {
    const num = String(i).padStart(2, '0');
    const code = `#ROS-HT${num}`;
    rows.push([code, `Unit HT ${num}`, 'Baofeng / Weircom', '-', 'TERSEDIA', '-', new Date()]);
  }
  sheet.getRange(2, 1, rows.length, rows[0].length).setValues(rows);
  return 'Berhasil membuat 100 data master #ROS-HT01 s/d #ROS-HT100';
}

/**
 * Mengambil seluruh data master HT dari Google Sheets
 */
function getMasterHTData() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(MASTER_SHEET_NAME);
  if (!sheet) {
    // Jika sheet belum dibuat, kembalikan data default 1-100
    const fallback = {};
    for (let i = 1; i <= 100; i++) {
      const num = String(i).padStart(2, '0');
      const code = `#ROS-HT${num}`;
      fallback[code] = {
        kode: code,
        nama: `Unit HT ${num}`,
        merk: 'Belum diset',
        warna: '-',
        status: 'TERSEDIA',
        pemegang: '-'
      };
    }
    return { status: 'ok', data: fallback };
  }

  const values = sheet.getDataRange().getValues();
  const map = {};
  for (let i = 1; i < values.length; i++) {
    const row = values[i];
    const kode = String(row[0] || '').trim().toUpperCase();
    if (!kode) continue;
    map[kode] = {
      kode: kode,
      nama: row[1] || `Unit HT`,
      merk: row[2] || '-',
      warna: row[3] || '-',
      status: row[4] || 'TERSEDIA',
      pemegang: row[5] || '-'
    };
  }
  return { status: 'ok', data: map };
}
