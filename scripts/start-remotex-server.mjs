import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { publishServerEndpoint } from './publish-server-endpoint.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const API_DIR = path.join(REPO_ROOT, 'apps', 'api');
const PORT = process.env.PORT || '4000';
const CLOUDFLARED_BIN = fs.existsSync('/opt/homebrew/bin/cloudflared')
  ? '/opt/homebrew/bin/cloudflared'
  : 'cloudflared';

const apiProc = spawn(process.execPath, ['dist/main.js'], {
  cwd: API_DIR,
  env: { ...process.env, HOST: '0.0.0.0', PORT },
  stdio: ['ignore', 'pipe', 'pipe'],
});

apiProc.stdout.on('data', (chunk) => process.stdout.write(`[api] ${chunk}`));
apiProc.stderr.on('data', (chunk) => process.stderr.write(`[api] ${chunk}`));

const tunnelProc = spawn(
  CLOUDFLARED_BIN,
  ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${PORT}`],
  { stdio: ['ignore', 'pipe', 'pipe'] },
);

let publishedUrl = null;
const tunnelUrlRegex = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/i;

function inspectTunnelOutput(chunk) {
  const text = chunk.toString('utf8');
  process.stdout.write(`[tunnel] ${text}`);
  if (publishedUrl) return;
  const match = text.match(tunnelUrlRegex);
  if (!match) return;
  const candidate = match[0];
  publishedUrl = candidate;
  publishServerEndpoint(candidate)
    .then((res) => {
      console.log('');
      console.log('==========================================================');
      console.log('RemoteX Auto-Connect Endpoint PUBLISHED!');
      console.log(`  API Base URL  : ${res.apiBaseUrl}`);
      console.log(`  WebSocket URL : ${res.wsUrl}`);
      console.log(`  Discovery URL : ${res.publicUrl}`);
      console.log('All RemoteX Desktop apps will connect automatically.');
      console.log('==========================================================');
      console.log('');
    })
    .catch((err) => {
      publishedUrl = null;
      console.error(
        `[auto-connect] Failed to publish endpoint: ${err instanceof Error ? err.message : String(err)}`,
      );
    });
}

tunnelProc.stdout.on('data', inspectTunnelOutput);
tunnelProc.stderr.on('data', inspectTunnelOutput);

function shutdown() {
  console.log('\nStopping RemoteX API and Cloudflare Tunnel...');
  if (!apiProc.killed) apiProc.kill('SIGTERM');
  if (!tunnelProc.killed) tunnelProc.kill('SIGTERM');
  setTimeout(() => process.exit(0), 500);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
apiProc.on('exit', (code) => {
  console.log(`[api] exited with code ${code ?? 0}`);
  shutdown();
});
tunnelProc.on('exit', (code) => {
  console.log(`[tunnel] exited with code ${code ?? 0}`);
  shutdown();
});
