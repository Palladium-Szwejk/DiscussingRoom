import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

function startMcpClient() {
  const serverPath = path.resolve(process.cwd(), 'src', 'runtime', 'mcpServer.js');
  const child = spawn(process.execPath, [serverPath], {
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });

  let stdoutBuf = '';
  const pending = new Map();
  let seq = 0;

  child.stdout.on('data', (chunk) => {
    stdoutBuf += chunk.toString('utf8');
    let nl;
    while ((nl = stdoutBuf.indexOf('\n')) !== -1) {
      const line = stdoutBuf.slice(0, nl).trim();
      stdoutBuf = stdoutBuf.slice(nl + 1);
      if (!line) continue;
      const msg = JSON.parse(line);
      if (msg.id !== undefined && pending.has(msg.id)) {
        pending.get(msg.id)(msg);
        pending.delete(msg.id);
      }
    }
  });

  const request = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++seq;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`MCP request timed out: ${method}`));
      }, 15000);
      pending.set(id, (msg) => {
        clearTimeout(timer);
        resolve(msg);
      });
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    });

  const close = () =>
    new Promise((resolve) => {
      child.once('close', () => resolve());
      child.stdin.end();
    });

  return { request, close };
}

test('MCP Server: initialize, tools/list, discover, curated memory CRUD, and self_organize_solve demo', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-v02-mcp-'));
  const memPath = path.join(tmpDir, 'mcp_memory.json');
  const outDir = path.join(tmpDir, 'out');
  const client = startMcpClient();
  try {
    const init = await client.request('initialize', { protocolVersion: '2024-11-05' });
    assert.equal(init.result.serverInfo.name, 'discussing-room-runtime');

    const list = await client.request('tools/list');
    const names = list.result.tools.map((t) => t.name).sort();
    assert.deepEqual(names, ['discover_local_agents', 'give_feedback', 'manage_shared_memory', 'self_organize_solve']);

    const disc = await client.request('tools/call', { name: 'discover_local_agents', arguments: {} });
    const discJson = JSON.parse(disc.result.content[0].text);
    assert.ok(Array.isArray(discJson.availableCliNames));

    // Curated memory CRUD over MCP
    const add = await client.request('tools/call', {
      name: 'manage_shared_memory',
      arguments: {
        action: 'add',
        storagePath: memPath,
        id: 'm1',
        summary: 'Hybrid paper-cut + wax-seal scores high.',
        importance: 0.9,
      },
    });
    assert.equal(JSON.parse(add.result.content[0].text).accepted, true);

    const upd = await client.request('tools/call', {
      name: 'manage_shared_memory',
      arguments: { action: 'update', storagePath: memPath, id: 'm1', summary: 'Edited lesson.' },
    });
    assert.equal(JSON.parse(upd.result.content[0].text).ok, true);

    const rev = await client.request('tools/call', {
      name: 'manage_shared_memory',
      arguments: { action: 'revoke', storagePath: memPath, id: 'm1', reason: 'outdated' },
    });
    assert.equal(JSON.parse(rev.result.content[0].text).ok, true);

    const del = await client.request('tools/call', {
      name: 'manage_shared_memory',
      arguments: { action: 'delete', storagePath: memPath, id: 'm1' },
    });
    assert.equal(JSON.parse(del.result.content[0].text).ok, true);

    // Run 7-node self-organizing e-card demo over MCP
    const solve = await client.request('tools/call', {
      name: 'self_organize_solve',
      arguments: {
        goal: 'Create a warm interactive greeting card',
        kind: 'ecard',
        mode: 'demo',
        nodes: 7,
        rounds: 3,
        outDir,
        memoryPath: memPath,
      },
    });
    const solveJson = JSON.parse(solve.result.content[0].text);
    assert.equal(solveJson.passed, true);
    assert.ok(fs.existsSync(solveJson.savedFiles.winnerHtml));
    assert.ok(fs.existsSync(solveJson.savedFiles.baselineHtml));

    // One-sentence human taste feedback updates reward, saves lesson, triggers offline replay
    const fb = await client.request('tools/call', {
      name: 'give_feedback',
      arguments: {
        rating: 'great',
        comment: 'Restrained whitespace and tactile wax seal look great',
        storagePath: memPath,
      },
    });
    const fbJson = JSON.parse(fb.result.content[0].text);
    assert.equal(fbJson.ok, true);
    assert.equal(fbJson.numericRating, 1);
    assert.ok(fbJson.lessonAdded);
    assert.ok(fbJson.metabolismReport);

    // Import an older project-local memory.json into the unified pool
    const oldMem = path.join(tmpDir, 'legacy_local.json');
    fs.writeFileSync(
      oldMem,
      JSON.stringify({
        episodeCount: 1,
        publicNotes: [{ signatureKey: 'global', tier: 'universal', kind: 'lesson', summary: 'Imported legacy insight', importance: 0.9, hits: 1, score: 0.9, status: 'active' }],
      }),
      'utf8',
    );
    const imp = await client.request('tools/call', {
      name: 'manage_shared_memory',
      arguments: { action: 'import', storagePath: memPath, sourcePath: oldMem },
    });
    const impJson = JSON.parse(imp.result.content[0].text);
    assert.equal(impJson.ok, true);
    assert.equal(impJson.importedNotes, 1);
  } finally {
    await client.close();
    fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
  }
});
