import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverPath = path.join(__dirname, 'server.js');

function expectExitOne(label, envOverrides) {
  return new Promise((resolve, reject) => {
    const proc = spawn(process.execPath, [serverPath], {
      env: { ...process.env, ...envOverrides },
      stdio: 'ignore',
    });
    const timer = setTimeout(() => {
      proc.kill();
      reject(new Error(`${label}: timed out waiting for startup rejection`));
    }, 5000);
    proc.on('exit', (code) => {
      clearTimeout(timer);
      try {
        assert.equal(code, 1, `${label}: expected exit 1, got ${code}`);
        console.log(`PASS ${label}`);
        resolve();
      } catch (err) {
        reject(err);
      }
    });
  });
}

// 1-3. Startup config guards
await expectExitOne('placeholder PROXY_HEADER refused', {
  GOOGLE_CLOUD_PROJECT: 'test-proj',
  GOOGLE_CLOUD_LOCATION: 'global',
  PROXY_HEADER: 'CHANGE_ME_to_a_random_token_min_32_chars',
  API_BACKEND_PORT: '15198',
});

await expectExitOne('short PROXY_HEADER refused', {
  GOOGLE_CLOUD_PROJECT: 'test-proj',
  GOOGLE_CLOUD_LOCATION: 'global',
  PROXY_HEADER: 'too-short',
  API_BACKEND_PORT: '15198',
});

await expectExitOne('invalid GOOGLE_CLOUD_LOCATION refused', {
  GOOGLE_CLOUD_PROJECT: 'test-proj',
  GOOGLE_CLOUD_LOCATION: 'us-central1.evil.com',
  PROXY_HEADER: 'a'.repeat(40),
  API_BACKEND_PORT: '15198',
});

// 4-6. Live auth and origin checks against spawned server
const validToken = 'a'.repeat(40);
const port = 15199;
const proc = spawn(process.execPath, [serverPath], {
  env: {
    ...process.env,
    GOOGLE_CLOUD_PROJECT: 'test-proj',
    GOOGLE_CLOUD_LOCATION: 'global',
    PROXY_HEADER: validToken,
    API_BACKEND_PORT: String(port),
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});

try {
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Backend startup timeout')), 5000);
    let stderr = '';
    proc.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
    proc.stdout.on('data', (chunk) => {
      if (chunk.toString().includes('listening')) {
        clearTimeout(timer);
        resolve();
      }
    });
    proc.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Backend exited early (${code}): ${stderr}`));
    });
  });

  const res = await fetch(`http://127.0.0.1:${port}/api-proxy`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      originalUrl: 'https://aiplatform.googleapis.com/v1/publishers/google/models/gemini-2.5-flash:generateContent',
    }),
  });
  assert.equal(res.status, 403, `Expected 403 for missing X-App-Proxy, got ${res.status}`);
  console.log('PASS POST /api-proxy without X-App-Proxy -> 403');

  const target = encodeURIComponent(
    'wss://aiplatform.googleapis.com//ws/google.cloud.aiplatform.v1beta1.LlmBidiService/BidiGenerateContent'
  );

  await new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws-proxy?target=${target}`);
    ws.on('open', () => reject(new Error('Unauthenticated WS should not open')));
    ws.on('unexpected-response', (_req, incoming) => {
      assert.equal(incoming.statusCode, 403, `Expected 403 on unauth WS, got ${incoming.statusCode}`);
      console.log('PASS unauthenticated WS /ws-proxy -> 403');
      resolve();
    });
    ws.on('error', () => {});
  });

  await new Promise((resolve, reject) => {
    const ws = new WebSocket(
      `ws://127.0.0.1:${port}/ws-proxy?target=${target}`,
      [`vertex-proxy-auth.${validToken}`],
      { headers: { Origin: 'https://evil.example' } }
    );
    ws.on('open', () => reject(new Error('Non-loopback Origin WS should not open')));
    ws.on('unexpected-response', (_req, incoming) => {
      assert.equal(incoming.statusCode, 403, `Expected 403 on cross-origin WS, got ${incoming.statusCode}`);
      console.log('PASS non-loopback Origin WS /ws-proxy -> 403');
      resolve();
    });
    ws.on('error', () => {});
  });

  // 7. Ensure no clients6.google.com references remain
  const source = fs.readFileSync(serverPath, 'utf8');
  assert.equal(/clients6\.google\.com/i.test(source), false, 'Found forbidden clients6.google.com reference');
  console.log('PASS no clients6.google.com in backend/server.js');
} finally {
  proc.kill();
}

console.log('\nALL PASS');
