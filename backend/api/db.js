const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

function assertConfig() {
  if (!SUPABASE_URL || !SUPABASE_KEY) {
    const err = new Error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY environment variables');
    err.statusCode = 500;
    throw err;
  }
}

function headers(extra = {}) {
  assertConfig();
  return {
    apikey: SUPABASE_KEY,
    Authorization: `Bearer ${SUPABASE_KEY}`,
    'Content-Type': 'application/json',
    ...extra,
  };
}

async function request(path, opts = {}) {
  assertConfig();
  const res = await fetch(`${SUPABASE_URL}${path}`, opts);
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch (_e) {
    json = { message: text };
  }
  if (!res.ok) {
    const err = new Error((json && (json.message || json.error || json.hint)) || `Database error (${res.status})`);
    err.statusCode = res.status >= 400 && res.status < 500 ? res.status : 502;
    throw err;
  }
  return json;
}

function select(table, query = '') {
  const qs = query ? `?${query}` : '';
  return request(`/rest/v1/${table}${qs}`, { method: 'GET', headers: headers() });
}

function insert(table, payload) {
  return request(`/rest/v1/${table}`, {
    method: 'POST',
    headers: headers({ Prefer: 'return=representation' }),
    body: JSON.stringify(payload),
  });
}

function update(table, query, patch) {
  return request(`/rest/v1/${table}?${query}`, {
    method: 'PATCH',
    headers: headers({ Prefer: 'return=representation' }),
    body: JSON.stringify(patch),
  });
}

function remove(table, query) {
  return request(`/rest/v1/${table}?${query}`, {
    method: 'DELETE',
    headers: headers({ Prefer: 'return=representation' }),
  });
}

async function createSignedUploadUrl(bucket, filePath) {
  const data = await request(`/storage/v1/object/upload/sign/${bucket}/${filePath}`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify({}),
  });
  return {
    signedUrl: data.url ? `${SUPABASE_URL}/storage/v1${data.url}` : null,
    token: data.token || null,
    path: filePath,
  };
}

async function createSignedDownloadUrl(bucket, filePath, expiresIn = 300) {
  const data = await request(`/storage/v1/object/sign/${bucket}/${filePath}`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify({ expiresIn }),
  });
  return data.signedURL ? `${SUPABASE_URL}/storage/v1${data.signedURL}` : null;
}

module.exports = {
  select,
  insert,
  update,
  remove,
  createSignedUploadUrl,
  createSignedDownloadUrl,
};