# DiscussingRoom Model — Blueprint

> **English** | [简体中文原始手稿 (Blueprint.zh-CN.md)](./Blueprint.zh-CN.md)

## Premise

Imagine a group of people seated in a discussing room working toward a shared goal. Each participant has bounded memory and a distinct stream of ideas. A single remark can push another participant further along an existing line of reasoning, trigger a rebuttal, or connect two previously unrelated thoughts. Over time, the group may arrive at approaches that no single participant initially conceived.

If we hold each individual's ability constant and change only **who can hear whom**, **when people speak**, and **what gets remembered**, where does the discussion go?

Taking this abstraction one step further, we generalize people into **Discussion Units** and progressively reduce the capability of each unit. The goal is to understand how individual capability, inter-unit connectivity, and shared collective memory jointly determine what the system as a whole can accomplish.

---

## 1. The Discussion Unit

Each Discussion Unit acts solely on the information it receives. It maintains its own memory and judgment while remaining open to influence from neighboring units.

1. **Memory** — Retains a finite number of recent utterances or a bounded capacity of items. As new information arrives, older entries may decay or be retained through repeated reuse.
2. **Association** — Generates candidate ideas probabilistically from prior knowledge and current memory. It may deepen an existing thread or jump to a distant direction. When several cues co-occur in memory, an otherwise hard-to-reach idea can become markedly easier to generate.
3. **Speaking** — Selects a subset of generated ideas to express. **Thinking**, **expressing**, and **being heard** are treated as three distinct stages.
4. **Local Exchange** — Exchanges messages with adjacent units. "Adjacent" is defined by the connection graph; multiple local conversations may proceed concurrently.
5. **Judgment & Interruption** — Responds to incoming ideas by supporting, challenging, or suspending judgment. Strong conflict with a unit's current belief can create pressure to interrupt.
6. **Persuasion & Trust** — Interaction can update a unit's confidence in an idea as well as its future trust in the speaker. Leadership may be assigned by explicit rule or emerge gradually from interaction.

These attributes may vary across units. Even when all units follow identical behavioral rules, role differentiation can emerge from differences in structural position and information exposure.

---

## 2. Discussion Rules & Coordination Policies

Unit attributes govern what a unit *wants* and *can* do; room rules govern the conditions under which it is *allowed* to act. Whether an urge to interrupt immediately captures the floor depends on both layers.

| Tunable Mechanism | Candidate Policies |
|---|---|
| **Connectivity / Topology** | All-to-all, nearest neighbors only, clustered sub-groups, routed through a hub, or dynamically rewired links |
| **Speaking Order** | Turn-taking, open contention, designated moderator, or priority ranked by novelty |
| **Message Content** | Length limits, topic constraints, justification requirements, or permitted temporary digressions |
| **Interruption & Dissent** | Immediate interjection, wait for turn completion, or batched conflict resolution |
| **Communication Rhythm** | Continuous exchange, intermittent exchange, or alternating independent thinking and group discussion |
| **Influence Allocation** | Equal weighting, designated leader, or trust adjusted by past performance and topic relevance |

These policies may remain fixed or adapt to the state of the discussion. Tighter communication lets clues converge faster, but can also cause participants to abandon independent trajectories prematurely. Effective discussion depends both on how fast information propagates and on how many distinct lines of thought the group preserves.

---

## 3. Shared Blackboard & Verification

The **Shared Blackboard** acts as the room's external collective memory. It allows an idea to outlive any single unit's short-term working memory so that an intermediate conclusion written by one unit can be picked up by another much later.

Its baseline role is recording current consensus together with its supporting justification. It can also reserve dedicated space for open hypotheses and dissenting objections. Who may write, which entries take priority, and when entries may be revised or revoked are all tunable policies.

Verification can remain distributed inside individual units:
- When logical structure is explicit, units can check derivations, search for counterexamples, and flag contradictions.
- When judgment is harder to specify explicitly, verification can be modeled probabilistically via rates of catching errors, falsely rejecting valid ideas, filtering irrelevant noise, or overlooking key cues. These rates can evolve as memory and knowledge change.

Critically, three properties must be represented **separately**:
1. **Validity** — whether an idea is actually true or sound;
2. **Relevance** — whether it matters to the current goal;
3. **Group acceptance** — whether the group currently endorses it.

A cue that looks irrelevant now may turn out to be decisive later, while a widely accepted conclusion may rest on a shared false premise. Any consensus must remain **revocable**.

---

## 4. Dual-Graph Formalism

From the complementary perspectives of participants and ideas, a single discussion induces two coupled graphs.

- **Discussion Network** — Models how information flows among units. Nodes are Discussion Units; edges represent who can transmit information to whom. Edges may carry direction and weight to reflect propagation direction and influence strength.
- **ProblemGraph** — Models where reasoning begins, which ideas it traverses, and how it approaches the goal. Nodes are ideas, judgments, or intermediate conclusions; edges represent association, derivation, refutation, and revision. When multiple ideas jointly enable a new idea, they are recorded as a joint synthesis interaction.

The original intuition of **outer** versus **deep** layers reflects conditional reachability: outer ideas occur readily on their own, while certain deep ideas become substantially more probable only after prerequisite cues have been discovered, combined, or verified. Cross-branch inspiration can also let reasoning leap across seemingly mandatory intermediate layers.

Some goals require multiple conditions to hold simultaneously (conjunctive synthesis); others allow alternative paths to substitute for one another. Reasoning trajectories may branch, converge, backtrack, or jump across branches. The ProblemGraph need not be predefined: it can grow incrementally during a discussion, or be reconstructed post hoc from speech and derivation logs to capture the region actually explored.

The two graphs are linked by space and time: **the Discussion Network governs which signals can meet across units, while individual memory and the Shared Blackboard govern which signals can meet across time.** A single encounter can shift the probability of subsequent ideas and redirect the entire trajectory.

```mermaid
flowchart LR
  subgraph DN["Discussion Network (Units & Channels)"]
    direction TB
    U1["Unit A"] -->|"directed, weighted"| U2["Unit B"]
    U2 --> U3["Unit C"]
    U3 --> U1
    BB["Shared Blackboard<br/>(Consensus / Open / Dissent)"]
    U1 -.->|"read / write / revoke"| BB
    U2 -.-> BB
    U3 -.-> BB
  end

  subgraph PG["ProblemGraph (Ideas & Reasoning)"]
    direction TB
    O1["Outer Cue 1"] --> SYN["Joint Synthesis"]
    O2["Outer Cue 2"] --> SYN
    O1 --> TRP["Plausible Trap<br/>(False Consensus Risk)"]
    SYN --> GOAL["Deep Goal"]
    TRP -.->|"refute & revoke"| SYN
  end

  DN -->|"controls who meets what & when"| PG
  PG -->|"verification & feedback shift trust/links"| DN
```

---

## 5. From People to Simple Units

A Discussion Unit is a scale-invariant abstraction that can instantiate systems across multiple capability tiers:

| Instantiation of a Discussion Unit | Retained Core Capabilities |
|---|---|
| **Human or Full-Reasoning Agent** | Semantic understanding, hypothesis generation, refutation, persuasion, and collaboration |
| **Small Model or Specialized Agent** | Local information processing and a restricted set of judgments or transformations |
| **Stochastic Unit or Finite-State Machine** | State updates and signal emission driven by current state, incoming messages, and rules/probabilities |
| **Simplified Neuron** | Receiving inputs, accumulating activation, firing, and modulating adjacent units |

At the neuron level, a single idea may correspond to the joint activity of many units. Signal transmission becomes the most basic form of communication, and synaptic weight changes correspond to shifts in influence. Memory may reside in persistent activity, connection weights, or external storage. Whether concepts such as "speaking," "persuasion," and "consensus" still have meaningful analogues must be judged empirically from collective behavior.

From this framework, research proceeds along three directions:

- **Organization** — Hold individual capability fixed and study how topology, communication rhythm, and memory policies affect exploration, error correction, and convergence.
- **Collective Capability** — Progressively degrade unit memory and reasoning to distinguish which capabilities can be carried across interacting units and which still depend on individual judgment.
- **Self-Organization** — Allow connections, trust, and interaction rules to adapt under feedback, testing whether specialization, leadership, and shared memory emerge without pre-assigned roles.

Running through all three directions is a single unifying question:

> **When each unit can observe only a slice, remember only a slice, and process only a slice, what forms of organization enable the whole to accomplish thinking that no single unit can perform alone?**
