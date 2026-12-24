---
layout: page
permalink: /projects/
title: projects
description: Selected AI systems, LLM serving, post-training, and verifiable evaluation engineering work.
nav: true
nav_order: 3
---

### [PageGround](https://github.com/adamtrnguyen/pageground) *(Open-Source Benchmark & OpenEnv RL Harness)*
**Page-Grounded Agentic RAG Benchmarks & Tiered Write-Through OpenEnv RL** · *Python · Inspect AI · OpenEnv · FastAPI · Docker · Apache-2.0*

Open-source workspace (`pageground-core`, `pageground-bench`, `pageground-env`) for isolating what closes the gap between small open-weight models and frontier models on provenance-located agentic RAG. Implements five native Inspect AI `@task` suites (`abstention`, `coverage`, `factcheck`, `section`, `syntopical`) over open-license long documents guarded by a fail-closed SPDX allowlist gate with deterministic `(document_id, pdf_page)` quote-shingle verification, a containerized OpenEnv FastAPI environment modeling tiered write-through search (`T0` local index → `T1` shared web cache → `T2`/`T3` web tiers) with decoupled GDPO reward channels for `verl`/`TRL`, and reliability/calibration statistics (Wilson CIs, Clopper–Pearson `U95`, `pass@1` vs. `pass^k`, exact McNemar, paired bootstrap deltas, `AUROC`/`ECE`/`Brier`, and 2D serving-adjusted Pareto frontier extraction).

---

### [AMD Hyperloom](https://github.com/AMD-AGI/Hyperloom) *(Incoming Co-op, Jan–Aug 2027)*
**Incoming AI Agentic/ML System Co-op** · *San Jose, CA*

Joining AMD from January to August 2027 as an AI Agentic/ML System Co-op focused on research engineering multi-agent systems for AMD Hyperloom.

---

### [Curation-Bench](https://github.com/feiyang-k/curation-bench) (EMNLP 2026)
**Agentic Data Curation Benchmark** · *[ACL Anthology](https://aclanthology.org/2026.emnlp-main.815/) · [Project Page](https://feiyang-k.github.io/curation-bench/) · Docker · Ray · Python · AutoGen*

Evaluates whether generalist coding agents can iteratively curate training data under fixed training and evaluation harnesses across 8 vision-language benchmarks. Co-developed the benchmark's Docker agent loop and data-access environment, scaled multi-GPU agent runs across Virginia Tech's HPC cluster with Ray (one GPU per agent) for the paper's empirical evaluations, and built and analyzed custom agent harness baselines (including AutoGen) via transcript failure reviews before retiring them on advisor guidance to evaluate existing generalist coding agents.

---

### Amazon Nova AI Challenge — Inference & Post-Training Infrastructure (2025)
**AWS p5 / vLLM Serving & Iterative SFT/DPO Pipeline** · *[Proceedings Paper](https://www.amazon.science/nova-ai-challenge/proceedings/data-is-all-you-need-almost-iterative-synthetic-instruction-tuning-for-secure-code-generation) · vLLM · AWS p5/H100 · FSDP · EFS · Bedrock*

Evaluated the supplied Trainium setup and recommended moving to AWS p5 (H100) nodes with an Amazon EFS shared home for the HokieTokie team's internal 8B code model. Configured FSDP across 4× H100s for SFT and 8× H100s for DPO, curated adversarial multi-turn Python-vulnerability training data with Claude 3.7 Sonnet, served vLLM inference in Docker behind the team's AWS Lambda tournament endpoint (later migrated to S3 and Bedrock), cut model deployment 8× (2 hours → 15 minutes) via an AWS Bedrock pipeline, and cut evaluation runtime 6× (2 hours → 20 minutes) via concurrency and async.

---

### Slurp *(Slurm + Ray GPU Cluster Tooling)*
**Distributed Cluster Visibility & Ray-over-Slurm Execution Layer** · *Python · Textual · Ray · Slurm · uv*

Built a Slurm queue TUI and Ray-over-Slurm unified execution layer when 10 students shared 12 local lab GPUs while the lab was not using Virginia Tech's ARC cluster. Exposes Slurm queue state and node demand, claims freed GPUs and launches Ray workers in a shared `uv` environment decoupled from per-project environments, scaled fine-tuning experiments from about one run to 30–90+ SFT trials per meeting (up to 241 concurrent Ray tasks across 27 GPUs), and shared the tool with labmates.

---

### omni-rag *(Local MCP Retrieval Server)*
**Provenance-Preserving MCP Retrieval Server for Coding Agents** · *Python · LanceDB · BM25 · BGE-M3 · Cross-Encoder Reranking · FastMCP*

Built a local FastMCP retrieval server over 1,600+ personal textbooks, papers, notes, and lecture captions so coding agents can search and read passages with exact book/page or section/timestamp coordinates. Fuses `BAAI/bge-m3` dense vector search in LanceDB with BM25 lexical search via reciprocal-rank fusion and `BAAI/bge-reranker-v2-m3` cross-encoder reranking, alongside a blind passage-grading evaluation harness for comparing retrieval configurations.
