/**
 * Self-contained offline 7-node e-card evolution fixture for `swarm:demo` and tests.
 * Generates genuine, visually distinct standalone HTML interactive e-cards so
 * the user can open `baseline_solo.html` and `evolved_winner.html` side by side.
 */

import { MockScriptedProvider } from './adapters/mockProvider.js';
import { ModelRouter } from './adapters/router.js';

export const BASELINE_SOLO_HTML = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <title>生日快乐</title>
  <style>
    body {
      margin: 0;
      font-family: sans-serif;
      background: linear-gradient(135deg, #667eea, #764ba2);
      color: #fff;
      text-align: center;
      padding: 60px 20px;
    }
    .card {
      max-width: 480px;
      margin: 0 auto;
      padding: 32px;
      background: rgba(255,255,255,0.15);
      border-radius: 16px;
    }
  </style>
</head>
<body>
  <div class="card">
    <h1>生日快乐</h1>
    <p>祝你天天开心，万事如意！</p>
  </div>
</body>
</html>`;

const BROKEN_JS_HTML = `<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8" /><title>Broken</title></head>
<body>
  <h1>贺卡草稿</h1>
  <p>测试错误分支被自动淘汰</p>
  <script>
    const confetti = [1, 2, ;
  </script>
</body>
</html>`;

const PAPER_CUT_R1_HTML = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>冬日纸雕贺卡</title>
  <style>
    :root { --bg: #fdf6ec; --ink: #2b2118; --gold: #c98a2e; }
    body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: linear-gradient(180deg, #f8efe2, #eddcc6); font-family: Georgia, serif; color: var(--ink); }
    .card { padding: 36px; border-radius: 20px; background: var(--bg); box-shadow: 0 20px 50px rgba(43,33,24,0.15); max-width: 520px; width: 90%; }
    h1 { letter-spacing: 0.08em; }
  </style>
</head>
<body>
  <div class="card">
    <svg viewBox="0 0 120 40" width="120" height="40" aria-hidden="true"><circle cx="60" cy="20" r="14" fill="#c98a2e" opacity="0.25"/></svg>
    <h1>岁末暖意</h1>
    <p>愿你新的一年像清晨的光一样温和而坚定。</p>
    <footer>—— 来自远方的祝福</footer>
  </div>
</body>
</html>`;

const ENVELOPE_R1_HTML = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>火漆信封贺卡</title>
  <style>
    body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center; background: #1e2230; color: #f4efe6; font-family: system-ui, sans-serif; }
    .env { padding: 28px; border-radius: 16px; background: #2c3144; transition: transform 0.3s ease; }
    button { padding: 10px 20px; border: none; border-radius: 999px; background: #b53d3d; color: #fff; cursor: pointer; }
  </style>
</head>
<body>
  <div class="env">
    <h1>轻启信封</h1>
    <p id="msg" style="display:none">愿你所求皆如愿，所行化坦途。</p>
    <button id="openBtn">拆开火漆</button>
    <footer>—— 敬启</footer>
  </div>
  <script>
    document.getElementById('openBtn').addEventListener('click', () => {
      document.getElementById('msg').style.display = 'block';
    });
  </script>
</body>
</html>`;

const HYBRID_WINNER_HTML = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>光影纸雕 · 火漆信笺</title>
  <style>
    :root {
      --bg-top: #1a2130;
      --bg-bot: #2f2428;
      --paper: #fbf5ea;
      --ink: #2b2019;
      --muted: #6c5a4c;
      --gold: #c98f3a;
      --wax: #a63434;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      display: grid;
      place-items: center;
      padding: clamp(16px, 4vw, 40px);
      background:
        radial-gradient(circle at 20% 20%, rgba(201,143,58,0.22), transparent 45%),
        radial-gradient(circle at 80% 80%, rgba(166,52,52,0.2), transparent 45%),
        linear-gradient(160deg, var(--bg-top), var(--bg-bot));
      font-family: "Noto Serif SC", "Songti SC", Georgia, serif;
      color: var(--ink);
      overflow-x: hidden;
    }
    .particles {
      position: fixed;
      inset: 0;
      pointer-events: none;
      z-index: 0;
    }
    .stage {
      position: relative;
      z-index: 1;
      width: min(94vw, 620px);
      perspective: 1200px;
    }
    .envelope {
      position: relative;
      background: linear-gradient(180deg, #f3e8d6, #e7d5b9);
      border-radius: 22px;
      padding: clamp(24px, 5vw, 44px);
      box-shadow: 0 32px 80px rgba(0,0,0,0.45), inset 0 1px 0 rgba(255,255,255,0.7);
      border: 1px solid rgba(201,143,58,0.35);
      transition: transform 0.6s cubic-bezier(.22,1,.36,1), box-shadow 0.6s ease;
    }
    .envelope.opened {
      transform: translateY(-6px);
      box-shadow: 0 40px 96px rgba(0,0,0,0.52);
    }
    .seal-wrap {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 14px;
      text-align: center;
      transition: opacity 0.45s ease, transform 0.45s ease;
    }
    .envelope.opened .seal-wrap {
      opacity: 0;
      transform: scale(0.92);
      pointer-events: none;
      position: absolute;
      inset: 0;
      justify-content: center;
    }
    .seal-btn {
      width: 92px;
      height: 92px;
      border-radius: 50%;
      border: none;
      cursor: pointer;
      color: #fdf6e8;
      font-size: 16px;
      letter-spacing: 0.14em;
      background: radial-gradient(circle at 30% 30%, #cf5252, var(--wax) 68%, #6d1f1f);
      box-shadow: 0 12px 28px rgba(109,31,31,0.48), inset 0 2px 5px rgba(255,255,255,0.28);
      animation: pulse 2.6s ease-in-out infinite;
      transition: transform 0.25s ease;
    }
    .seal-btn:hover { transform: scale(1.07); }
    @keyframes pulse {
      0%, 100% { box-shadow: 0 12px 28px rgba(109,31,31,0.45), 0 0 0 0 rgba(201,143,58,0.35); }
      50% { box-shadow: 0 16px 34px rgba(109,31,31,0.55), 0 0 0 14px rgba(201,143,58,0); }
    }
    .letter {
      opacity: 0;
      transform: translateY(18px) scale(0.98);
      max-height: 0;
      overflow: hidden;
      background: var(--paper);
      border-radius: 16px;
      transition: opacity 0.7s ease, transform 0.7s cubic-bezier(.22,1,.36,1), max-height 0.7s ease, padding 0.5s ease;
    }
    .envelope.opened .letter {
      opacity: 1;
      transform: translateY(0) scale(1);
      max-height: 680px;
      padding: clamp(22px, 4.5vw, 38px);
      box-shadow: inset 0 0 0 1px rgba(201,143,58,0.28), 0 10px 26px rgba(43,32,25,0.08);
    }
    .art {
      display: block;
      margin: 0 auto 14px;
      width: min(100%, 240px);
      height: auto;
      filter: drop-shadow(0 6px 12px rgba(201,143,58,0.22));
      animation: float 5s ease-in-out infinite;
    }
    @keyframes float {
      0%, 100% { transform: translateY(0); }
      50% { transform: translateY(-6px); }
    }
    h1 {
      margin: 0 0 12px;
      text-align: center;
      font-size: clamp(1.5rem, 3.8vw, 2.2rem);
      letter-spacing: 0.12em;
      color: var(--ink);
    }
    p {
      margin: 0 0 16px;
      line-height: 1.9;
      font-size: clamp(0.96rem, 2.1vw, 1.08rem);
      color: #46372c;
      text-align: center;
    }
    .actions {
      display: flex;
      justify-content: center;
      gap: 12px;
      margin-top: 18px;
      flex-wrap: wrap;
    }
    .pill {
      padding: 8px 18px;
      border-radius: 999px;
      border: 1px solid rgba(201,143,58,0.55);
      background: transparent;
      color: var(--ink);
      cursor: pointer;
      transition: background 0.25s ease, color 0.25s ease;
    }
    .pill:hover { background: var(--gold); color: #fff; }
    footer {
      margin-top: 22px;
      text-align: right;
      color: var(--muted);
      font-size: 0.92rem;
      letter-spacing: 0.08em;
    }
    @media (prefers-reduced-motion: reduce) {
      .seal-btn, .art { animation: none; }
      .envelope, .letter { transition: none; }
    }
    @media (max-width: 480px) {
      .envelope { border-radius: 16px; }
      footer { text-align: center; }
    }
  </style>
</head>
<body>
  <canvas class="particles" id="sky" aria-hidden="true"></canvas>
  <main class="stage">
    <section class="envelope" id="envelope" aria-label="交互式电子贺卡">
      <div class="seal-wrap">
        <p style="margin:0;color:#6c5a4c;letter-spacing:0.1em">一封来自心意的纸雕信笺</p>
        <button class="seal-btn" id="openBtn" aria-label="点击启封火漆贺卡">启封</button>
      </div>
      <article class="letter">
        <svg class="art" viewBox="0 0 240 110" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="金色弯月与纸雕云纹">
          <defs>
            <linearGradient id="moonGrad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stop-color="#f6d58e"/>
              <stop offset="100%" stop-color="#c98f3a"/>
            </linearGradient>
          </defs>
          <circle cx="120" cy="48" r="30" fill="url(#moonGrad)" opacity="0.92"/>
          <circle cx="132" cy="40" r="24" fill="#fbf5ea"/>
          <path d="M25 84 Q65 62 110 80 T215 78 L215 98 L25 98 Z" fill="#efe2cc"/>
          <path d="M18 92 Q80 72 135 88 T222 86 L222 104 L18 104 Z" fill="#e4cfa9" opacity="0.85"/>
          <circle cx="62" cy="28" r="2.2" fill="#c98f3a"/>
          <circle cx="182" cy="30" r="1.8" fill="#c98f3a"/>
          <circle cx="166" cy="18" r="1.4" fill="#c98f3a"/>
        </svg>
        <h1>愿你长明如月</h1>
        <p>愿往后的每一个清晨都带着温热的光，每一个普通日子里，都有值得停下来微笑的小确幸。所行皆坦途，所遇皆温暖。</p>
        <div class="actions">
          <button class="pill" id="sparkBtn">洒下金箔星光</button>
          <button class="pill" id="closeBtn">合上信笺</button>
        </div>
        <footer>—— 珍重致礼</footer>
      </article>
    </section>
  </main>
  <script>
    const env = document.getElementById('envelope');
    const canvas = document.getElementById('sky');
    const ctx = canvas.getContext('2d');
    const particles = [];

    function resize() {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    }
    window.addEventListener('resize', resize);
    resize();

    function spawnBurst(count) {
      for (let i = 0; i < count; i += 1) {
        particles.push({
          x: canvas.width * (0.25 + Math.random() * 0.5),
          y: canvas.height * 0.45,
          vx: (Math.random() - 0.5) * 4.2,
          vy: -1.5 - Math.random() * 3.8,
          r: 1.5 + Math.random() * 2.8,
          life: 1,
        });
      }
    }

    function tick() {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (let i = particles.length - 1; i >= 0; i -= 1) {
        const p = particles[i];
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.06;
        p.life -= 0.012;
        if (p.life <= 0) {
          particles.splice(i, 1);
          continue;
        }
        ctx.fillStyle = 'rgba(246, 213, 142, ' + p.life.toFixed(2) + ')';
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
      requestAnimationFrame(tick);
    }
    tick();

    document.getElementById('openBtn').addEventListener('click', () => {
      env.classList.add('opened');
      spawnBurst(48);
    });
    document.getElementById('sparkBtn').addEventListener('click', () => spawnBurst(36));
    document.getElementById('closeBtn').addEventListener('click', () => env.classList.remove('opened'));
  </script>
</body>
</html>`;

export function buildDemoMockProvider() {
  const mock = new MockScriptedProvider({
    name: 'demo_pool_mock',
    handler: (req) => {
      if (req.round === 1) {
        const idx = Number((req.role.match(/\d+/) || [1])[0]);
        if (idx === 3) {
          // One broken branch to prove environment revocation + retire works
          return JSON.stringify({
            move: 'sprout',
            title: 'Broken confetti sketch',
            style: 'broken_draft',
            summary: 'Attempted dynamic confetti but left invalid JS syntax.',
            html: BROKEN_JS_HTML,
          });
        }
        if (idx === 1 || idx === 4 || idx === 6) {
          return JSON.stringify({
            move: 'sprout',
            title: `Paper-cut Warm Light (${req.role})`,
            style: `paper_cut_${idx}`,
            summary: 'Warm cream paper-cut layered lighting aesthetic with subtle SVG moon motif.',
            html: PAPER_CUT_R1_HTML,
          });
        }
        if (idx === 2 || idx === 5) {
          return JSON.stringify({
            move: 'sprout',
            title: `Wax-Seal Envelope (${req.role})`,
            style: `wax_envelope_${idx}`,
            summary: 'Tactile wax-seal envelope interaction that reveals the hidden greeting letter.',
            html: ENVELOPE_R1_HTML,
          });
        }
        return JSON.stringify({
          move: 'sprout',
          title: `Minimal Gradient Card (${req.role})`,
          style: 'solo_gradient',
          summary: 'Plain centered gradient greeting card baseline.',
          html: BASELINE_SOLO_HTML,
        });
      }

      // Round 2+: crossover combines paper-cut lighting + wax-seal interaction + starlight particles
      if (req.tier === 'mid' || req.tier === 'strong' || /node_1|node_2|node_4|node_5/.test(req.role)) {
        return JSON.stringify({
          move: 'crossover',
          title: '光影纸雕 · 火漆信笺（演化融合版）',
          style: 'paper_cut_wax_hybrid',
          summary: 'Fuses layered paper-cut SVG moonlighting with wax-seal envelope reveal, gold-leaf particle bursts, and reduced-motion accessibility.',
          html: HYBRID_WINNER_HTML,
        });
      }

      return JSON.stringify({
        move: 'refine',
        title: `Refined Paper-Cut (${req.role})`,
        style: 'paper_cut_refined',
        summary: 'Refined warm paper-cut card layout.',
        html: PAPER_CUT_R1_HTML,
      });
    },
  });

  const router = new ModelRouter();
  router.registerFamily('codex', {
    eco: { provider: mock, model: 'gpt-6.2-sol', effort: 'low', weight: 1 },
    fast: { provider: mock, model: 'gpt-6.2-sol', effort: 'medium', weight: 2 },
    balanced: { provider: mock, model: 'gpt-6.2-sol', effort: 'high', weight: 4 },
    deep: { provider: mock, model: 'gpt-6.3-astra', effort: 'medium', weight: 7 },
    frontier: { provider: mock, model: 'gpt-6.3-astra', effort: 'high', weight: 12 },
  });
  router.registerFamily('claude', {
    eco: { provider: mock, model: 'claude-haiku-5-5', effort: 'low', weight: 1 },
    fast: { provider: mock, model: 'claude-sonnet-5-5', effort: 'low', weight: 2 },
    balanced: { provider: mock, model: 'claude-sonnet-5-5', effort: 'medium', weight: 4 },
    deep: { provider: mock, model: 'claude-opus-5-5', effort: 'medium', weight: 7 },
    frontier: { provider: mock, model: 'claude-opus-5-5', effort: 'high', weight: 12 },
  });
  router.registerFamily('gemini', {
    eco: { provider: mock, model: 'gemini-4-hydrogen', effort: 'low', weight: 1 },
    fast: { provider: mock, model: 'gemini-helium', effort: 'low', weight: 2 },
    balanced: { provider: mock, model: 'gemini-helium', effort: 'medium', weight: 4 },
    deep: { provider: mock, model: 'gemini-4-neon', effort: 'medium', weight: 7 },
    frontier: { provider: mock, model: 'gemini-4-carbon', effort: 'high', weight: 12 },
  });

  return { router, mock, providerFamilies: router.listFamilies() };
}
