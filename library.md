# Library | Adam Nguyen

Books, references, and papers kept near the desk, organized by how they show up in debugging and systems work. Curated starter shelf; `↻` marks formative desk staples I return to most often.

## Desk References

- ***Designing Data-Intensive Applications*** ↻, Martin Kleppmann (2017) `(ch. 9, pp. 342-348)`
  Storage engines, replication invariants, and cache consistency trade-offs behind cluster tooling and write-through caches.
- ***Reinforcement Learning: An Introduction*** ↻, Richard S. Sutton and Andrew G. Barto (2nd ed.) `(ch. 13, pp. 321-334)`
  First-principles grounding for policy gradients, baseline variance reduction, and reward design in verifiable RL environments.
- ***The Visual Display of Quantitative Information*** ↻, Edward R. Tufte (2nd ed.) `(ch. 4, pp. 91-105)`
  Data-ink restraint, tabular clarity, and Pareto graphics that reveal calibration failures summary tables hide.
- ***Modal GPU Glossary***, Modal `(device hardware, memory hierarchy)` (https://modal.com/gpu-glossary)
  Concise reference for streaming multiprocessors, HBM bandwidth, and occupancy ceilings when profiling H100 training and serving runs.
- ***Operating Systems: Three Easy Pieces***, Remzi H. Arpaci-Dusseau and Andrea C. Arpaci-Dusseau `(ch. 18-22, paging)`
  Virtual memory paging and scheduling mental models that transfer straight to KV-cache allocation and shared Slurm queues.

## Papers That Changed How I Debug

- ***Efficient Memory Management for LLM Serving with PagedAttention*** ↻, Kwon et al. (SOSP 2023) `(§4.2, p. 6)`
  Taught me to inspect KV-cache block fragmentation first when tuning vLLM concurrency on AWS p5 H100s; applied in the Amazon Nova AI Challenge (`projects.md`) and `notes/vllm-eval-determinism-til.md`.
- ***A Recipe for Training Neural Networks*** ↻, Andrej Karpathy (2019) `(steps 1-3, data and baselines)` (https://karpathy.github.io/2019/04/25/recipe/)
  Made freezing baselines and reading raw failure transcripts mandatory before changing prompts or harnesses in Curation-Bench (`projects.md`) and `notes/eval-forensics.md`.
- ***Defeating Nondeterminism in LLM Inference***, Horace He, Thinking Machines (2025) `(batch invariance, reduction order)` (https://thinkingmachines.ai/blog/defeating-nondeterminism-in-llm-inference/)
  Changed how I separate batch-size floating-point drift from real model regressions whenever async serving speeds up an eval sweep; see `notes/vllm-eval-determinism-til.md`.
- ***Demystifying Evals for AI Agents and Quantifying Infrastructure Noise***, Anthropic Engineering (2025) `(pass@k vs pass^k, infra variance)` (https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents)
  Pushed PageGround (`projects.md`) and `notes/eval-forensics.md` to pair single-run accuracy with `pass@1` vs. `pass^k`, Wilson CIs, and paired bootstrap checks.
- ***Your AI Product Needs Evals (Evals FAQ)***, Hamel Husain (2024) `(error analysis before judges)` (https://hamel.dev/blog/posts/evals-faq/)
  Reinforced blind passage grading and deterministic quote-shingle verification over uncalibrated LLM judges in omni-rag and `notes/pageground-citations.md`.

## Antilibrary and Active Queue

Borrowed from Umberto Eco's antilibrary: works kept on the shelf because they mark questions I still want to understand properly.

- ***The Structure of Scientific Revolutions***, Thomas S. Kuhn (1962) `(ch. 6, pp. 52-65)`
  How accumulated empirical anomalies force a field to revise what it accepts as a benchmark or experimental proof.
- ***Direct Preference Optimization: Your LM is Secretly a Reward Model***, Rafailov et al. (NeurIPS 2023) `(§4, eq. 7, p. 5)`
  Re-reading the implicit reward derivation alongside decoupled multi-channel GDPO objectives for retrieval RL.
- ***DeepSeek-R1: Incentivizing Reasoning Capability in LLMs via RL***, DeepSeek-AI (2025) `(§2.2, p. 5)`
  Studying how group-relative outcome rewards behave when paired strictly with deterministic verifiers.
- ***SWE-bench: Can Language Models Resolve Real-World GitHub Issues?***, Jimenez et al. (ICLR 2024) `(§3, pp. 4-6)`
  Re-reading alongside execution-verified coding harness critiques and container isolation audits.

---

Keeping chapter and page coordinates beside every reference reflects the same provenance habit behind [PageGround](https://github.com/adamtrnguyen/pageground), where claims resolve to exact `(document_id, pdf_page)` spans.
