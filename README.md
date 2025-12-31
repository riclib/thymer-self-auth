# Thymer Self-Auth

Self-hosted Google OAuth for Thymer plugins. Deploy your own instance to access Gmail, Contacts, and other restricted Google APIs without needing app verification.

## Why Self-Host?

Google restricts access to sensitive APIs (Gmail, Contacts) for third-party apps, requiring expensive security audits. By deploying your own OAuth worker:

- **No verification needed** - You're the only user of your own app
- **Full API access** - Gmail, Contacts, Calendar, Tasks
- **Your data stays yours** - Tokens are stored in your own Cloudflare account
- **Free to run** - Cloudflare Workers free tier is more than enough

## Supported Services

| Service | Scope | Description |
|---------|-------|-------------|
| 📅 Calendar | `calendar.readonly` | Sync events |
| ✅ Tasks | `tasks.readonly` | Sync tasks |
| 📧 Gmail | `gmail.readonly` | Sync starred emails |
| 👥 Contacts | `contacts.readonly` | Sync contacts |

## Quick Start

### Prerequisites

- [Node.js](https://nodejs.org/) (v18+)
- [Task](https://taskfile.dev/) (optional but recommended)
- A Cloudflare account (free)
- A Google Cloud account (free)

### 1. Clone and Install

```bash
git clone https://github.com/riclib/thymer-self-auth
cd thymer-self-auth
npm install
```

### 2. Setup Cloudflare

1. Create a Cloudflare account at https://cloudflare.com
2. Go to https://dash.cloudflare.com/profile/api-tokens
3. Click **Create Token**
4. Use the **Edit Cloudflare Workers** template
5. Copy the token

Create `.env` file:
```bash
cp .env.example .env
```

Edit `.env` and paste your token:
```
THYMER_SELF_AUTH_CLOUDFLARE_API_TOKEN=your-token-here
```

### 3. Deploy Worker (First Time)

```bash
task deploy
# or: npm run deploy
```

Note the URL it gives you (e.g., `https://thymer-self-auth.yourname.workers.dev`)

### 4. Setup Google Cloud

1. Go to https://console.cloud.google.com/
2. Create a new project (e.g., "Thymer Auth")
3. Enable these APIs (search in the API Library):
   - Google Calendar API
   - Google Tasks API
   - Gmail API
   - People API

4. Configure OAuth consent screen:
   - Go to **APIs & Services → OAuth consent screen**
   - Choose **External** user type
   - Fill in app name, support email
   - Add scopes (optional, will be requested at runtime)
   - Add yourself as a **test user**
   - Save

5. Create credentials:
   - Go to **APIs & Services → Credentials**
   - Click **Create Credentials → OAuth client ID**
   - Choose **Web application**
   - Add authorized redirect URI:
     ```
     https://thymer-self-auth.yourname.workers.dev/google/callback
     ```
   - Copy the **Client ID** and **Client Secret**

### 5. Set Google Secrets

```bash
task secrets:set:google
# Enter your Client ID and Secret when prompted
```

Or manually:
```bash
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
```

### 6. Test It

Visit your worker URL:
```
https://thymer-self-auth.yourname.workers.dev
```

Click any service to test the OAuth flow. You should see the Google consent screen and get a config JSON back.

## Usage with Thymer

1. Open your worker URL
2. Click the service you want to connect (e.g., Gmail)
3. Authorize with Google
4. Copy the config JSON
5. In Thymer → Sync Hub, paste the config into your plugin

## Available Tasks

```bash
task              # List all tasks
task setup        # Interactive setup wizard
task deploy       # Deploy to Cloudflare
task dev          # Run locally for testing
task logs         # Tail worker logs
task secrets:list # List configured secrets
```

## Custom Domain (Optional)

Edit `wrangler.toml` to add your own domain:

```toml
routes = [
  { pattern = "auth.yourdomain.com/*", zone_name = "yourdomain.com" }
]
```

Then update your Google OAuth redirect URI to match.

## Troubleshooting

### "Access blocked" error
- Make sure you added yourself as a test user in Google Cloud Console
- Check that your redirect URI exactly matches what's in Google credentials

### "No refresh token" error
- Go to https://myaccount.google.com/permissions
- Remove access for your app
- Try authenticating again

### Cloudflare auth errors
- Check your API token has the right permissions
- Make sure `.env` has the correct token

## Security Notes

- Your Google OAuth credentials are stored as Cloudflare secrets (encrypted)
- Refresh tokens are returned to you, not stored on the worker
- The worker only proxies OAuth - it doesn't store any user data
- You can audit all the code - it's a single file!

## License

MIT
