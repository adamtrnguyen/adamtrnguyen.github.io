# Notes | Adam Nguyen

Lab notebook covering evaluation forensics, provenance-grounded retrieval, and distributed systems tooling. Sample starter entries framed around verified papers and systems; Atom feed at `/feed.xml`.

## Deep Dives

- **Nov 2026** — [Why Benchmark Deltas Lie: Scorer Bugs vs. Model Gains](/notes/eval-forensics.md)
  Deep Dive on locking down frozen harnesses, deterministic verifiers, and corpus leakage checks across Curation-Bench, Retracing the Past, and PageGround.
- **Oct 2026** — [Page-Grounded Retrieval Over Technical Textbooks](/notes/pageground-citations.md)
  Deep Dive on keeping physical PDF page coordinates intact across hybrid retrieval, cross-encoder reranking, and tiered write-through RL in PageGround.

## Lab TILs

- **Sep 2026** — [Keeping uv Environments Clean Across Ray-over-Slurm Workers](/notes/ray-over-slurm-uv-til.md)
  Lab TIL on separating a shared cluster worker uv environment from per-project research lockfiles when scaling multi-GPU agent sweeps on ARC.
- **Aug 2026** — [Sanity-Checking vLLM Batching and Seed Drift on H100 Evals](/notes/vllm-eval-determinism-til.md)
  Lab TIL on separating batch-size variance from real checkpoint gains across AWS p5 H100 vLLM serving and FSDP SFT/DPO pipelines.
