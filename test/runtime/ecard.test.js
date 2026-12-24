import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateECard } from '../../src/runtime/evaluators/ecardEvaluator.js';
import { BASELINE_SOLO_HTML, buildDemoMockProvider } from '../../src/runtime/demoECard.js';

test('evaluateECard: catches broken inline JS syntax and CSS brace mismatch', () => {
  const brokenJs = `<!doctype html><html><body><h1>Hi</h1><script>const x = [1, 2, ;</script></body></html>`;
  const r1 = evaluateECard(brokenJs, { useBrowser: false });
  assert.equal(r1.hardPassed, false);
  assert.equal(r1.passed, false);
  assert.ok(r1.counterexample.toLowerCase().includes('syntax error'));

  const badCss = `<!doctype html><html><head><style>body { color: red;</style></head><body><h1>Hi</h1></body></html>`;
  const r2 = evaluateECard(badCss, { useBrowser: false });
  assert.equal(r2.hardPassed, false);
  assert.ok(r2.defects.some((d) => d.includes('unclosed brace')));
});

test('evaluateECard: scores rich interactive hybrid e-card well above barebones solo template', async () => {
  const baseEval = evaluateECard(BASELINE_SOLO_HTML, { useBrowser: false });
  assert.equal(baseEval.hardPassed, true);

  const { router } = buildDemoMockProvider();
  const res = await router.call({ role: 'node_1', tier: 'mid', round: 2, prompt: 'test' });
  const parsed = JSON.parse(res.reply);
  const hybridEval = evaluateECard(parsed, { useBrowser: false });

  assert.equal(hybridEval.hardPassed, true);
  assert.equal(hybridEval.passed, true);
  assert.ok(
    hybridEval.score > baseEval.score + 0.35,
    `Expected hybrid (${hybridEval.score}) to beat solo baseline (${baseEval.score}) by >0.35`,
  );
  assert.equal(hybridEval.breakdown.motionAndInteraction >= 0.85, true);
});

test('evaluateECard: gracefully handles missing browser executable', () => {
  const res = evaluateECard(BASELINE_SOLO_HTML, {
    useBrowser: true,
    browserPath: 'Z:\\definitely-does-not-exist\\chrome.exe',
  });
  assert.equal(res.hardPassed, true);
  assert.equal(res.browserCheck.attempted, false);
});
