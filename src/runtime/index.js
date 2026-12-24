/**
 * DiscussingRoom Runtime v0.2 — Public API Surface.
 */

export { createTask, computeTaskSignature, assertNotInLogsDir } from './task.js';
export { RevocableBlackboardV2, extractJsonBlock } from './blackboard.js';
export { SharedMemoryPool, getDefaultMemoryPath } from './memoryPool.js';
export {
  RepoWorkspace,
  MemoryWorkspace,
  safeRelativePath,
  isProtectedPath,
  applyEditsToText,
} from './workspace.js';
export {
  VerifierSuite,
  SchemaGuardVerifier,
  SyntaxCheckVerifier,
  CommandVerifier,
  ConstraintCheckVerifier,
  EvidenceRefVerifier,
  extractAffectedRefs,
  splitCommandArgs,
} from './verifier.js';
export { OpenAICompatibleProvider, estimateTokens } from './adapters/openaiCompatible.js';
export { CliCommandProvider } from './adapters/cliProvider.js';
export { CallbackProvider } from './adapters/callbackProvider.js';
export { MockScriptedProvider } from './adapters/mockProvider.js';
export { ModelRouter, TIER_LADDER, DEFAULT_TIER_WEIGHTS } from './adapters/router.js';
export { RuntimeTelemetry } from './telemetry.js';
export { ScoutRunner } from './scout.js';
export {
  HeuristicProtocolController,
  AdaptiveProtocolController,
  computeEpisodeReward,
  ACTION_NAMES,
} from './controller.js';
export { DiscussingRoomRuntime } from './runtime.js';
export {
  findExecutable,
  spawnCliTool,
  discoverLocalTools,
  resolveModelCatalog,
  extractModelVersion,
  isUnsupportedModelError,
  createCodexProvider,
  createAntigravityCliProvider,
  createGeminiCliProvider,
  createClaudeCliProvider,
  createAutoRouter,
} from './discovery.js';
export { DynamicTopology } from './topology.js';
export { evaluateECard } from './evaluators/ecardEvaluator.js';
export { SelfOrganizingPool, computePoolReward, replayTrainPoolPolicy, STRUCT_ACTIONS } from './pool.js';
export {
  PEER_ACTIONS,
  PEER_FEATURE_DIM,
  extractPeerObservation,
  computeLineageCredits,
  PeerActorCritic,
  replayTrainPeerPolicy,
} from './marl.js';
