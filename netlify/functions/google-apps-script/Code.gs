/** SPIS cloud backend: Google Sheets stores the JSON application state; Drive stores PDFs. */
const STATE_KEY = 'SPIS_STATE_SHEET_ID';
const PDF_FOLDER_KEY = 'SPIS_PDF_FOLDER_ID';
const TOKEN_KEY = 'SPIS_API_TOKEN';

function setupSpisBackend() {
  const props = PropertiesService.getScriptProperties();
  let sheetId = props.getProperty(STATE_KEY);
  if (!sheetId) {
    const ss = SpreadsheetApp.create('SPIS Cloud Database');
    const sh = ss.getSheets()[0]; sh.setName('app_state');
    sh.getRange('A1:D1').setValues([['updated_at', 'revision', 'chunk_no', 'state_json_chunk']]);
    sheetId = ss.getId(); props.setProperty(STATE_KEY, sheetId);
  }
  let folderId = props.getProperty(PDF_FOLDER_KEY);
  if (!folderId) {
    const folder = DriveApp.createFolder('SPIS_PDF_STORAGE');
    folderId = folder.getId(); props.setProperty(PDF_FOLDER_KEY, folderId);
  }
  if (!props.getProperty(TOKEN_KEY)) {
    const token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
    props.setProperty(TOKEN_KEY, token);
  }
  Logger.log('SPIS spreadsheet: https://docs.google.com/spreadsheets/d/' + sheetId + '/edit');
  Logger.log('SPIS PDF folder: https://drive.google.com/drive/folders/' + folderId);
  Logger.log('Copy SPIS_API_TOKEN from Project Settings > Script Properties into Netlify environment variable SPIS_API_TOKEN.');
}

function doGet(e) {
  const p = (e && e.parameter) || {};
  if (!authorized_(p.token)) return out_({ error: 'Unauthorized' });
  if (p.action === 'sync') {
    const state = readState_();
    const rev = state.rev || 0;
    const clientRev = Number(p.rev || 0);
    if (!state.data) return out_({ empty: true, rev: 0, changed: false });
    if (clientRev !== rev) return out_({ empty: false, rev: rev, changed: true, data: state.data });
    return out_({ empty: false, rev: rev, changed: false });
  }
  if (p.action === 'pdf') {
    const name = safeName_(p.filename);
    const files = DriveApp.getFolderById(prop_(PDF_FOLDER_KEY)).getFilesByName(name);
    if (!files.hasNext()) return out_({ error: 'PDF tidak ditemukan.' });
    const file = files.next();
    return out_({ filename: name, base64: Utilities.base64Encode(file.getBlob().getBytes()) });
  }
  return out_({ error: 'Unknown action' });
}

function doPost(e) {
  let body;
  try { body = JSON.parse((e.postData && e.postData.contents) || '{}'); }
  catch (_) { return out_({ error: 'JSON tidak valid.' }); }
  if (!authorized_(body.token)) return out_({ error: 'Unauthorized' });
  if (body.action === 'sync') {
    const lock = LockService.getScriptLock(); lock.waitLock(20000);
    try {
      const old = readState_();
      const rev = (Number(old.rev) || 0) + 1;
      writeState_({ rev: rev, data: body.data || {} });
      return out_({ status: 'saved', rev: rev });
    } finally { lock.releaseLock(); }
  }
  if (body.action === 'upload_pdf') {
    if (!body.base64) return out_({ error: 'File kosong.' });
    const bytes = Utilities.base64Decode(body.base64);
    if (bytes.length > 50 * 1024 * 1024) return out_({ error: 'Ukuran PDF melebihi 50 MB.' });
    const name = safeName_(body.filename);
    const folder = DriveApp.getFolderById(prop_(PDF_FOLDER_KEY));
    const old = folder.getFilesByName(name);
    while (old.hasNext()) old.next().setTrashed(true);
    const file = folder.createFile(Utilities.newBlob(bytes, 'application/pdf', name));
    return out_({ status: 'uploaded', filename: name, driveFileId: file.getId(), url: '/spis_pdf/' + encodeURIComponent(name) });
  }
  return out_({ error: 'Unknown action' });
}

/** Run once after uploading the original ZIP to Google Drive. */
function runLegacyImport() { importLegacyZip('PASTE_DRIVE_ZIP_FILE_ID_HERE'); }

function importLegacyZip(fileId) {
  if (!fileId) throw new Error('Masukkan file ID ZIP dari Google Drive.');
  const zip = DriveApp.getFileById(fileId).getBlob();
  const entries = Utilities.unzip(zip);
  let legacy = null; let pdfCount = 0;
  const folder = DriveApp.getFolderById(prop_(PDF_FOLDER_KEY));
  entries.forEach(blob => {
    const path = blob.getName().replace(/\\/g, '/');
    if (path.endsWith('database_lan_sync.json')) legacy = JSON.parse(blob.getDataAsString('UTF-8'));
    if (path.toLowerCase().includes('database_pdf_spis/') && path.toLowerCase().endsWith('.pdf')) {
      const name = safeName_(path.split('/').pop());
      const existing = folder.getFilesByName(name);
      if (!existing.hasNext()) { folder.createFile(blob.setName(name).setContentType('application/pdf')); pdfCount++; }
    }
  });
  if (!legacy || !legacy.data) throw new Error('database_lan_sync.json tidak ditemukan di ZIP.');
  const stateData = legacy.data;
  const masters = (((stateData || {}).db || {}).masters) || [];
  masters.forEach(m => { if (m.pdfName) m.pdf = '/spis_pdf/' + encodeURIComponent(safeName_(m.pdfName)); });
  writeState_({ rev: Math.max(1, Number(legacy.rev) || 1), data: stateData });
  Logger.log('Import selesai. Master: ' + masters.length + ', PDF baru diimpor: ' + pdfCount + ', total entry ZIP: ' + entries.length);
}

function readState_() {
  const sh = SpreadsheetApp.openById(prop_(STATE_KEY)).getSheetByName('app_state');
  if (sh.getLastRow() < 3) return { rev: 0, data: null };
  const rev = Number(sh.getRange(2, 2).getValue()) || 0;
  const count = sh.getLastRow() - 2;
  const chunks = sh.getRange(3, 4, count, 1).getValues().map(r => String(r[0] || ''));
  const raw = chunks.join('');
  if (!raw) return { rev: 0, data: null };
  const parsed = JSON.parse(raw);
  parsed.rev = rev || parsed.rev || 0;
  return parsed;
}
function writeState_(state) {
  const sh = SpreadsheetApp.openById(prop_(STATE_KEY)).getSheetByName('app_state');
  const raw = JSON.stringify(state);
  const chunkSize = 45000; // safely below Google Sheets' 50,000-character cell limit
  const chunks = [];
  for (let i = 0; i < raw.length; i += chunkSize) chunks.push([chunks.length + 1, raw.slice(i, i + chunkSize)]);
  const last = sh.getLastRow();
  if (last >= 2) sh.getRange(2, 1, last - 1, 4).clearContent();
  sh.getRange(2, 1, 1, 4).setValues([[new Date(), Number(state.rev) || 0, '', '']]);
  if (chunks.length) sh.getRange(3, 3, chunks.length, 2).setValues(chunks);
}
function prop_(key) { const v = PropertiesService.getScriptProperties().getProperty(key); if (!v) throw new Error('Jalankan setupSpisBackend terlebih dahulu: ' + key); return v; }
function authorized_(token) { return !!token && token === prop_(TOKEN_KEY); }
function safeName_(name) { return String(name || 'spis.pdf').split(/[\\/]/).pop().replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 120) || 'spis.pdf'; }
function out_(obj) { return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON); }
