/**
 * Easy CLI for the Role-Free 7-Node Self-Organizing Pool (Runtime v0.2 — Phase 2).
 *
 * Commands:
 *   node src/runtime/poolCli.js --help
 *   node src/runtime/poolCli.js --discover
 *   node src/runtime/poolCli.js --demo [--out <dir>]
 *   node src/runtime/poolCli.js --goal "<text>" [--kind ecard|general] [--nodes 7] [--rounds 3] [--out <dir>]
 *   node src/runtime/poolCli.js --memory list|add|update|delete|revoke [options]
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

function parseArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const key = a.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith('--')) {
      opts[key] = true;
    } else {
      opts[key] = next;
      i += 1;
    }
  }
  return opts;
}

function printHelp() {
  console.log([
    'DiscussingRoom Self-Organizing Pool CLI (v0.2 Phase 2)',
    '',
    'Commands:',
    '  --discover                  Scan local AI CLIs (codex/agy/gemini/claude/ollama) & browsers',
    '                              and print ready-to-paste MCP config JSON',
    '  --demo [--out <dir>]        Run offline 7-node self-organizing e-card evolution demo',
    '                              and write baseline_solo.html + evolved_winner.html',
    '  --goal "<text>" [opts]      Run live self-organizing pool with local subscription CLI',
    '    --kind ecard|general      Task mode (default: ecard)',
    '    --nodes <n>               Initial equal fast peers (default: 7)',
    '    --rounds <n>              Max rounds (default: 3)',
    '    --max-calls <n>           Strict quota call cap (default: 24)',
    '    --max-upgrades <n>        Max model tier upgrades (default: 2)',
    '    --provider <name>         auto | codex | agy | gemini | claude (default: auto)',
    '    --out <dir>               Directory to save winning artifact + JSON report',
    '  --memory <action> [opts]    Manage unified memory: list|add|update|delete|revoke|metabolism|unretire|import',
    '    --tier universal|domain   Filter or set memory tier (L3 universal / L2 domain)',
    '    --source <file>           Old project-local memory.json path for --memory import',
    '    --id <id> --summary "<text>" --importance <0..1> --kind lesson|heuristic|anti_pattern',
    '    --memory-path <file>      Custom memory file (default: .discussing-room/memory.json)',
    '  --feedback <rating>         Give taste feedback (great|good|mixed|bad) + offline replay update',
    '    --comment "<text>"        Short taste reason saved as high-importance lesson',
    '    --episode <id>            Optional episode ID (defaults to latest)',
  ].join('\n'));
}

function printDiscovery() {
  const info = discoverLocalTools();
  const mcpServerPath = path.resolve(process.cwd(), 'src', 'runtime', 'mcpServer.js');
  console.log('=== Local AI Tool Discovery ===');
  console.log(info.summary);
  console.log('\nExecutables:');
  for (const [k, v] of Object.entries(info.clis)) {
    console.log(`  - ${k.padEnd(8)}: ${v || 'NOT_FOUND'}`);
  }
  console.log(`  - chrome  : ${info.browsers.chrome || 'NOT_FOUND'}`);
  console.log(`  - msedge  : ${info.browsers.edge || 'NOT_FOUND'}`);

  console.log('\n=== Resolved 5-Rung Latest-First Model Ladder ===');
  console.log(`Sources: ${info.modelCatalog.sources.join(' | ')}`);
  console.log(`Ladder : ${(info.modelCatalog.tierLadder || ['eco', 'fast', 'balanced', 'deep', 'frontier']).join(' -> ')}`);
  for (const [fam, tiers] of Object.entries(info.modelCatalog.catalog)) {
    const fmt = (spec) => (spec.effort ? `${spec.model}(${spec.effort})` : spec.model);
    console.log(
      `  - ${fam.padEnd(7)}: eco=${fmt(tiers.eco)} | fast=${fmt(tiers.fast)} | balanced=${fmt(tiers.balanced)} | deep=${fmt(tiers.deep)} | frontier=${fmt(tiers.frontier)}`,
    );
  }
  console.log('Tip: Create .discussing-room/models.json to pin your preferred models and efforts anytime.');
  console.log(`\nUnified Memory Path: ${DEFAULT_MEMORY_PATH}`);

  const mcpSnippet = {
    mcpServers: {
      'discussing-room': {
        command: 'node',
        args: [mcpServerPath],
      },
    },
  };
  console.log('\n=== Ready-to-Paste MCP Config (Codex / Antigravity / T3 Code) ===');
  console.log(JSON.stringify(mcpSnippet, null, 2));
}

async function runDemo(opts) {
  const outDir = path.resolve(String(opts.out || path.join(process.cwd(), '.discussing-room', 'demo-ecards')));
  assertNotInLogsDir(outDir);
  fs.mkdirSync(outDir, { recursive: true });

  const { router, providerFamilies } = buildDemoMockProvider();
  const memoryPool = new SharedMemoryPool();
  const pool = new SelfOrganizingPool({
    router,
    evaluator: (artifact) => evaluateECard(artifact, { useBrowser: false }),
    memoryPool,
    initialNodes: Number(opts.nodes || 7),
    maxRounds: Number(opts.rounds || 3),
    maxUpgrades: Number(opts['max-upgrades'] || 2),
    maxTotalCalls: Number(opts['max-calls'] || 24),
    providerFamilies,
    seed: 42,
  });

  const baselineEval = evaluateECard(BASELINE_SOLO_HTML, { useBrowser: false });
  const result = await pool.run({
    taskId: 'demo_ecard_7node',
    goal: 'Create a refined, interactive standalone HTML greeting card with warm craft and memorable reveal animation.',
    kind: 'ecard',
  });

  const basePath = path.join(outDir, 'baseline_solo.html');
  const winPath = path.join(outDir, 'evolved_winner.html');
  const repPath = path.join(outDir, 'evolution_report.json');
  fs.writeFileSync(basePath, BASELINE_SOLO_HTML, 'utf8');
  if (result.bestArtifact?.html) {
    fs.writeFileSync(winPath, result.bestArtifact.html, 'utf8');
  }
  fs.writeFileSync(repPath, JSON.stringify({ baselineEval, result }, null, 2), 'utf8');

  console.log('=== DiscussingRoom 7-Node Self-Organizing E-Card Demo ===');
  console.log(`Solo Baseline Score : ${baselineEval.score.toFixed(4)} (${JSON.stringify(baselineEval.breakdown)})`);
  console.log(`Round 1 Best Score  : ${result.round1BestScore.toFixed(4)}`);
  console.log(`Final Winner Score  : ${result.finalBestScore.toFixed(4)} (gain vs R1: +${result.gainOverRound1.toFixed(4)})`);
  console.log(`Winner Breakdown    : ${JSON.stringify(result.bestArtifact?.evalResult?.breakdown)}`);
  console.log(`Winner Move         : ${result.bestArtifact?.move} by ${result.bestArtifact?.nodeId} (${result.bestArtifact?.providerFamily}:${result.bestArtifact?.model}:${result.bestArtifact?.tier})`);
  console.log(`Structural Events   : ${result.structuralEvents.map((e) => `R${e.round}:${e.type}${e.nodeId ? `(${e.nodeId})` : ''}`).join(' -> ') || 'none'}`);
  console.log(`Blackboard          : verified=${result.blackboardStats.verifiedCount}, revoked=${result.blackboardStats.revokedCount}`);
  console.log(`Quota Report        : calls=${result.quotaReport.callsUsed}/${result.quotaReport.maxTotalCalls}, upgrades=${result.quotaReport.upgradesUsed}/${result.quotaReport.maxUpgrades}, strongCalls=${result.quotaReport.strongCallsUsed}/${result.quotaReport.maxStrongCalls}, tiers=${JSON.stringify(result.quotaReport.byTier)}, families=${JSON.stringify(result.quotaReport.byFamily)}`);
  console.log(`Model Performance   : ${result.modelPerformanceReport.thisRun.map((m) => `${m.family}:${m.model}:${m.tier}=${m.avgScore.toFixed(2)}(${m.calls}x)`).join(', ')}`);
  console.log(`Pool Reward / RL    : reward=${result.poolReward}, updatesApplied=${result.policyUpdate.updatesApplied}`);
  console.log(`MARL Lineage        : ancestors=${result.lineageSummary.ancestorCount}, creditedEdges=${result.lineageSummary.creditedEdges}, peerUpdates=${result.peerPolicyUpdate.updatesApplied}`);
  console.log(`Auto-Evolution      : replay=${JSON.stringify(result.replayUpdate)}, peerReplay=${JSON.stringify(result.peerReplayUpdate)}, metabolism=${JSON.stringify(result.metabolismReport)}`);
  console.log(`Curated Memory      : ${JSON.stringify(memoryPool.stats())}`);
  console.log(`Saved Baseline HTML : ${basePath}`);
  console.log(`Saved Winner HTML   : ${winPath}`);
  console.log(`Saved Full Report   : ${repPath}`);
}

async function runLivePool(opts) {
  const goal = String(opts.goal || '').trim();
  const kind = opts.kind === 'general' ? 'general' : 'ecard';
  const preferred =
    opts.provider && opts.provider !== 'auto'
      ? [String(opts.provider)]
      : ['codex', 'agy', 'gemini', 'claude'];
  const memoryPath = String(opts['memory-path'] || DEFAULT_MEMORY_PATH);
  assertNotInLogsDir(memoryPath);
  const memoryPool = new SharedMemoryPool({ storagePath: memoryPath });
  memoryPool.load();
  const auto = createAutoRouter({ preferred, memoryPool });

  const browserPath = auto.discovered.preferredBrowser;
  const evaluator =
    kind === 'ecard'
      ? (artifact) => evaluateECard(artifact, { useBrowser: Boolean(opts.browser && browserPath), browserPath })
      : (artifact) => {
          const text = String(artifact.content || artifact.summary || '');
          const ok = text.length >= 20;
          return { passed: ok, hardPassed: ok, score: Math.min(1, Number((text.length / 200).toFixed(4))), defects: ok ? [] : ['Output too short'], counterexample: ok ? '' : 'Output too short' };
        };

  const pool = new SelfOrganizingPool({
    router: auto.router,
    evaluator,
    memoryPool,
    initialNodes: Number(opts.nodes || 7),
    maxRounds: Number(opts.rounds || 3),
    maxUpgrades: Number(opts['max-upgrades'] || 2),
    maxTotalCalls: Number(opts['max-calls'] || 24),
    providerFamilies: auto.providerFamilies,
  });

  const result = await pool.run({ goal, kind });
  if (opts.out) {
    const outDir = path.resolve(String(opts.out));
    assertNotInLogsDir(outDir);
    fs.mkdirSync(outDir, { recursive: true });
    if (kind === 'ecard' && result.bestArtifact?.html) {
      fs.writeFileSync(path.join(outDir, 'evolved_winner.html'), result.bestArtifact.html, 'utf8');
    }
    fs.writeFileSync(path.join(outDir, 'evolution_report.json'), JSON.stringify(result, null, 2), 'utf8');
  }
  console.log(JSON.stringify({
    provider: auto.selectedName,
    status: result.status,
    passed: result.passed,
    round1BestScore: result.round1BestScore,
    finalBestScore: result.finalBestScore,
    gainOverRound1: result.gainOverRound1,
    structuralEvents: result.structuralEvents,
    quotaReport: result.quotaReport,
  }, null, 2));
}

function runMemoryCmd(opts) {
  const action = String(opts.memory);
  const memPath = String(opts['memory-path'] || DEFAULT_MEMORY_PATH);
  assertNotInLogsDir(memPath);
  const pool = new SharedMemoryPool({ storagePath: memPath });
  pool.load();

  let out;
  switch (action) {
    case 'list':
      out = {
        memoryPath: memPath,
        stats: pool.stats(),
        notes: pool.listMemories({
          tier: opts.tier ? String(opts.tier) : null,
          includeRevoked: Boolean(opts['include-revoked']),
        }),
      };
      break;
    case 'add':
      out = pool.addMemory({
        id: opts.id ? String(opts.id) : null,
        signatureKey: opts.signature ? String(opts.signature) : 'global',
        tier: opts.tier ? String(opts.tier) : null,
        kind: opts.kind ? String(opts.kind) : 'lesson',
        summary: String(opts.summary || ''),
        importance: opts.importance !== undefined ? Number(opts.importance) : 0.8,
        force: Boolean(opts.force),
      });
      if (out.accepted) pool.save();
      break;
    case 'import':
      out = pool.mergeFrom(String(opts.source || ''));
      if (out.ok) pool.save();
      break;
    case 'update':
      out = pool.updateMemory(opts.id, {
        summary: opts.summary,
        importance: opts.importance !== undefined ? Number(opts.importance) : undefined,
        kind: opts.kind,
      });
      if (out.ok) pool.save();
      break;
    case 'delete':
      out = pool.deleteMemory(opts.id);
      if (out.ok) pool.save();
      break;
    case 'revoke':
      out = pool.revokeMemory(opts.id, opts.reason || 'manually revoked');
      if (out.ok) pool.save();
      break;
    case 'metabolism':
      out = pool.runMetabolism();
      pool.save();
      break;
    case 'unretire':
      out = pool.unretireModel({ family: opts.family, model: opts.model });
      if (out.ok) pool.save();
      break;
    default:
      throw new Error(`Unknown --memory action: ${action}`);
  }
  console.log(JSON.stringify(out, null, 2));
}

function runFeedbackCmd(opts) {
  const memPath = String(opts['memory-path'] || DEFAULT_MEMORY_PATH);
  assertNotInLogsDir(memPath);
  const pool = new SharedMemoryPool({ storagePath: memPath });
  pool.load();
  const fb = pool.applyHumanFeedback({
    episodeId: opts.episode ? String(opts.episode) : null,
    rating: opts.feedback,
    comment: opts.comment ? String(opts.comment) : '',
  });
  const replayUpdate = replayTrainPoolPolicy(pool);
  const peerReplayUpdate = replayTrainPeerPolicy(pool);
  const metabolismReport = pool.runMetabolism();
  pool.save();
  console.log(JSON.stringify({ ...fb, replayUpdate, peerReplayUpdate, metabolismReport, stats: pool.stats() }, null, 2));
}

const opts = parseArgs(process.argv.slice(2));
if (opts.help || (!opts.discover && !opts.demo && !opts.goal && !opts.memory && !opts.feedback)) {
  printHelp();
} else if (opts.discover) {
  printDiscovery();
} else if (opts.demo) {
  await runDemo(opts);
} else if (opts.memory) {
  runMemoryCmd(opts);
} else if (opts.feedback) {
  runFeedbackCmd(opts);
} else {
  await runLivePool(opts);
}
