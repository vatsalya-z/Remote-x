import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const ENV_PATH = path.join(REPO_ROOT, 'apps', 'api', '.env');
const BUCKET_ID = 'remotex-bootstrap';
const OBJECT_PATH = 'endpoint.json';

function parseEnvFile(filePath) {
  const out = {};
  if (!fs.existsSync(filePath)) return out;
  for (const rawLine of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    const val = line.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '');
    out[key] = val;
  }
  return out;
}

function normalizeServerUrls(rawUrl) {
  const cleaned = String(rawUrl || '').trim().replace(/\/+$/, '');
  const parsed = new URL(cleaned);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Unsupported protocol: ${parsed.protocol}`);
  }
  const apiBaseUrl = `${parsed.origin}/api/v1`;
  const wsProtocol = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
  const wsUrl = `${wsProtocol}//${parsed.host}/v1/ws`;
  return { apiBaseUrl, wsUrl };
}

export async function publishServerEndpoint(rawUrl) {
  const fileEnv = parseEnvFile(ENV_PATH);
  const supabaseUrl = (process.env.SUPABASE_URL || fileEnv.SUPABASE_URL || '').replace(/\/+$/, '');
  const secretKey =
    process.env.SUPABASE_SECRET_KEY ||
    fileEnv.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    fileEnv.SUPABASE_SERVICE_ROLE_KEY ||
    '';

  if (!supabaseUrl || !secretKey) {
    throw new Error('Missing SUPABASE_URL or SUPABASE_SECRET_KEY in apps/api/.env');
  }

  const { apiBaseUrl, wsUrl } = normalizeServerUrls(rawUrl);
  const authHeaders = {
    apikey: secretKey,
    Authorization: `Bearer ${secretKey}`,
    'Content-Type': 'application/json',
  };

  // Ensure the public bootstrap bucket exists (409 / already exists is expected on subsequent runs).
  const bucketRes = await fetch(`${supabaseUrl}/storage/v1/bucket`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      id: BUCKET_ID,
      name: BUCKET_ID,
      public: true,
      file_size_limit: 4096,
      allowed_mime_types: ['application/json'],
    }),
  });
  if (!bucketRes.ok && bucketRes.status !== 409) {
    const errText = await bucketRes.text();
    if (!/already exists/i.test(errText)) {
      throw new Error(`Failed to ensure storage bucket (HTTP ${bucketRes.status}): ${errText}`);
    }
  }

  const payload = {
    apiBaseUrl,
    wsUrl,
    updatedAt: new Date().toISOString(),
  };

  const uploadRes = await fetch(`${supabaseUrl}/storage/v1/object/${BUCKET_ID}/${OBJECT_PATH}`, {
    method: 'POST',
    headers: {
      apikey: secretKey,
      Authorization: `Bearer ${secretKey}`,
      'Content-Type': 'application/json',
      'x-upsert': 'true',
      'cache-control': '0',
    },
    body: JSON.stringify(payload, null, 2),
  });

  if (!uploadRes.ok) {
    const errText = await uploadRes.text();
    throw new Error(`Failed to upload ${OBJECT_PATH} (HTTP ${uploadRes.status}): ${errText}`);
  }

  const publicUrl = `${supabaseUrl}/storage/v1/object/public/${BUCKET_ID}/${OBJECT_PATH}`;
  return { publicUrl, ...payload };
}

function readCliUrl(argv) {
  const idx = argv.indexOf('--url');
  if (idx >= 0 && argv[idx + 1]) return argv[idx + 1];
  const eqArg = argv.find((a) => a.startsWith('--url='));
  if (eqArg) return eqArg.slice('--url='.length);
  return '';
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const cliUrl = readCliUrl(process.argv.slice(2));
  if (!cliUrl) {
    console.error('Usage: node scripts/publish-server-endpoint.mjs --url https://<host>');
    process.exit(1);
  }
  publishServerEndpoint(cliUrl)
    .then((result) => {
      console.log('Published RemoteX live endpoint:');
      console.log(`  Discovery URL : ${result.publicUrl}`);
      console.log(`  API Base URL  : ${result.apiBaseUrl}`);
      console.log(`  WebSocket URL : ${result.wsUrl}`);
      console.log(`  Updated At    : ${result.updatedAt}`);
    })
    .catch((err) => {
      console.error(err instanceof Error ? err.message : String(err));
      process.exit(1);
    });
}
