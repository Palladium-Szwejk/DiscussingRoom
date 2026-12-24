# Related Work Index

DiscussingRoom draws inspiration from — and provides small-scale controlled checks connected to — the following lines of research.

## Blackboard Systems & Cognitive Architectures
- **Hayes-Roth, B. (1985).** *A blackboard architecture for control.* Artificial Intelligence, 26(3), 251–321. (Foundational separation of shared knowledge blackboard and scheduling/control plane.)
- **Baars, B. J. (1988).** *A Cognitive Theory of Consciousness.* / **Dehaene, S., Kerszberg, M., & Changeux, J.-P. (1998).** *A neuronal model of a global workspace in effortful cognitive tasks.* PNAS. (Inspiration for the narrow-capacity `gwtCapacity=4` broadcast bottleneck tested in Exp 15a.)

## Network Topology & Modular Neural Systems
- **Watts, D. J., & Strogatz, S. H. (1998).** *Collective dynamics of 'small-world' networks.* Nature, 393, 440–442. (Connected to `small_world_clusters` in Exp 15a.)
- **Sporns, O. (2013).** *Network attributes for segregation and integration in the human brain.* Current Opinion in Neurobiology, 23(2), 162–171. (Biological context for sparse long-range bridges and thalamic hubs in Exp 16.)

## Local RL, GRPO & Dr.GRPO
- **Frémaux, N., & Gerstner, W. (2016).** *Neuromodulated spike-timing-dependent plasticity, and theory of three-factor learning rules.* Frontiers in Neural Circuits, 9, 85. (Basis for Exp 7 and Exp 16 three-factor local RL.)
- **Williams, R. J. (1992).** *Simple statistical gradient-following algorithms for connectionist reinforcement learning.* Machine Learning, 8, 229–256. (REINFORCE in Exp 6.)
- **Shao, Z., et al. (2024).** *DeepSeekMath: Pushing the limits of mathematical reasoning in open language models.* (GRPO group-normalized advantage used in Exp 8, 9, 21.)
- **Liu, Z., et al. (2025).** *Understanding R1-Zero-Like Training: A Critical Perspective.* (Dr.GRPO perspective on variance-normalization bias, directly informing the floored denominator `max(0.25, rStd)` fix in Exp 21.)

## Latent-Space Reasoning & Collaboration
- **Zou, J., Yang, L., et al. (`Gen-Verse/LatentMAS`).** *Latent Collaboration in Multi-Agent Systems.* (Directly studied and faithfully reproduced at miniature scale in Exp 19: ridge-aligned latent thoughts `W_a = (W_out^T W_out + λI)^{-1} W_out^T W_in` and layer-wise `past_key_values` handoff.)
- **Hao, S., et al. (2024).** *Training Large Language Models to Reason in a Continuous Latent Space (COCONUT).* (Single-model continuous latent reasoning reference for Exp 19's `B` baseline.)

## Emergent Communication & Multi-Agent LLMs
- **Foerster, J., et al. (2016).** *Learning to communicate with deep multi-agent reinforcement learning.* NeurIPS.
- **Lazaridou, A., & Baroni, M. (2020).** *Emergent multi-agent communication in the deep learning era.* arXiv:2006.02419. (Context for Exp 21's protocol evolution above frozen units.)
- **Du, Y., et al. (2023).** *Improving factuality and reasoning in language models through multiagent debate.* ICML 2024.
- **Wu, Q., et al. (2023).** *AutoGen: Enabling next-gen LLM applications via multi-agent conversation.* (Baselines and contrast for `src/engine/`'s compact revocable blackboard + verifier gate.)
