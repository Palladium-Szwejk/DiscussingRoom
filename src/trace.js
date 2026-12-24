/**
 * Prints a readable tick-by-tick comparison transcript for two contrasting strategies
 * on the exact same seed.
 */

import { runSimulation } from './simulation.js';

function parseSeedArg() {
  const arg = process.argv.find((a) => a.startsWith('--seed='));
  if (!arg) return 42;
  const n = Number.parseInt(arg.split('=')[1], 10);
  return Number.isFinite(n) ? n : 42;
}

function formatEvent(ev) {
  switch (ev.type) {
    case 'discover':
      return `U${ev.unitId} discovered ${ev.ideaId}`;
    case 'derive':
      return `U${ev.unitId} derived ${ev.ideaId} (${ev.via.join(' + ')})`;
    case 'propose':
      return `U${ev.speakerId} proposed ${ev.ideaId} -> [${ev.targets.join(',')}]`;
    case 'support':
      return `U${ev.speakerId} supported ${ev.ideaId} -> [${ev.targets.join(',')}]`;
    case 'challenge':
      return `U${ev.speakerId} ${ev.immediate ? 'INTERRUPTED' : 'challenged'} ${ev.ideaId} -> [${ev.targets.join(',')}]`;
    case 'bb_read':
      return `U${ev.unitId} read ${ev.ideaId} from BB`;
    case 'bb_consensus':
      return `BB CONSENSUS +${ev.ideaId} (end=${ev.endorsements}, chal=${ev.challenges})`;
    case 'bb_revoke':
      return `BB REVOKED -${ev.ideaId} (end=${ev.endorsements}, chal=${ev.challenges})`;
    default:
      return JSON.stringify(ev);
  }
}

function printTrace(title, result, maxLines = 45) {
  console.log(`\n=== ${title} (seed=${result.config.seed}) ===`);
  let printed = 0;
  for (const snap of result.trace) {
    const important = snap.events.filter((e) => e.type !== 'bb_read');
    if (important.length === 0) continue;
    // Always show GOAL, F_GOAL, derive, challenge, and BB mutations; throttle routine propose/support
    const filtered = important.filter(
      (e) =>
        e.ideaId === 'GOAL' ||
        e.ideaId === 'F_GOAL' ||
        e.ideaId === 'A3' ||
        e.ideaId === 'B3' ||
        e.ideaId === 'J1' ||
        e.type === 'challenge' ||
        e.type === 'bb_consensus' ||
        e.type === 'bb_revoke' ||
        (e.type === 'derive' && printed < maxLines) ||
        (snap.tick <= 10 && printed < maxLines),
    );
    if (filtered.length === 0) continue;
    if (printed >= maxLines) break;
    console.log(
      `[t=${String(snap.tick).padStart(2, '0')} ${snap.discussing ? 'TALK' : 'SOLO'}] ${filtered.map(formatEvent).join(' | ')}`,
    );
    printed += 1;
  }

  const m = result.metrics;
  console.log(
    `RESULT: goalReached=${m.goalReached} (disc=${m.goalDiscoveredTick ?? '-'}, cons=${m.goalConsensusTick ?? '-'}), ` +
      `falseCons=${m.falseConsensusReached} (tick=${m.falseConsensusTick ?? '-'}, corrected=${m.falseConsensusCorrected}, activeEnd=${m.falseConsensusActiveAtEnd}), ` +
      `div=${m.avgBranchDiversity}, gini=${m.trustGini}, leader=U${m.emergentLeaderId}, msgs=${m.messagesSent}, revokes=${m.revocations}`,
  );
}

const seed = parseSeedArg();

const runA = runSimulation({
  seed,
  ticks: 60,
  unitCount: 8,
  memoryCapacity: 4,
  topology: 'all_to_all',
  rhythm: 'continuous',
  speakingOrder: 'free_competition',
  interruptPolicy: 'wait_turn',
  blackboardMode: 'consensus_only',
  recordTrace: true,
});

const runB = runSimulation({
  seed,
  ticks: 60,
  unitCount: 8,
  memoryCapacity: 4,
  topology: 'groups_bridge',
  rhythm: 'continuous',
  speakingOrder: 'novelty_priority',
  interruptPolicy: 'immediate_interrupt',
  blackboardMode: 'structured',
  recordTrace: true,
});

printTrace('Config A: all_to_all + free_competition + wait_turn + consensus_only', runA);
printTrace('Config B: groups_bridge + novelty_priority + immediate_interrupt + structured', runB);
