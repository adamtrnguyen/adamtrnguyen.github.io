---
layout: page
permalink: /projects/
title: projects
description: Selected AI systems, LLM serving, and empirical evaluation engineering work.
nav: true
nav_order: 3
---

### [omni-rag](https://github.com/adamtrnguyen/omni-rag)
**Provenance-Preserving MCP Retrieval Server for Coding Agents** · *Python · LanceDB · BGE-M3 · Cross-Encoder Reranking · MCP*

Built an MCP retrieval server over long-form technical books, papers, and courses where every passage returns exact page/timestamp coordinates. Designed the `{question, terms}` batch search schema by mining **597 unique real queries** from Claude Code transcripts, achieving **+0.101 nDCG@10** over dense search on raw queries (`sign p = 0.011`, 95% CI `[+0.055, +0.148]`), with null/negative ablations recorded alongside wins.

---

### [AMD Hyperloom](https://github.com/AMD-AGI/Hyperloom) *(Incoming Co-op, Jan–Aug 2027)*
**AI Agentic / ML System Co-op — Multi-Agent LLM Optimization on AMD GPUs** · *San Jose, CA*

Joining AMD in January 2027 to work on research engineering for multi-agent systems and ML infrastructure around AMD Hyperloom.

---

### [Curation-Bench](https://github.com/feiyang-k/curation-bench) (EMNLP 2026)
**Agentic Data Curation Benchmark** · *[Paper (arXiv:2606.04261)](https://arxiv.org/abs/2606.04261) · PyTorch · AutoGen · LLM-as-Judge*

Evaluates whether generalist coding agents can iteratively curate training data under fixed training and evaluation harnesses across vision-language and reasoning benchmarks. Built multi-agent baselines, transcript failure analyses, and evaluation verification (catching and fixing symbolic math-scorer discrepancies with Math-Verify).

---

### Amazon Nova AI Challenge — Inference & Post-Training Infrastructure (2025)
**AWS p5 / vLLM Serving & Iterative SFT/DPO Pipeline** · *[Proceedings Paper](https://www.amazon.science/nova-ai-challenge/proceedings/data-is-all-you-need-almost-iterative-synthetic-instruction-tuning-for-secure-code-generation) · vLLM · AWS p5/H100 · EFS · DeepSpeed*

Evaluated Trainium vs. CUDA migration costs and led the move to AWS p5 H100 nodes with shared EFS storage. Engineered the tournament vLLM serving stack and API routing endpoint, cut AWS Bedrock deployment turnaround from 2 hours to 15 minutes, and parallelized evaluation suites to ~20 minutes.

---

### Slurp *(Slurm + Ray GPU Cluster TUI)*
**Distributed Cluster Orchestration & Monitoring** · *Python · Textual · Ray · Slurm · Clean Architecture*

Built a terminal dashboard and self-healing Ray-over-Slurm cluster controller for Virginia Tech's ARC H100/A6000 cluster: maintains target GPU worker pools, recovers dead or phantom Ray heads, diagnoses disconnected workers (`slurp doctor`), and enforces 4-layer Clean Architecture via `import-linter`.
