import test from 'node:test';
import assert from 'node:assert/strict';
import { RevocableBlackboardV2 } from '../../src/runtime/blackboard.js';

test('RevocableBlackboardV2: priority-budgeted rendering preserves [REVOKED_DO_NOT_REPEAT] under tight budget', () => {
  const bb = new RevocableBlackboardV2();
  for (let i = 0; i < 15; i += 1) {
    bb.propose({
      id: `hyp_${i}`,
      author: 'scout',
      kind: 'hypothesis',
      summary: `Very verbose hypothesis text ${i} `.repeat(20),
      round: 1,
    });
  }
  bb.propose({
    id: 'bad_fix',
    author: 'synth',
    kind: 'candidate',
    summary: 'Tried multiplying by 2 instead of dividing',
    round: 2,
  });
  bb.revoke('bad_fix', 'Unit test failed (0/1)', 'Expected 5 but got 20 in math.js:12', 'verifier', 2);

  const rendered = bb.renderBudgeted({ maxChars: 600 });
  assert.ok(rendered.includes('[REVOKED_DO_NOT_REPEAT]'));
  assert.ok(rendered.includes('bad_fix'));
  assert.ok(rendered.includes('Expected 5 but got 20'));
});

test('RevocableBlackboardV2: transitive cascade revocation across hypotheses and verified', () => {
  const bb = new RevocableBlackboardV2();
  bb.propose({ id: 'root', author: 's1', kind: 'finding', summary: 'Root premise', round: 1 });
  bb.propose({ id: 'mid', author: 's2', kind: 'claim', summary: 'Depends on root', deps: ['root'], round: 1 });
  bb.verifyPass('mid', { passed: true, hardPassed: false }, 1);
  bb.propose({ id: 'leaf', author: 's3', kind: 'candidate', summary: 'Depends on mid', deps: ['mid'], round: 2 });
  bb.propose({ id: 'unrelated', author: 's4', kind: 'finding', summary: 'Independent note', round: 1 });

  const { revokedIds } = bb.revoke('root', 'Disproved by test', 'Counterexample X', 'verifier', 2);
  assert.deepEqual(revokedIds.sort(), ['leaf', 'mid', 'root']);
  assert.equal(bb.verified.has('mid'), false);
  assert.equal(bb.hypotheses.has('leaf'), false);
  assert.equal(bb.hypotheses.has('unrelated'), true);
  assert.equal(bb.stats().totalRevocations, 3);
});

test('RevocableBlackboardV2: rejects new cards reusing revoked ID or revoked dep', () => {
  const bb = new RevocableBlackboardV2();
  bb.propose({ id: 'r1', author: 's1', summary: 'Bad claim', round: 1 });
  bb.revoke('r1', 'Wrong', 'ce', 'verifier', 1);

  const reuseId = bb.propose({ id: 'r1', author: 's2', summary: 'Retry same id', round: 2 });
  assert.equal(reuseId.accepted, false);

  const reuseDep = bb.propose({ id: 'c2', author: 's2', summary: 'Built on revoked', deps: ['r1'], round: 2 });
  assert.equal(reuseDep.accepted, false);
  assert.equal(reuseDep.badDep, 'r1');
});

test('RevocableBlackboardV2: lossless JSON snapshot round-trip and Blue-Bus artifact index', () => {
  const bb = new RevocableBlackboardV2();
  bb.registerArtifact('src/app.js', { summary: 'Main app', sizeBytes: 1234 });
  bb.propose({
    id: 'h1',
    author: 's1',
    kind: 'finding',
    summary: 'Inspect line 10',
    evidenceRefs: ['src/app.js:10'],
    artifactRefs: ['src/app.js'],
    round: 1,
  });
  bb.verifyPass('h1', { passed: true, hardPassed: true }, 2);

  const restored = RevocableBlackboardV2.fromJSON(bb.toJSON());
  assert.equal(restored.verified.get('h1')?.verificationLevel, 'hard');
  assert.equal(restored.artifacts.get('src/app.js')?.sizeBytes, 1234);
  assert.ok(restored.renderBudgeted().includes('[BLUE_BUS_REFS]'));
  assert.ok(restored.renderBudgeted().includes('src/app.js'));
});
