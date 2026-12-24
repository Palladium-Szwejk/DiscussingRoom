/**
 * Runs the entire DiscussingRoom experimental suite (Exp 1-13, 15-16) and builds
 * reports/experiment_report.md and reports/实验解读.md strictly from raw logs/.
 */

import { runDeepSuite } from './runDeepExperiments.js';
import { runExp6 } from './rlTopology.js';
import { runExp7 } from './rlNeurons.js';
import { runExp8 } from './rlDynamicRoom.js';
import { runExp9 } from './rlNeuronsUnsup.js';
import { runExp10, runExp11 } from './scalingExperiments.js';
import { runExp12, runExp13 } from './realismExperiments.js';
import { runExp15 } from './noBlackboardExperiments.js';
import { runExp16 } from './rlModularNeurons.js';
import { generateReport } from './generateReport.js';
import { generateGuide } from './generateGuide.js';

const t0 = Date.now();
runDeepSuite('all');
runExp6();
runExp7();
runExp8();
runExp9();
runExp10();
runExp11();
runExp12();
runExp13();
runExp15();
runExp16();
generateReport();
generateGuide();
console.log(`\nAll experiments (1-13, 15-16), technical report, and teaching guide completed in ${((Date.now() - t0) / 1000).toFixed(1)}s.`);
