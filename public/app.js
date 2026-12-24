import { runSimulation } from '/src/simulation.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const TOTAL_TICKS = 80;

const el = {
  problem: document.getElementById('cfg-problem'),
  topology: document.getElementById('cfg-topology'),
  rhythm: document.getElementById('cfg-rhythm'),
  speaking: document.getElementById('cfg-speaking'),
  interrupt: document.getElementById('cfg-interrupt'),
  blackboard: document.getElementById('cfg-blackboard'),
  memory: document.getElementById('cfg-memory'),
  seed: document.getElementById('cfg-seed'),
  speed: document.getElementById('cfg-speed'),
  btnPlay: document.getElementById('btn-play'),
  btnStep: document.getElementById('btn-step'),
  btnReset: document.getElementById('btn-reset'),
  btnBatch: document.getElementById('btn-batch'),
  btnCloseModal: document.getElementById('btn-close-modal'),
  slider: document.getElementById('tick-slider'),
  tickLabel: document.getElementById('tick-label'),
  phaseBadge: document.getElementById('phase-badge'),
  svgNet: document.getElementById('svg-network'),
  svgProb: document.getElementById('svg-problem'),
  netTip: document.getElementById('net-tooltip'),
  probTip: document.getElementById('prob-tooltip'),
  bbCons: document.getElementById('bb-consensus'),
  bbHyp: document.getElementById('bb-hypotheses'),
  bbDis: document.getElementById('bb-dissent'),
  metrics: document.getElementById('metrics-strip'),
  log: document.getElementById('event-log'),
  modal: document.getElementById('batch-modal'),
  batchResults: document.getElementById('batch-results'),
};

let currentResult = null;
let currentIdx = 0;
let timer = null;

function svgEl(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  return node;
}

function readConfig() {
  return {
    seed: Math.max(1, Number.parseInt(el.seed.value, 10) || 42),
    ticks: TOTAL_TICKS,
    unitCount: 8,
    problemGraph: el.problem ? el.problem.value : 'synthesis_with_trap',
    topology: el.topology.value,
    rhythm: el.rhythm.value,
    speakingOrder: el.speaking.value,
    interruptPolicy: el.interrupt.value,
    blackboardMode: el.blackboard.value,
    memoryCapacity: Math.max(2, Math.min(6, Number.parseInt(el.memory.value, 10) || 4)),
    recordTrace: true,
  };
}

function stopPlayback() {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
  el.btnPlay.textContent = '播放';
}

function startPlayback() {
  if (timer) return;
  if (currentIdx >= currentResult.trace.length - 1) currentIdx = 0;
  el.btnPlay.textContent = '暂停';
  const intervalMs = Math.max(80, 720 - Number(el.speed.value) * 60);
  timer = setInterval(() => {
    if (currentIdx < currentResult.trace.length - 1) {
      currentIdx += 1;
      renderSnapshot(currentIdx);
    } else {
      stopPlayback();
    }
  }, intervalMs);
}

function recomputeAndReset() {
  stopPlayback();
  currentResult = runSimulation(readConfig());
  currentIdx = 0;
  el.slider.max = String(currentResult.trace.length - 1);
  el.slider.value = '0';
  renderSnapshot(0);
}

function showTooltip(tipEl, wrapEl, evt, html) {
  const rect = wrapEl.getBoundingClientRect();
  tipEl.innerHTML = html;
  tipEl.classList.remove('hidden');
  const x = Math.min(rect.width - 210, Math.max(8, evt.clientX - rect.left + 12));
  const y = Math.min(rect.height - 90, Math.max(8, evt.clientY - rect.top + 12));
  tipEl.style.left = `${x}px`;
  tipEl.style.top = `${y}px`;
}

function hideTooltip(tipEl) {
  tipEl.classList.add('hidden');
}

function renderNetwork(snap) {
  const svg = el.svgNet;
  svg.innerHTML = '';
  const W = 600;
  const H = 380;
  const padX = 36;
  const padY = 26;
  const toXY = (p) => ({
    x: padX + p.x * (W - padX * 2),
    y: padY + p.y * (H - padY * 2),
  });

  const defs = svgEl('defs');
  const makeArrow = (id, color) => {
    const marker = svgEl('marker', {
      id,
      viewBox: '0 0 10 10',
      refX: '8',
      refY: '5',
      markerWidth: '5.5',
      markerHeight: '5.5',
      orient: 'auto-start-reverse',
    });
    marker.appendChild(svgEl('path', { d: 'M 0 1 L 9 5 L 0 9 z', fill: color }));
    defs.appendChild(marker);
  };
  makeArrow('arr-prop', '#1d5d7a');
  makeArrow('arr-supp', '#197a54');
  makeArrow('arr-chal', '#b4342d');
  svg.appendChild(defs);

  // Subgroup halos for groups_bridge
  if (currentResult.network.topology === 'groups_bridge') {
    svg.appendChild(
      svgEl('ellipse', {
        cx: 155,
        cy: 190,
        rx: 112,
        ry: 115,
        fill: '#eef4f7',
        stroke: '#c9d7de',
        'stroke-dasharray': '5 4',
      }),
    );
    svg.appendChild(
      svgEl('ellipse', {
        cx: 445,
        cy: 190,
        rx: 112,
        ry: 115,
        fill: '#eef4f7',
        stroke: '#c9d7de',
        'stroke-dasharray': '5 4',
      }),
    );
  }

  // Static edges
  for (const edge of currentResult.network.edges) {
    const p1 = toXY(currentResult.network.positions[edge.from]);
    const p2 = toXY(currentResult.network.positions[edge.to]);
    svg.appendChild(
      svgEl('line', {
        x1: p1.x,
        y1: p1.y,
        x2: p2.x,
        y2: p2.y,
        stroke: edge.isBridge ? '#d07d1b' : '#c8c0b1',
        'stroke-width': edge.isBridge ? '3' : '1.4',
        'stroke-dasharray': edge.isBridge ? '6 3' : 'none',
      }),
    );
  }

  // Active utterance pulses for current tick
  for (const ev of snap.events) {
    if (ev.type !== 'propose' && ev.type !== 'support' && ev.type !== 'challenge') continue;
    const p1 = toXY(currentResult.network.positions[ev.speakerId]);
    const color =
      ev.type === 'challenge' ? '#b4342d' : ev.type === 'support' ? '#197a54' : '#1d5d7a';
    const markerId =
      ev.type === 'challenge' ? 'url(#arr-chal)' : ev.type === 'support' ? 'url(#arr-supp)' : 'url(#arr-prop)';
    for (const targetId of ev.targets) {
      const p2 = toXY(currentResult.network.positions[targetId]);
      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const len = Math.hypot(dx, dy) || 1;
      svg.appendChild(
        svgEl('line', {
          x1: p1.x + (dx / len) * 20,
          y1: p1.y + (dy / len) * 20,
          x2: p2.x - (dx / len) * 22,
          y2: p2.y - (dy / len) * 22,
          stroke: color,
          'stroke-width': ev.type === 'challenge' ? '2.4' : '1.9',
          opacity: '0.88',
          'marker-end': markerId,
        }),
      );
    }
  }

  // Unit nodes
  for (const u of snap.units) {
    const pos = toXY(currentResult.network.positions[u.id]);
    const r = Math.max(15, Math.min(28, 13 + u.incomingTrust * 6.5));
    const isLeader = u.id === snap.leaderId && currentResult.network.topology !== 'isolated';

    const g = svgEl('g', { style: 'cursor: pointer' });

    if (isLeader) {
      g.appendChild(
        svgEl('circle', {
          cx: pos.x,
          cy: pos.y,
          r: r + 5,
          fill: 'none',
          stroke: '#d99b00',
          'stroke-width': '2',
        }),
      );
    }

    let fill = '#ffffff';
    let stroke = '#1d5d7a';
    if (u.holdsGoal) {
      fill = '#d7f1e5';
      stroke = '#197a54';
    } else if (u.anchoredFalse) {
      fill = '#fcebd1';
      stroke = '#b4690e';
    }

    g.appendChild(
      svgEl('circle', {
        cx: pos.x,
        cy: pos.y,
        r,
        fill,
        stroke,
        'stroke-width': u.anchoredFalse ? '2.6' : '2',
        'stroke-dasharray': u.anchoredFalse ? '4 2' : 'none',
      }),
    );

    const lbl = svgEl('text', {
      x: pos.x,
      y: pos.y + 4,
      'text-anchor': 'middle',
      'font-size': '12',
      'font-weight': '700',
      fill: '#1e2428',
    });
    lbl.textContent = `U${u.id}`;
    g.appendChild(lbl);

    const sub = svgEl('text', {
      x: pos.x,
      y: pos.y + r + 13,
      'text-anchor': 'middle',
      'font-size': '10',
      fill: '#606a70',
    });
    sub.textContent = `${u.incomingTrust.toFixed(2)} · m=${u.memory.length}`;
    g.appendChild(sub);

    g.addEventListener('mousemove', (evt) => {
      const memList = u.memory
        .map((m) => `${m.ideaId}(${m.refuted ? '✗' : m.belief.toFixed(2)})`)
        .join(', ');
      showTooltip(
        el.netTip,
        el.svgNet.parentElement,
        evt,
        `<strong>U${u.id}</strong>${isLeader ? ' · 涌现高信任节点' : ''}<br/>信任度: ${u.incomingTrust.toFixed(2)}<br/>记忆 (${u.memory.length}): ${memList || '空'}`,
      );
    });
    g.addEventListener('mouseleave', () => hideTooltip(el.netTip));

    svg.appendChild(g);
  }
}

function renderProblemGraph(snap) {
  const svg = el.svgProb;
  svg.innerHTML = '';
  const W = 600;
  const H = 450;
  const padX = 40;
  const padY = 28;
  const toXY = (p) => ({
    x: padX + p.x * (W - padX * 2),
    y: padY + p.y * (H - padY * 2),
  });

  // Edges
  for (const edge of currentResult.graph.edges) {
    const fromNode = currentResult.graph.byId.get(edge.from);
    const toNode = currentResult.graph.byId.get(edge.to);
    const p1 = toXY(fromNode.layout);
    const p2 = toXY(toNode.layout);
    let color = '#ccc5b7';
    let dash = 'none';
    if (edge.isTrap) {
      color = '#df9e9a';
      dash = '4 3';
    } else if (edge.isGoal) {
      color = '#87bea5';
    } else if (edge.isSynergy) {
      color = '#6ba1bd';
    }
    svg.appendChild(
      svgEl('line', {
        x1: p1.x,
        y1: p1.y,
        x2: p2.x,
        y2: p2.y,
        stroke: color,
        'stroke-width': edge.isSynergy || edge.isGoal ? '2.2' : '1.4',
        'stroke-dasharray': dash,
      }),
    );
  }

  // Nodes
  for (const node of currentResult.graph.nodes) {
    const st = snap.ideaStates[node.id];
    const pos = toXY(node.layout);
    const isGoal = node.id === 'GOAL';
    const isFalseGoal = node.relevance === 'false_goal';
    const r = isGoal ? 27 : isFalseGoal ? 23 : 17;

    let fill = '#efeae0';
    let stroke = '#8f989e';
    let textColor = '#1e2428';

    if (st.isRevoked) {
      fill = '#e2e4e6';
      stroke = '#7d858b';
      textColor = '#606a70';
    } else if (isGoal && (st.inConsensus || st.believers >= 4)) {
      fill = '#197a54';
      stroke = '#0e5237';
      textColor = '#ffffff';
    } else if (node.truth === false && (st.believers > 0 || st.inConsensus)) {
      fill = '#b4342d';
      stroke = '#7a1f1b';
      textColor = '#ffffff';
    } else if (st.inConsensus) {
      fill = '#197a54';
      stroke = '#0f573a';
      textColor = '#ffffff';
    } else if (st.believers > 0) {
      fill = '#2e7ba1';
      stroke = '#1d5d7a';
      textColor = '#ffffff';
    } else if (isGoal) {
      fill = '#fef4d5';
      stroke = '#d99b00';
    } else if (node.truth === false) {
      fill = '#f9dedc';
      stroke = '#c76963';
    }

    const g = svgEl('g', { style: 'cursor: pointer' });
    g.appendChild(
      svgEl('circle', {
        cx: pos.x,
        cy: pos.y,
        r,
        fill,
        stroke,
        'stroke-width': isGoal || isFalseGoal ? '2.8' : '1.8',
        'stroke-dasharray': st.isRevoked ? '4 2' : 'none',
      }),
    );

    const lbl = svgEl('text', {
      x: pos.x,
      y: pos.y + 4,
      'text-anchor': 'middle',
      'font-size': isGoal ? '11.5' : '10',
      'font-weight': '700',
      fill: textColor,
    });
    lbl.textContent = node.id === 'F_GOAL' ? 'F*' : node.id;
    g.appendChild(lbl);

    if (st.believers > 0 || st.refuters > 0) {
      const badge = svgEl('text', {
        x: pos.x,
        y: pos.y + r + 11,
        'text-anchor': 'middle',
        'font-size': '10',
        'font-weight': '600',
        fill: st.isRevoked ? '#b4342d' : '#434d52',
      });
      badge.textContent = st.isRevoked
        ? '已撤销'
        : `信${st.believers}${st.refuters ? `/疑${st.refuters}` : ''}`;
      g.appendChild(badge);
    }

    g.addEventListener('mousemove', (evt) => {
      const recipes =
        node.recipes.length === 0
          ? '外层直接发现'
          : node.recipes.map((rec) => rec.join(' + ')).join(' 或 ');
      showTooltip(
        el.probTip,
        el.svgProb.parentElement,
        evt,
        `<strong>${node.label}</strong> (${node.truth ? '真' : '伪'} · ${node.relevance})<br/>前置条件: ${recipes}<br/>当前信念者: ${st.believers} · 质疑者: ${st.refuters}<br/>状态: ${st.isRevoked ? '已撤销' : st.inConsensus ? '黑板共识' : st.inHypotheses ? '未决假设' : '局部/未入板'}`,
      );
    });
    g.addEventListener('mouseleave', () => hideTooltip(el.probTip));

    svg.appendChild(g);
  }
}

function renderBlackboard(snap) {
  const bb = snap.blackboard;
  const fill = (container, items, cls, emptyText) => {
    container.innerHTML = '';
    if (!items || items.length === 0) {
      const span = document.createElement('span');
      span.className = 'chip-empty';
      span.textContent = emptyText;
      container.appendChild(span);
      return;
    }
    for (const text of items) {
      const chip = document.createElement('span');
      chip.className = `chip ${cls}`;
      chip.textContent = text;
      container.appendChild(chip);
    }
  };

  if (bb.mode === 'off') {
    fill(el.bbCons, [], '', '黑板已关闭');
    fill(el.bbHyp, [], '', '—');
    fill(el.bbDis, [], '', '—');
    return;
  }

  fill(el.bbCons, bb.consensus, 'chip-cons', '暂无');
  fill(el.bbHyp, bb.mode === 'structured' ? bb.hypotheses : [], 'chip-hyp', bb.mode === 'consensus_only' ? '未启用' : '暂无');

  el.bbDis.innerHTML = '';
  const hasAny = bb.dissent.length > 0 || bb.revoked.length > 0;
  if (!hasAny) {
    const span = document.createElement('span');
    span.className = 'chip-empty';
    span.textContent = bb.mode === 'consensus_only' ? '未启用' : '暂无';
    el.bbDis.appendChild(span);
  } else {
    for (const r of bb.revoked) {
      const chip = document.createElement('span');
      chip.className = 'chip chip-revoked';
      chip.textContent = r;
      el.bbDis.appendChild(chip);
    }
    for (const d of bb.dissent) {
      if (bb.revoked.includes(d.ideaId)) continue;
      const chip = document.createElement('span');
      chip.className = 'chip chip-dissent';
      chip.textContent = `${d.ideaId}:${d.count}`;
      el.bbDis.appendChild(chip);
    }
  }
}

function renderMetrics() {
  const m = currentResult.metrics;
  const items = [
    {
      label: '真目标达成',
      val: m.goalReached ? `是 (t=${m.goalConsensusTick})` : '否',
      cls: m.goalReached ? 'good' : 'bad',
    },
    {
      label: '曾陷入伪共识',
      val: m.falseConsensusReached
        ? m.falseConsensusCorrected
          ? `是→已纠偏 (t=${m.falseConsensusTick})`
          : `是→未解除 (t=${m.falseConsensusTick})`
        : '否',
      cls: m.falseConsensusReached
        ? m.falseConsensusCorrected
          ? 'warn'
          : 'bad'
        : 'good',
    },
    { label: '分支多样性', val: m.avgBranchDiversity.toFixed(2), cls: '' },
    { label: '信任基尼系数', val: m.trustGini.toFixed(3), cls: '' },
    { label: '涌现高信任节点', val: `U${m.emergentLeaderId} (${m.emergentLeaderTrust})`, cls: '' },
    { label: '总消息数', val: String(m.messagesSent), cls: '' },
    { label: '质疑 / 撤销', val: `${m.challengesSent} / ${m.revocations}`, cls: '' },
  ];

  el.metrics.innerHTML = items
    .map(
      (i) =>
        `<div class="metric-card"><div class="metric-label">${i.label}</div><div class="metric-val ${i.cls}">${i.val}</div></div>`,
    )
    .join('');
}

function formatEventText(ev) {
  switch (ev.type) {
    case 'discover':
      return { text: `U${ev.unitId} 发现线索 ${ev.ideaId}`, cls: '' };
    case 'derive':
      return {
        text: `U${ev.unitId} 组合推导 ${ev.ideaId} ← (${ev.via.join(' + ')})`,
        cls: ev.ideaId === 'GOAL' ? 'ev-goal' : '',
      };
    case 'propose':
      return {
        text: `U${ev.speakerId} 提出 ${ev.ideaId} → [${ev.targets.join(',')}]`,
        cls: ev.ideaId === 'GOAL' ? 'ev-goal' : '',
      };
    case 'support':
      return {
        text: `U${ev.speakerId} 支持 ${ev.ideaId} → [${ev.targets.join(',')}]`,
        cls: ev.ideaId === 'GOAL' ? 'ev-goal' : '',
      };
    case 'challenge':
      return {
        text: `U${ev.speakerId} ${ev.immediate ? '即时打断并质疑' : '质疑'} ${ev.ideaId} → [${ev.targets.join(',')}]`,
        cls: 'ev-challenge',
      };
    case 'bb_consensus':
      return {
        text: `黑板共识 +${ev.ideaId} (赞同=${ev.endorsements}, 质疑=${ev.challenges})`,
        cls: ev.ideaId === 'GOAL' ? 'ev-goal' : '',
      };
    case 'bb_revoke':
      return {
        text: `黑板撤销 -${ev.ideaId} (赞同=${ev.endorsements}, 质疑=${ev.challenges})`,
        cls: 'ev-revoke',
      };
    default:
      return null;
  }
}

function renderEventLog(snap) {
  el.log.innerHTML = '';
  const visible = snap.events.map(formatEventText).filter(Boolean);
  if (visible.length === 0) {
    el.log.innerHTML = '<div class="ev-row">本时间步无显著发言或推导事件。</div>';
    return;
  }
  for (const item of visible) {
    const div = document.createElement('div');
    div.className = `ev-row ${item.cls}`;
    div.textContent = `[t=${String(snap.tick).padStart(2, '0')}] ${item.text}`;
    el.log.appendChild(div);
  }
}

function renderSnapshot(idx) {
  const snap = currentResult.trace[idx];
  el.slider.value = String(idx);
  el.tickLabel.textContent = `t = ${snap.tick} / ${currentResult.config.ticks}`;
  el.phaseBadge.textContent = snap.discussing ? 'TALK' : 'SOLO';
  el.phaseBadge.className = `badge ${snap.discussing ? 'badge-talk' : 'badge-solo'}`;
  renderNetwork(snap);
  renderProblemGraph(snap);
  renderBlackboard(snap);
  renderMetrics();
  renderEventLog(snap);
}

function runBatchCompare() {
  const baseCfg = readConfig();
  const trials = 30;
  const rows = [
    { label: '当前配置 (Current)', cfg: { ...baseCfg }, isCurrent: true },
    {
      label: '基线：孤立思考 (isolated)',
      cfg: { ...baseCfg, topology: 'isolated', blackboardMode: 'off' },
    },
    {
      label: '基线：全互通 + 仅共识 (易锁定)',
      cfg: {
        ...baseCfg,
        topology: 'all_to_all',
        speakingOrder: 'free_competition',
        interruptPolicy: 'wait_turn',
        blackboardMode: 'consensus_only',
      },
    },
    {
      label: '基线：分组桥接 + 结构化黑板',
      cfg: {
        ...baseCfg,
        topology: 'groups_bridge',
        speakingOrder: 'novelty_priority',
        interruptPolicy: 'immediate_interrupt',
        blackboardMode: 'structured',
      },
    },
  ];

  const htmlRows = rows
    .map((row) => {
      let goals = 0;
      let falseHit = 0;
      let falseEnd = 0;
      let divSum = 0;
      let msgSum = 0;
      let revSum = 0;
      const goalTicks = [];
      for (let i = 0; i < trials; i += 1) {
        const res = runSimulation({
          ...row.cfg,
          seed: baseCfg.seed + i,
          recordTrace: false,
        });
        const m = res.metrics;
        if (m.goalReached) {
          goals += 1;
          goalTicks.push(m.goalConsensusTick);
        }
        if (m.falseConsensusReached) falseHit += 1;
        if (m.falseConsensusActiveAtEnd) falseEnd += 1;
        divSum += m.avgBranchDiversity;
        msgSum += m.messagesSent;
        revSum += m.revocations;
      }
      goalTicks.sort((a, b) => a - b);
      const med = goalTicks.length ? goalTicks[Math.floor(goalTicks.length / 2)] : '-';
      return `<tr class="${row.isCurrent ? 'current-row' : ''}">
        <td>${row.label}</td>
        <td>${((goals / trials) * 100).toFixed(1)}%</td>
        <td>${med}</td>
        <td>${((falseHit / trials) * 100).toFixed(1)}%</td>
        <td>${((falseEnd / trials) * 100).toFixed(1)}%</td>
        <td>${(divSum / trials).toFixed(2)}</td>
        <td>${(msgSum / trials).toFixed(0)}</td>
        <td>${(revSum / trials).toFixed(2)}</td>
      </tr>`;
    })
    .join('');

  el.batchResults.innerHTML = `<table class="batch-table">
    <thead>
      <tr>
        <th>策略</th>
        <th>达成率</th>
        <th>中位步数</th>
        <th>伪共识率</th>
        <th>终局伪共识</th>
        <th>多样性</th>
        <th>平均消息</th>
        <th>撤销数</th>
      </tr>
    </thead>
    <tbody>${htmlRows}</tbody>
  </table>`;

  el.modal.classList.remove('hidden');
}

// Event bindings
el.btnPlay.addEventListener('click', () => (timer ? stopPlayback() : startPlayback()));
el.btnStep.addEventListener('click', () => {
  stopPlayback();
  if (currentIdx < currentResult.trace.length - 1) {
    currentIdx += 1;
    renderSnapshot(currentIdx);
  }
});
el.btnReset.addEventListener('click', recomputeAndReset);
el.slider.addEventListener('input', () => {
  stopPlayback();
  currentIdx = Number(el.slider.value);
  renderSnapshot(currentIdx);
});
el.speed.addEventListener('input', () => {
  if (timer) {
    stopPlayback();
    startPlayback();
  }
});
el.btnBatch.addEventListener('click', runBatchCompare);
el.btnCloseModal.addEventListener('click', () => el.modal.classList.add('hidden'));
el.modal.addEventListener('click', (evt) => {
  if (evt.target === el.modal) el.modal.classList.add('hidden');
});

for (const ctrl of [
  el.problem,
  el.topology,
  el.rhythm,
  el.speaking,
  el.interrupt,
  el.blackboard,
  el.memory,
  el.seed,
]) {
  ctrl.addEventListener('change', recomputeAndReset);
}

recomputeAndReset();
