# Keeping uv Environments Clean Across Ray-over-Slurm Workers

*Starter note; kind: Lab TIL; cluster: Virginia Tech ARC (Slurm + Ray); env: shared uv; status: draft template*

## Separate the cluster plane from the project lockfile

When 10 students share 12 local lab GPUs while Virginia Tech’s ARC cluster sits underused, throughput usually stalls on queue friction and broken Python environments rather than raw GPU count.[^1] While building [Slurp](/projects/#slurp) and scaling multi-GPU agent sweeps for [*Curation-Bench*](https://aclanthology.org/2026.emnlp-main.815/), the highest-leverage invariant was keeping the Ray worker `uv` environment strictly separate from each research repository’s own `uv` lockfile.

Ray’s head and worker daemons only need a minimal, stable runtime to join the cluster and track node heartbeats. Each submitted task then resolves its own project environment independently, while a lightweight Textual TUI exposes Slurm queue state and node demand so freed GPUs can be claimed opportunistically.[^2] That single separation helped scale fine-tuning experiments from roughly one manual run to 30 to 90+ SFT trials per lab meeting, grounded in the same isolation mindset described in [*Designing Data-Intensive Applications*](/library/#shelf-desk).

## What failed first

Launching Ray workers directly from a research project’s active virtual environment broke the moment a labmate upgraded a PyTorch, Transformers, or protobuf pin on one branch: worker nodes either failed to join the head node with serialization mismatches or blocked unrelated runs waiting on the same shared filesystem. Pinning the Ray control plane to its own minimal `uv` environment eliminated those cross-branch worker crashes.

[^1]: Built into Slurp, our internal Slurm queue TUI and Ray-over-Slurm execution layer shared with labmates.
[^2]: Assigning one GPU per agent task inside Ray kept sweeps predictable up to 241 concurrent Ray tasks across 27 GPUs.
