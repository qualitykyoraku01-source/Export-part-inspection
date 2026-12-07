const GAS_URL = process.env.GOOGLE_APPS_SCRIPT_URL;
const API_TOKEN = process.env.SPIS_API_TOKEN;

exports.handler = async (event) => {
  if (!GAS_URL || !API_TOKEN) {
    return json(500, { error: 'Konfigurasi backend belum lengkap. Atur GOOGLE_APPS_SCRIPT_URL dan SPIS_API_TOKEN di Netlify.' });
  }
  const params = event.queryStringParameters || {};
  const action = params.action || (params.file ? 'pdf' : '');
  try {
    if (action === 'sync') {
      if (event.httpMethod === 'GET') {
        const url = new URL(GAS_URL);
        url.searchParams.set('action', 'sync');
        url.searchParams.set('rev', params.rev || '0');
        url.searchParams.set('token', API_TOKEN);
        const r = await fetch(url, { redirect: 'follow' });
        return json(r.status, await r.json());
      }
      if (event.httpMethod === 'POST') {
        const body = JSON.parse(event.body || '{}');
        const r = await gasPost({ action: 'sync', token: API_TOKEN, data: body.data });
        return json(r.status, await r.json());
      }
    }
    if (action === 'upload_pdf' && event.httpMethod === 'POST') {
      const bytes = event.isBase64Encoded
        ? Buffer.from(event.body || '', 'base64')
        : Buffer.from(event.body || '', 'binary');
      if (!bytes.length) return json(400, { error: 'File kosong.' });
      if (bytes.length > 50 * 1024 * 1024) return json(413, { error: 'Ukuran PDF melebihi 50 MB.' });
      const name = safeName(event.headers['x-filename'] || event.headers['X-Filename'] || 'spis.pdf');
      const r = await gasPost({ action: 'upload_pdf', token: API_TOKEN, filename: name, mimeType: 'application/pdf', base64: bytes.toString('base64') });
      const payload = await r.json();
      if (payload.url) payload.url = `/spis_pdf/${encodeURIComponent(payload.filename || name)}`;
      return json(r.status, payload);
    }
    if (action === 'pdf' && event.httpMethod === 'GET') {
      const name = safeName(params.file || '');
      const url = new URL(GAS_URL);
      url.searchParams.set('action', 'pdf');
      url.searchParams.set('filename', name);
      url.searchParams.set('token', API_TOKEN);
      const r = await fetch(url, { redirect: 'follow' });
      const payload = await r.json();
      if (!r.ok || !payload.base64) return json(r.status || 404, { error: payload.error || 'PDF tidak ditemukan.' });
      return {
        statusCode: 200,
        headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${name}"`, 'Cache-Control': 'public, max-age=3600' },
        body: payload.base64,
        isBase64Encoded: true
      };
    }
    return json(404, { error: 'Endpoint tidak ditemukan.' });
  } catch (e) {
    return json(500, { error: 'Kesalahan backend SPIS: ' + (e.message || String(e)) });
  }
};

async function gasPost(payload) {
  return fetch(GAS_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), redirect: 'follow' });
}
function safeName(value) {
  return String(value || 'spis.pdf').split(/[\\/]/).pop().replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 120) || 'spis.pdf';
}
function json(statusCode, obj) {
  return { statusCode, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, body: JSON.stringify(obj) };
}
