const crypto = require('crypto');
const { signToken, verifyToken } = require('./auth');

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';

const APPLE_AUTH_URL = 'https://appleid.apple.com/auth/authorize';
const APPLE_TOKEN_URL = 'https://appleid.apple.com/auth/token';
const APPLE_JWKS_URL = 'https://appleid.apple.com/auth/keys';

const jwksCache = new Map();

function b64urlJson(obj) {
  return Buffer.from(JSON.stringify(obj)).toString('base64url');
}

function getBaseUrl(req) {
  if (process.env.APP_URL) {
    return process.env.APP_URL.replace(/\/$/, '');
  }
  const proto = (req.headers['x-forwarded-proto'] || 'https').split(',')[0].trim();
  const host = (req.headers['x-forwarded-host'] || req.headers.host || 'localhost:3000').split(',')[0].trim();
  return `${proto}://${host}`;
}

function getProviderConfig() {
  return {
    google: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
    apple: Boolean(
      process.env.APPLE_CLIENT_ID &&
      process.env.APPLE_TEAM_ID &&
      process.env.APPLE_KEY_ID &&
      process.env.APPLE_PRIVATE_KEY
    ),
  };
}

function createOAuthState(provider) {
  return signToken({
    type: 'oauth_state',
    provider,
    nonce: crypto.randomBytes(16).toString('hex'),
  });
}

function verifyOAuthState(stateToken, expectedProvider) {
  const decoded = verifyToken(stateToken);
  if (!decoded || decoded.type !== 'oauth_state' || decoded.provider !== expectedProvider) {
    const err = new Error('Invalid or expired OAuth state');
    err.statusCode = 400;
    throw err;
  }
  return decoded;
}

async function fetchJwks(jwksUrl, forceRefresh = false) {
  const cached = jwksCache.get(jwksUrl);
  if (!forceRefresh && cached && cached.expiresAt > Date.now()) {
    return cached.keys;
  }
  const res = await fetch(jwksUrl);
  if (!res.ok) {
    const err = new Error(`Failed to fetch provider keys (${res.status})`);
    err.statusCode = 502;
    throw err;
  }
  const json = await res.json();
  const keys = Array.isArray(json.keys) ? json.keys : [];
  jwksCache.set(jwksUrl, { keys, expiresAt: Date.now() + 10 * 60 * 1000 });
  return keys;
}

async function verifyOidcIdToken(idToken, { jwksUrl, issuers, audiences }) {
  if (!idToken || typeof idToken !== 'string') {
    const err = new Error('Missing ID token from identity provider');
    err.statusCode = 401;
    throw err;
  }

  const parts = idToken.split('.');
  if (parts.length !== 3) {
    const err = new Error('Malformed ID token');
    err.statusCode = 401;
    throw err;
  }

  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8'));
  const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));

  if (header.alg !== 'RS256' || !header.kid) {
    const err = new Error('Unsupported ID token signing algorithm');
    err.statusCode = 401;
    throw err;
  }

  let keys = await fetchJwks(jwksUrl, false);
  let jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) {
    keys = await fetchJwks(jwksUrl, true);
    jwk = keys.find((k) => k.kid === header.kid);
  }
  if (!jwk) {
    const err = new Error('Matching provider signing key not found');
    err.statusCode = 401;
    throw err;
  }

  const publicKey = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  const validSig = crypto.verify(
    'RSA-SHA256',
    Buffer.from(`${headerB64}.${payloadB64}`),
    publicKey,
    Buffer.from(sigB64, 'base64url')
  );
  if (!validSig) {
    const err = new Error('Invalid ID token signature');
    err.statusCode = 401;
    throw err;
  }

  const now = Math.floor(Date.now() / 1000);
  if (!payload.exp || payload.exp < now - 30) {
    const err = new Error('ID token has expired');
    err.statusCode = 401;
    throw err;
  }
  if (!issuers.includes(payload.iss)) {
    const err = new Error('Invalid ID token issuer');
    err.statusCode = 401;
    throw err;
  }
  const allowedAud = audiences.filter(Boolean);
  if (!allowedAud.includes(payload.aud)) {
    const err = new Error('ID token audience mismatch');
    err.statusCode = 401;
    throw err;
  }

  return payload;
}

function buildGoogleAuthUrl(req) {
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
    const err = new Error('Google OAuth is not configured on the server');
    err.statusCode = 503;
    throw err;
  }
  const redirectUri = `${getBaseUrl(req)}/api/auth/google/callback`;
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    access_type: 'online',
    prompt: 'select_account',
    state: createOAuthState('google'),
  });
  return `${GOOGLE_AUTH_URL}?${params.toString()}`;
}

async function exchangeGoogleCode(req, code) {
  const redirectUri = `${getBaseUrl(req)}/api/auth/google/callback`;
  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_CLIENT_ID,
      client_secret: process.env.GOOGLE_CLIENT_SECRET,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    }),
  });
  const data = await res.json();
  if (!res.ok || !data.id_token) {
    const err = new Error(data.error_description || data.error || 'Google token exchange failed');
    err.statusCode = 401;
    throw err;
  }
  return verifyGoogleIdToken(data.id_token);
}

async function verifyGoogleIdToken(idToken) {
  const claims = await verifyOidcIdToken(idToken, {
    jwksUrl: GOOGLE_JWKS_URL,
    issuers: ['https://accounts.google.com', 'accounts.google.com'],
    audiences: [
      process.env.GOOGLE_CLIENT_ID,
      process.env.GOOGLE_IOS_CLIENT_ID,
      process.env.GOOGLE_ANDROID_CLIENT_ID,
    ],
  });
  return {
    provider: 'google',
    subject: String(claims.sub),
    email: claims.email ? String(claims.email).toLowerCase() : null,
    emailVerified: Boolean(claims.email_verified),
    fullName: claims.name || (claims.email ? String(claims.email).split('@')[0] : 'Google User'),
  };
}

function createAppleClientSecret() {
  const rawKey = (process.env.APPLE_PRIVATE_KEY || '').replace(/\\n/g, '\n');
  const now = Math.floor(Date.now() / 1000);
  const header = b64urlJson({ alg: 'ES256', kid: process.env.APPLE_KEY_ID, typ: 'JWT' });
  const payload = b64urlJson({
    iss: process.env.APPLE_TEAM_ID,
    iat: now,
    exp: now + 300,
    aud: 'https://appleid.apple.com',
    sub: process.env.APPLE_CLIENT_ID,
  });
  const signingInput = `${header}.${payload}`;
  const sig = crypto
    .sign('sha256', Buffer.from(signingInput), {
      key: rawKey,
      dsaEncoding: 'ieee-p1363',
    })
    .toString('base64url');
  return `${signingInput}.${sig}`;
}

function buildAppleAuthUrl(req) {
  if (!getProviderConfig().apple) {
    const err = new Error('Sign in with Apple is not configured on the server');
    err.statusCode = 503;
    throw err;
  }
  const redirectUri = `${getBaseUrl(req)}/api/auth/apple/callback`;
  const params = new URLSearchParams({
    client_id: process.env.APPLE_CLIENT_ID,
    redirect_uri: redirectUri,
    response_type: 'code',
    response_mode: 'form_post',
    scope: 'name email',
    state: createOAuthState('apple'),
  });
  return `${APPLE_AUTH_URL}?${params.toString()}`;
}

async function exchangeAppleCode(req, code, rawUserJson) {
  const redirectUri = `${getBaseUrl(req)}/api/auth/apple/callback`;
  const clientSecret = createAppleClientSecret();
  const res = await fetch(APPLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: process.env.APPLE_CLIENT_ID,
      client_secret: clientSecret,
      code,
      grant_type: 'authorization_code',
      redirect_uri: redirectUri,
    }),
  });
  const data = await res.json();
  if (!res.ok || !data.id_token) {
    const err = new Error(data.error_description || data.error || 'Apple token exchange failed');
    err.statusCode = 401;
    throw err;
  }

  let postedName = null;
  if (rawUserJson) {
    try {
      const parsed = typeof rawUserJson === 'string' ? JSON.parse(rawUserJson) : rawUserJson;
      const first = parsed?.name?.firstName || '';
      const last = parsed?.name?.lastName || '';
      const combined = `${first} ${last}`.trim();
      if (combined) postedName = combined;
    } catch (_e) {}
  }

  return verifyAppleIdToken(data.id_token, postedName);
}

async function verifyAppleIdToken(idToken, fallbackName = null) {
  const claims = await verifyOidcIdToken(idToken, {
    jwksUrl: APPLE_JWKS_URL,
    issuers: ['https://appleid.apple.com'],
    audiences: [process.env.APPLE_CLIENT_ID, process.env.APPLE_BUNDLE_ID],
  });
  const email = claims.email ? String(claims.email).toLowerCase() : null;
  const verified = claims.email_verified === true || claims.email_verified === 'true';
  return {
    provider: 'apple',
    subject: String(claims.sub),
    email,
    emailVerified: verified,
    fullName: fallbackName || (email ? email.split('@')[0] : 'Apple User'),
  };
}

module.exports = {
  getBaseUrl,
  getProviderConfig,
  verifyOAuthState,
  buildGoogleAuthUrl,
  exchangeGoogleCode,
  verifyGoogleIdToken,
  buildAppleAuthUrl,
  exchangeAppleCode,
  verifyAppleIdToken,
};