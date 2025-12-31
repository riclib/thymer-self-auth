/**
 * Thymer Self-Auth - Cloudflare Worker
 *
 * Self-hosted Google OAuth for Thymer plugins.
 * Deploy your own instance to access Gmail, Contacts, and other restricted scopes.
 *
 * Routes:
 *   GET  /                        - Landing page
 *   GET  /google?service=calendar - Start OAuth for specific service
 *   GET  /google/callback         - Handle OAuth callback
 *   POST /refresh                 - Token refresh endpoint for plugins
 */

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';

// Supported services and their scopes
const SERVICES = {
  calendar: {
    name: 'Google Calendar',
    icon: '📅',
    scope: 'https://www.googleapis.com/auth/calendar.readonly',
    description: 'Sync events to your Events collection',
    color: '#4285f4',
  },
  tasks: {
    name: 'Google Tasks',
    icon: '✅',
    scope: 'https://www.googleapis.com/auth/tasks.readonly',
    description: 'Sync tasks to your Tasks collection',
    color: '#0f9d58',
  },
  gmail: {
    name: 'Gmail',
    icon: '📧',
    scope: 'https://www.googleapis.com/auth/gmail.readonly',
    description: 'Sync starred emails as action items',
    color: '#ea4335',
  },
  contacts: {
    name: 'Google Contacts',
    icon: '👥',
    scope: 'https://www.googleapis.com/auth/contacts.readonly',
    description: 'Sync contacts to your People collection',
    color: '#673ab7',
  },
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    // Handle CORS preflight
    if (request.method === 'OPTIONS') {
      return corsResponse(null);
    }

    try {
      // Landing page
      if (path === '/' && request.method === 'GET') {
        return htmlResponse(landingPage(url.origin));
      }

      // Start OAuth flow
      if (path === '/google' && request.method === 'GET') {
        const service = url.searchParams.get('service');
        return startOAuth(env, url.origin, service);
      }

      // OAuth callback
      if (path === '/google/callback' && request.method === 'GET') {
        return handleCallback(request, env, url.origin);
      }

      // Token refresh endpoint
      if (path === '/refresh' && request.method === 'POST') {
        return refreshToken(request, env);
      }

      return new Response('Not found', { status: 404 });
    } catch (error) {
      console.error('Error:', error);
      return new Response(`Error: ${error.message}`, { status: 500 });
    }
  }
};

// =============================================================================
// OAuth Flow
// =============================================================================

function startOAuth(env, origin, service) {
  // Validate service
  if (!service || !SERVICES[service]) {
    const validServices = Object.keys(SERVICES).join(', ');
    return htmlResponse(errorPage(
      'Invalid service',
      `Please specify a valid service: ${validServices}`,
      origin
    ));
  }

  const serviceConfig = SERVICES[service];

  const params = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: `${origin}/google/callback`,
    response_type: 'code',
    scope: serviceConfig.scope,
    access_type: 'offline',
    prompt: 'consent', // Always get refresh token
    state: service,    // Pass service through OAuth flow
  });

  return Response.redirect(`${GOOGLE_AUTH_URL}?${params}`, 302);
}

async function handleCallback(request, env, origin) {
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const error = url.searchParams.get('error');
  const service = url.searchParams.get('state');

  // Handle errors
  if (error) {
    return htmlResponse(errorPage('Authentication denied', error, origin));
  }

  if (!code) {
    return htmlResponse(errorPage('Missing code', 'No authorization code received', origin));
  }

  if (!service || !SERVICES[service]) {
    return htmlResponse(errorPage('Invalid state', 'Service not recognized', origin));
  }

  // Exchange code for tokens
  const tokenResponse = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: `${origin}/google/callback`,
      grant_type: 'authorization_code',
    }),
  });

  const tokens = await tokenResponse.json();

  if (tokens.error) {
    return htmlResponse(errorPage(
      'Token exchange failed',
      tokens.error_description || tokens.error,
      origin
    ));
  }

  if (!tokens.refresh_token) {
    return htmlResponse(errorPage(
      'No refresh token',
      'Google did not return a refresh token. Try revoking access at myaccount.google.com/permissions and try again.',
      origin
    ));
  }

  // Build config for the plugin
  const config = {
    refresh_token: tokens.refresh_token,
    token_endpoint: `${origin}/refresh`,
  };

  return htmlResponse(successPage(service, config));
}

// =============================================================================
// Token Refresh Endpoint
// =============================================================================

async function refreshToken(request, env) {
  let body;
  try {
    body = await request.json();
  } catch {
    return corsResponse(JSON.stringify({ error: 'Invalid JSON body' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const { refresh_token } = body;

  if (!refresh_token) {
    return corsResponse(JSON.stringify({ error: 'Missing refresh_token' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const tokenResponse = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      refresh_token,
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      grant_type: 'refresh_token',
    }),
  });

  const tokens = await tokenResponse.json();

  return corsResponse(JSON.stringify(tokens), {
    status: tokenResponse.ok ? 200 : 400,
    headers: { 'Content-Type': 'application/json' },
  });
}

// =============================================================================
// Response Helpers
// =============================================================================

function corsResponse(body, init = {}) {
  const headers = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    ...init.headers,
  };
  return new Response(body, { ...init, headers });
}

function htmlResponse(html) {
  return new Response(html, {
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
}

// =============================================================================
// HTML Templates
// =============================================================================

function landingPage(origin) {
  const serviceCards = Object.entries(SERVICES).map(([key, svc]) => `
    <a href="/google?service=${key}" class="card" style="border-left: 4px solid ${svc.color}">
      <div class="card-icon">${svc.icon}</div>
      <div class="card-content">
        <div class="card-title">${svc.name}</div>
        <div class="card-desc">${svc.description}</div>
      </div>
      <div class="card-arrow">→</div>
    </a>
  `).join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Thymer Self-Auth</title>
  <style>
    * { box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background: linear-gradient(135deg, #1a1a2e 0%, #16213e 100%);
      min-height: 100vh;
      margin: 0;
      padding: 20px;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .container {
      background: white;
      border-radius: 16px;
      box-shadow: 0 20px 60px rgba(0,0,0,0.3);
      max-width: 500px;
      width: 100%;
      padding: 40px;
    }
    h1 {
      margin: 0 0 8px 0;
      font-size: 28px;
      color: #333;
    }
    .subtitle {
      color: #666;
      margin-bottom: 32px;
      font-size: 16px;
    }
    .badge {
      display: inline-block;
      background: #e8f5e9;
      color: #2e7d32;
      padding: 4px 10px;
      border-radius: 12px;
      font-size: 12px;
      font-weight: 500;
      margin-left: 8px;
    }
    .card {
      display: flex;
      align-items: center;
      padding: 16px;
      background: #f8f9fa;
      border-radius: 12px;
      margin-bottom: 12px;
      text-decoration: none;
      color: inherit;
      transition: all 0.2s;
    }
    .card:hover {
      background: #e9ecef;
      transform: translateX(4px);
    }
    .card-icon {
      font-size: 32px;
      margin-right: 16px;
    }
    .card-content { flex: 1; }
    .card-title {
      font-weight: 600;
      color: #333;
      margin-bottom: 4px;
    }
    .card-desc {
      font-size: 14px;
      color: #666;
    }
    .card-arrow {
      color: #999;
      font-size: 20px;
    }
    .footer {
      margin-top: 24px;
      padding-top: 24px;
      border-top: 1px solid #eee;
      font-size: 13px;
      color: #888;
      text-align: center;
    }
    .footer a { color: #667eea; }
  </style>
</head>
<body>
  <div class="container">
    <h1>🔐 Thymer Self-Auth <span class="badge">Self-Hosted</span></h1>
    <p class="subtitle">Your personal Google OAuth bridge for Thymer</p>

    ${serviceCards}

    <div class="footer">
      This is your private auth instance.<br>
      Your tokens never leave your control.<br><br>
      <a href="https://github.com/riclib/thymer-self-auth">Setup Guide</a>
    </div>
  </div>
</body>
</html>`;
}

function successPage(service, config) {
  const svc = SERVICES[service];
  const configJson = JSON.stringify(config, null, 2);

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${svc.name} Connected - Thymer</title>
  <style>
    * { box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background: linear-gradient(135deg, #1a1a2e 0%, #16213e 100%);
      min-height: 100vh;
      margin: 0;
      padding: 20px;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .container {
      background: white;
      border-radius: 16px;
      box-shadow: 0 20px 60px rgba(0,0,0,0.3);
      max-width: 550px;
      width: 100%;
      padding: 40px;
    }
    .header {
      display: flex;
      align-items: center;
      gap: 16px;
      margin-bottom: 24px;
    }
    .header-icon {
      font-size: 48px;
    }
    h1 {
      margin: 0;
      font-size: 24px;
      color: #333;
    }
    .success-badge {
      display: inline-block;
      background: #d4edda;
      color: #155724;
      padding: 4px 12px;
      border-radius: 20px;
      font-size: 14px;
      font-weight: 500;
    }
    .config-section {
      background: #f8f9fa;
      border-radius: 12px;
      padding: 20px;
      margin: 24px 0;
    }
    .config-label {
      font-weight: 600;
      margin-bottom: 12px;
      color: #333;
    }
    .config-box {
      background: #1e1e1e;
      color: #d4d4d4;
      padding: 16px;
      border-radius: 8px;
      font-family: 'Monaco', 'Menlo', monospace;
      font-size: 13px;
      overflow-x: auto;
      white-space: pre;
    }
    button {
      background: ${svc.color};
      color: white;
      border: none;
      padding: 14px 28px;
      border-radius: 8px;
      font-size: 16px;
      font-weight: 500;
      cursor: pointer;
      display: flex;
      align-items: center;
      gap: 8px;
      transition: opacity 0.2s;
    }
    button:hover { opacity: 0.9; }
    .copied {
      color: #155724;
      font-weight: 500;
      margin-left: 16px;
      opacity: 0;
      transition: opacity 0.2s;
    }
    .copied.show { opacity: 1; }
    .steps {
      background: #e8f5e9;
      border-radius: 12px;
      padding: 20px;
      margin-top: 24px;
    }
    .steps-title {
      font-weight: 600;
      margin-bottom: 12px;
      color: #1b5e20;
    }
    .steps ol {
      margin: 0;
      padding-left: 20px;
      color: #2e7d32;
    }
    .steps li { margin-bottom: 8px; }
    .steps code {
      background: rgba(0,0,0,0.1);
      padding: 2px 6px;
      border-radius: 4px;
      font-size: 13px;
    }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <div class="header-icon">${svc.icon}</div>
      <div>
        <h1>${svc.name}</h1>
        <span class="success-badge">✓ Connected</span>
      </div>
    </div>

    <div class="config-section">
      <div class="config-label">Copy this config:</div>
      <div class="config-box" id="config">${configJson}</div>
    </div>

    <div style="display: flex; align-items: center;">
      <button onclick="copyConfig()">
        <span>📋</span> Copy to Clipboard
      </button>
      <span class="copied" id="copied">Copied!</span>
    </div>

    <div class="steps">
      <div class="steps-title">Next steps:</div>
      <ol>
        <li>Open <strong>Thymer → Sync Hub</strong></li>
        <li>Find your <strong>${svc.name}</strong> plugin</li>
        <li>Paste this into the <code>config</code> field</li>
        <li>Enable the plugin and sync!</li>
      </ol>
    </div>
  </div>

  <script>
    const config = ${configJson};

    function copyConfig() {
      navigator.clipboard.writeText(JSON.stringify(config, null, 2)).then(() => {
        const copied = document.getElementById('copied');
        copied.classList.add('show');
        setTimeout(() => copied.classList.remove('show'), 2000);
      });
    }

    // If opened as popup from Thymer, send config back and close
    if (window.opener) {
      window.opener.postMessage({
        type: 'thymer-auth',
        service: '${service}',
        config: config
      }, '*');

      // Show auto-config message
      document.querySelector('.steps').innerHTML = \`
        <div class="steps-title" style="color: #1b5e20;">
          ✓ Sent to Thymer!
        </div>
        <p style="color: #2e7d32; margin: 0;">
          Config was automatically sent to your plugin.<br>
          You can close this window.
        </p>
      \`;

      // Auto-close after a moment
      setTimeout(() => window.close(), 3000);
    }
  </script>
</body>
</html>`;
}

function errorPage(title, message, origin) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Error - Thymer Self-Auth</title>
  <style>
    * { box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background: linear-gradient(135deg, #1a1a2e 0%, #16213e 100%);
      min-height: 100vh;
      margin: 0;
      padding: 20px;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .container {
      background: white;
      border-radius: 16px;
      box-shadow: 0 20px 60px rgba(0,0,0,0.3);
      max-width: 500px;
      width: 100%;
      padding: 40px;
      text-align: center;
    }
    .icon { font-size: 64px; margin-bottom: 16px; }
    h1 {
      margin: 0 0 16px 0;
      font-size: 24px;
      color: #c0392b;
    }
    .message {
      background: #fdecea;
      color: #922820;
      padding: 16px;
      border-radius: 8px;
      margin-bottom: 24px;
      font-size: 14px;
    }
    a {
      display: inline-block;
      background: #667eea;
      color: white;
      text-decoration: none;
      padding: 12px 24px;
      border-radius: 8px;
      font-weight: 500;
    }
    a:hover { opacity: 0.9; }
  </style>
</head>
<body>
  <div class="container">
    <div class="icon">😕</div>
    <h1>${escapeHtml(title)}</h1>
    <div class="message">${escapeHtml(message)}</div>
    <a href="${origin}">← Back to services</a>
  </div>
</body>
</html>`;
}

function escapeHtml(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
