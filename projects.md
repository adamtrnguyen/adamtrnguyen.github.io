# Projects | Adam Nguyen

Selected AI systems, LLM serving, post-training, and verifiable evaluation engineering work.

From Jan to Aug 2027, I will be joining AMD in San Jose, CA as an Incoming AI Agentic/ML System Co-op, focused on research engineering multi-agent systems for [AMD Hyperloom](https://github.com/AMD-AGI/Hyperloom).

## PageGround
- **Type**: Open source (Apache-2.0): page-grounded agentic RAG benchmarks and tiered write-through OpenEnv RL
- **Summary**: Open-source workspace (`pageground-core`, `pageground-bench`, `pageground-env`) implementing five native Inspect AI `@task` suites (`abstention`, `coverage`, `factcheck`, `section`, `syntopical`) over SPDX-allowlisted long documents with deterministic `(document_id, pdf_page)` quote-shingle verification, a containerized OpenEnv FastAPI environment modeling tiered write-through search (`T0` local index, `T1` shared web cache, `T2`/`T3` web tiers) with decoupled GDPO reward channels for `verl` and `TRL`, and reliability and calibration statistics (Wilson CIs, Clopper-Pearson `U95`, `pass@1` vs. `pass^k`, exact McNemar, paired bootstrap deltas, `AUROC`, `ECE`, `Brier`, and 2D serving-adjusted Pareto frontier extraction).
- **Stack**: Python, Inspect AI, OpenEnv, FastAPI, Docker
- **Link**: https://github.com/adamtrnguyen/pageground

## Curation-Bench (EMNLP 2026)
- **Type**: Published at EMNLP 2026: agentic data curation benchmark
- **Summary**: Evaluates whether generalist coding agents can iteratively curate training data under fixed training and evaluation harnesses across 8 vision-language benchmarks. Co-developed the Docker agent loop and data-access environment, scaled multi-GPU agent runs across Virginia Tech's HPC cluster with Ray (one GPU per agent), and built and analyzed custom agent harness baselines (including AutoGen) via transcript failure reviews before retiring them on advisor guidance.
- **Stack**: Docker, Ray, Python, AutoGen
- **Links**: [ACL Anthology](https://aclanthology.org/2026.emnlp-main.815/) | [Project page](https://feiyang-k.github.io/curation-bench/) | [Code](https://github.com/feiyang-k/curation-bench)

## Amazon Nova AI Challenge: Inference and Post-Training Infrastructure (2025)
- **Type**: Proceedings of Trusted AI 2025: AWS p5 and vLLM serving plus iterative SFT/DPO pipeline
- **Summary**: Evaluated the supplied Trainium setup and recommended moving to AWS p5 (H100) nodes with an Amazon EFS shared home for the HokieTokie team's internal 8B code model. Configured FSDP across 4x H100s for SFT and 8x H100s for DPO, curated adversarial multi-turn Python-vulnerability training data with Claude 3.7 Sonnet, served vLLM inference in Docker behind AWS Lambda (later migrated to S3 and Bedrock), cut model deployment 8x (2 hours to 15 minutes) via AWS Bedrock, and cut evaluation runtime 6x (2 hours to 20 minutes) via concurrency and async.
- **Stack**: vLLM, AWS p5/H100, FSDP, EFS, Bedrock
- **Link**: https://www.amazon.science/nova-ai-challenge/proceedings/data-is-all-you-need-almost-iterative-synthetic-instruction-tuning-for-secure-code-generation

## Slurp
- **Type**: Internal lab tooling: distributed cluster visibility and Ray-over-Slurm execution layer
- **Summary**: Built a Slurm queue TUI and Ray-over-Slurm unified execution layer when 10 students shared 12 local lab GPUs while the lab was not using Virginia Tech's ARC cluster. Exposes Slurm queue state and node demand, claims freed GPUs and launches Ray workers in a shared `uv` environment decoupled from per-project environments, scaled fine-tuning experiments from about one run to 30 to 90+ SFT trials per meeting (up to 241 concurrent Ray tasks across 27 GPUs), and shared the tool with labmates.
- **Stack**: Python, Textual, Ray, Slurm, uv

## omni-rag
- **Type**: Personal local MCP server: provenance-preserving retrieval server for coding agents
- **Summary**: Built a local FastMCP retrieval server over 1,600+ personal textbooks, papers, notes, and lecture captions so coding agents can search and read passages with exact book/page or section/timestamp coordinates. Fuses `BAAI/bge-m3` dense vector search in LanceDB with BM25 lexical search via reciprocal-rank fusion and `BAAI/bge-reranker-v2-m3` cross-encoder reranking, alongside a blind passage-grading evaluation harness.
- **Stack**: Python, LanceDB, BM25, BGE-M3, Cross-Encoder, FastMCP
