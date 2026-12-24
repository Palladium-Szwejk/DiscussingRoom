/**
 * Zero-dependency Universal MCP Server (stdio JSON-RPC 2.0) for
 * DiscussingRoom Runtime v0.2.
 *
 * Allows Codex, Antigravity, T3 Code, or any MCP-compatible client to invoke:
 *   1. self_organize_solve  — runs the role-free 7-node SelfOrganizingPool
 *   2. discover_local_agents — detects local CLIs (codex/agy/gemini/claude) & browsers
 *   3. manage_shared_memory — list / add / update / delete / revoke curated memory notes
 *
 * Supports both Content-Length framing and newline-delimited JSON-RPC.
 * Reserves stdout strictly for JSON-RPC frames; logs go only to stderr.
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  discoverLocalTools,
  createAutoRouter,
} from './discovery.js';
import { SharedMemoryPool, getDefaultMemoryPath } from './memoryPool.js';
import { evaluateECard } from './evaluators/ecardEvaluator.js';
import { SelfOrganizingPool, replayTrainPoolPolicy } from './pool.js';
import { replayTrainPeerPolicy } from './marl.js';
import { assertNotInLogsDir } from './task.js';
import { buildDemoMockProvider, BASELINE_SOLO_HTML } from './demoECard.js';

const DEFAULT_MEMORY_PATH = getDefaultMemoryPath();

const TOOLS = [
  {
    name: 'self_organize_solve',
    description:
      'Runs a role-free self-organizing peer pool (default: 7 equal fast nodes) that dynamically rewires, retires weak nodes, upgrades bottlenecks, and learns from objective environment feedback.',
    inputSchema: {
      type: 'object',
      properties: {
        goal: { type: 'string', description: 'Task objective (e.g., e-card theme and recipient).' },
        kind: { type: 'string', enum: ['ecard', 'general'], default: 'ecard' },
        nodes: { type: 'number', description: 'Initial equal peer nodes (default 7, range 2-12).', default: 7 },
        rounds: { type: 'number', description: 'Maximum evolution rounds (default 3).', default: 3 },
        maxUpgrades: { type: 'number', description: 'Max model tier upgrades (default 2).', default: 2 },
        maxTotalCalls: { type: 'number', description: 'Strict call quota cap (default 24).', default: 24 },
        mode: { type: 'string', enum: ['auto', 'demo'], default: 'auto' },
        models: {
          type: 'object',
          description: 'Optional per-family model overrides, e.g. { "codex": { "eco": { "model": "gpt-6.2-sol", "effort": "low" } } }.',
        },
        hostDraft: {
          type: 'object',
          description: 'Optional initial draft produced by the host main model (Codex/Antigravity) so it joins Round 1 as an equal peer.',
          properties: {
            title: { type: 'string' },
            style: { type: 'string' },
            summary: { type: 'string' },
            html: { type: 'string' },
            content: { type: 'string' },
            model: { type: 'string' },
          },
        },
        outDir: { type: 'string', description: 'Optional directory to save winning HTML & report (never inside logs/).' },
        memoryPath: { type: 'string', description: 'Optional SharedMemoryPool JSON path.' },
      },
      required: ['goal'],
    },
  },
  {
    name: 'discover_local_agents',
    description: 'Detects installed local AI CLIs (codex, agy, gemini, claude, ollama) and browsers (chrome, msedge).',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'give_feedback',
    description: 'Applies 1-sentence human taste feedback to the latest (or specified) episode, updates model rankings, stores a curated taste lesson, and runs zero-cost offline Dr.GRPO replay training.',
    inputSchema: {
      type: 'object',
      properties: {
        rating: { description: 'Taste rating: great | good | ok | mixed | bad | terrible (or number -1 to 1).' },
        comment: { type: 'string', description: 'Short reason or preference (e.g. "restrained whitespace feels high-end").' },
        episodeId: { type: 'string', description: 'Optional episode ID (defaults to latest episode).' },
        storagePath: { type: 'string' },
      },
      required: ['rating'],
    },
  },
  {
    name: 'manage_shared_memory',
    description: 'Inspects, adds, edits, revokes, deletes, runs metabolism, unretires models, or imports an old memory.json into the unified global SharedMemoryPool.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'add', 'update', 'delete', 'revoke', 'metabolism', 'unretire', 'import'] },
        storagePath: { type: 'string' },
        sourcePath: { type: 'string', description: 'Path to an older project-local memory.json to merge into the unified global pool (for action=import).' },
        id: { type: 'string' },
        family: { type: 'string' },
        model: { type: 'string' },
        summary: { type: 'string' },
        tier: { type: 'string', enum: ['universal', 'domain'] },
        kind: { type: 'string', enum: ['lesson', 'heuristic', 'anti_pattern'] },
        signatureKey: { type: 'string' },
        importance: { type: 'number' },
        reason: { type: 'string' },
        includeRevoked: { type: 'boolean' },
      },
      required: ['action'],
    },
  },
];

function sendMessage(msg, useContentLength) {
  const json = JSON.stringify(msg);
  if (useContentLength) {
    const bytes = Buffer.byteLength(json, 'utf8');
    process.stdout.write(`Content-Length: ${bytes}\r\n\r\n${json}`);
  } else {
    process.stdout.write(`${json}\n`);
  }
}

async function handleToolCall(name, args = {}) {
  if (name === 'discover_local_agents') {
    const info = discoverLocalTools();
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              ...info,
              unifiedMemoryPath: getDefaultMemoryPath(),
              overrideTip: 'Create or edit .discussing-room/models.json to pin exact model slugs and efforts per family (codex, claude, agy, gemini).',
            },
            null,
            2,
          ),
        },
      ],
    };
  }

  if (name === 'give_feedback') {
    const storagePath = args.storagePath ? String(args.storagePath) : DEFAULT_MEMORY_PATH;
    assertNotInLogsDir(storagePath);
    const pool = new SharedMemoryPool({ storagePath });
    pool.load();
    const fb = pool.applyHumanFeedback({
      episodeId: args.episodeId || null,
      rating: args.rating,
      comment: args.comment || '',
    });
    const replayUpdate = replayTrainPoolPolicy(pool);
    const peerReplayUpdate = replayTrainPeerPolicy(pool);
    const metabolismReport = pool.runMetabolism();
    pool.save();
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify({ ...fb, replayUpdate, peerReplayUpdate, metabolismReport, stats: pool.stats() }, null, 2),
        },
      ],
    };
  }

  if (name === 'manage_shared_memory') {
    const storagePath = args.storagePath ? String(args.storagePath) : DEFAULT_MEMORY_PATH;
    assertNotInLogsDir(storagePath);
    const pool = new SharedMemoryPool({ storagePath });
    pool.load();
    let result;
    switch (args.action) {
      case 'list':
        result = {
          memoryPath: storagePath,
          stats: pool.stats(),
          notes: pool.listMemories({
            kind: args.kind || null,
            tier: args.tier || null,
            signatureKey: args.signatureKey || null,
            includeRevoked: Boolean(args.includeRevoked),
          }),
          modelRankings: pool.rankModels({ includeExploration: false }).slice(0, 10),
          retiredModels: pool.listRetiredModels(),
        };
        break;
      case 'metabolism':
        result = pool.runMetabolism();
        pool.save();
        break;
      case 'unretire':
        result = pool.unretireModel({ family: args.family, model: args.model });
        if (result.ok) pool.save();
        break;
      case 'import':
        result = pool.mergeFrom(args.sourcePath);
        if (result.ok) pool.save();
        break;
      case 'add':
        result = pool.addMemory({
          id: args.id || null,
          signatureKey: args.signatureKey || 'global',
          tier: args.tier || null,
          kind: args.kind || 'lesson',
          summary: args.summary,
          importance: args.importance ?? 0.8,
        });
        if (result.accepted) pool.save();
        break;
      case 'update':
        result = pool.updateMemory(args.id, {
          summary: args.summary,
          importance: args.importance,
          tier: args.tier,
          kind: args.kind,
          signatureKey: args.signatureKey,
        });
        if (result.ok) pool.save();
        break;
      case 'delete':
        result = pool.deleteMemory(args.id);
        if (result.ok) pool.save();
        break;
      case 'revoke':
        result = pool.revokeMemory(args.id, args.reason || 'manually revoked');
        if (result.ok) pool.save();
        break;
      default:
        throw new Error(`Unsupported manage_shared_memory action: ${args.action}`);
    }
    return {
      content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
    };
  }

  if (name === 'self_organize_solve') {
    const goal = String(args.goal || '').trim();
    if (!goal) throw new Error('self_organize_solve requires a non-empty goal.');
    const kind = args.kind === 'general' ? 'general' : 'ecard';
    const mode = args.mode === 'demo' ? 'demo' : 'auto';
    const memoryPath = args.memoryPath ? String(args.memoryPath) : DEFAULT_MEMORY_PATH;
    assertNotInLogsDir(memoryPath);
    if (args.outDir) assertNotInLogsDir(args.outDir);

    const memoryPool = new SharedMemoryPool({ storagePath: memoryPath });
    memoryPool.load();

    let router;
    let providerFamilies;
    if (mode === 'demo') {
      const demo = buildDemoMockProvider();
      router = demo.router;
      providerFamilies = demo.providerFamilies;
    } else {
      const auto = createAutoRouter({
        models: args.models && typeof args.models === 'object' ? args.models : {},
        memoryPool,
      });
      router = auto.router;
      providerFamilies = auto.providerFamilies;
    }

    const evaluator =
      kind === 'ecard'
        ? (artifact) => evaluateECard(artifact, { useBrowser: false })
        : (artifact) => {
            const text = String(artifact.content || artifact.summary || '');
            const ok = text.length >= 20;
            return {
              passed: ok,
              hardPassed: ok,
              score: Math.min(1, Number((text.length / 200).toFixed(4))),
              defects: ok ? [] : ['Output too short'],
              counterexample: ok ? '' : 'Provide at least 20 characters of substantive reasoning.',
            };
          };

    const pool = new SelfOrganizingPool({
      router,
      evaluator,
      memoryPool,
      initialNodes: Number(args.nodes ?? 7),
      maxRounds: Number(args.rounds ?? 3),
      maxUpgrades: Number(args.maxUpgrades ?? 2),
      maxTotalCalls: Number(args.maxTotalCalls ?? 24),
      providerFamilies,
      seed: mode === 'demo' ? 42 : null,
    });

    const result = await pool.run({
      goal,
      kind,
      hostDraft: args.hostDraft && typeof args.hostDraft === 'object' ? args.hostDraft : null,
    });
    const savedFiles = {};
    if (args.outDir) {
      const outDir = path.resolve(String(args.outDir));
      fs.mkdirSync(outDir, { recursive: true });
      if (kind === 'ecard' && result.bestArtifact?.html) {
        const winPath = path.join(outDir, 'evolved_winner.html');
        fs.writeFileSync(winPath, result.bestArtifact.html, 'utf8');
        savedFiles.winnerHtml = winPath;
        if (mode === 'demo') {
          const basePath = path.join(outDir, 'baseline_solo.html');
          fs.writeFileSync(basePath, BASELINE_SOLO_HTML, 'utf8');
          savedFiles.baselineHtml = basePath;
        }
      }
      const repPath = path.join(outDir, 'evolution_report.json');
      fs.writeFileSync(repPath, JSON.stringify(result, null, 2), 'utf8');
      savedFiles.reportJson = repPath;
    }

    const summary = {
      status: result.status,
      passed: result.passed,
      round1BestScore: result.round1BestScore,
      finalBestScore: result.finalBestScore,
      gainOverRound1: result.gainOverRound1,
      structuralEvents: result.structuralEvents,
      quotaReport: result.quotaReport,
      modelPerformanceReport: result.modelPerformanceReport,
      replayUpdate: result.replayUpdate,
      peerReplayUpdate: result.peerReplayUpdate,
      lineageSummary: result.lineageSummary,
      metabolismReport: result.metabolismReport,
      hostParticipated: result.hostParticipated,
      topologyMetrics: result.topologyMetrics,
      poolReward: result.poolReward,
      savedFiles,
    };
    return {
      content: [{ type: 'text', text: JSON.stringify(summary, null, 2) }],
    };
  }

  throw new Error(`Unknown MCP tool: ${name}`);
}

async function handleRequest(msg, useContentLength) {
  if (!msg || typeof msg !== 'object') return;
  const { id, method, params } = msg;

  // Notifications have no id
  if (id === undefined || id === null) {
    return;
  }

  try {
    if (method === 'initialize') {
      sendMessage(
        {
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: params?.protocolVersion || '2024-11-05',
            capabilities: { tools: {} },
            serverInfo: { name: 'discussing-room-runtime', version: '0.2.0' },
          },
        },
        useContentLength,
      );
      return;
    }
    if (method === 'ping') {
      sendMessage({ jsonrpc: '2.0', id, result: {} }, useContentLength);
      return;
    }
    if (method === 'tools/list') {
      sendMessage({ jsonrpc: '2.0', id, result: { tools: TOOLS } }, useContentLength);
      return;
    }
    if (method === 'tools/call') {
      const res = await handleToolCall(params?.name, params?.arguments || {});
      sendMessage({ jsonrpc: '2.0', id, result: res }, useContentLength);
      return;
    }
    sendMessage(
      {
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Method not found: ${method}` },
      },
      useContentLength,
    );
  } catch (err) {
    sendMessage(
      {
        jsonrpc: '2.0',
        id,
        result: {
          isError: true,
          content: [{ type: 'text', text: `Error: ${err.message || err}` }],
        },
      },
      useContentLength,
    );
  }
}

let buffer = Buffer.alloc(0);
let queue = Promise.resolve();

function processBuffer() {
  while (buffer.length > 0) {
    const strPreview = buffer.toString('utf8', 0, Math.min(64, buffer.length));
    if (/^Content-Length:/i.test(strPreview)) {
      const headerEnd = buffer.indexOf('\r\n\r\n');
      const sepLen = headerEnd !== -1 ? 4 : 2;
      const idx = headerEnd !== -1 ? headerEnd : buffer.indexOf('\n\n');
      if (idx === -1) return;
      const header = buffer.toString('utf8', 0, idx);
      const match = header.match(/Content-Length:\s*(\d+)/i);
      if (!match) {
        buffer = buffer.slice(idx + sepLen);
        continue;
      }
      const len = Number(match[1]);
      if (buffer.length < idx + sepLen + len) return;
      const body = buffer.toString('utf8', idx + sepLen, idx + sepLen + len);
      buffer = buffer.slice(idx + sepLen + len);
      try {
        const msg = JSON.parse(body);
        queue = queue.then(() => handleRequest(msg, true));
      } catch (err) {
        process.stderr.write(`[mcpServer] invalid JSON: ${err.message}\n`);
      }
    } else {
      const nl = buffer.indexOf('\n');
      if (nl === -1) return;
      const line = buffer.toString('utf8', 0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (!line) continue;
      try {
        const msg = JSON.parse(line);
        queue = queue.then(() => handleRequest(msg, false));
      } catch (err) {
        process.stderr.write(`[mcpServer] invalid line JSON: ${err.message}\n`);
      }
    }
  }
}

process.stdin.on('data', (chunk) => {
  buffer = Buffer.concat([buffer, chunk]);
  processBuffer();
});

process.stdin.on('end', () => {
  queue.finally(() => process.exit(0));
});
