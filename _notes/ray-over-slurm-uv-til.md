---
title: "Keeping uv Environments Clean Across Ray-over-Slurm Workers"
date: 2026-09-12
kind: til
repro_stamp: "Starter note; kind: Lab TIL; cluster: Virginia Tech ARC (Slurm + Ray); env: shared uv; status: draft template"
summary: "Lab TIL on separating a shared cluster worker uv environment from per-project research lockfiles when scaling multi-GPU agent sweeps on ARC."
status: starter
---

## Separate the cluster plane from the project lockfile

When 10 students share 12 local lab GPUs while Virginia Tech’s ARC cluster sits underused, throughput usually stalls on queue friction and broken Python environments rather than raw GPU count.{% include sidenote.html num=1 text="Built into Slurp, our internal Slurm queue TUI and Ray-over-Slurm execution layer shared with labmates." %} While building {% include cite.html href="/projects/#slurp" label="Slurp" title="Slurp: Slurm TUI and Ray-over-Slurm Layer" loc="Projects, internal lab tooling" excerpt="Exposes a university Slurm cluster as one Ray cluster with a shared uv worker environment decoupled from project lockfiles." kind="System note, Projects" %} and scaling multi-GPU agent sweeps for {% include cite.html id="kang2026curation" italic=true excerpt="Scaled multi-GPU agent runs across Virginia Tech's HPC cluster with Ray, assigning one GPU per agent." %}, the highest-leverage invariant was keeping the Ray worker `uv` environment strictly separate from each research repository’s own `uv` lockfile.

Ray’s head and worker daemons only need a minimal, stable runtime to join the cluster and track node heartbeats. Each submitted task then resolves its own project environment independently, while a lightweight Textual TUI exposes Slurm queue state and node demand so freed GPUs can be claimed opportunistically.{% include sidenote.html num=2 text="Assigning one GPU per agent task inside Ray kept sweeps predictable up to 241 concurrent Ray tasks across 27 GPUs." %} That single separation helped scale fine-tuning experiments from roughly one manual run to 30 to 90+ SFT trials per lab meeting, grounded in the same isolation mindset described in {% include cite.html href="/library/#shelf-desk" label="Designing Data-Intensive Applications" italic=true title="Designing Data-Intensive Applications" loc="Library, ch. 9, pp. 342-348" excerpt="Separating control-plane coordination from worker payload state prevents cascading failures across shared nodes." kind="Book, Desk References" %}.

## What failed first

Launching Ray workers directly from a research project’s active virtual environment broke the moment a labmate upgraded a PyTorch, Transformers, or protobuf pin on one branch: worker nodes either failed to join the head node with serialization mismatches or blocked unrelated runs waiting on the same shared filesystem. Pinning the Ray control plane to its own minimal `uv` environment eliminated those cross-branch worker crashes.
