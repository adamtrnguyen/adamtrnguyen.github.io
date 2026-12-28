# Curriculum Vitae | Adam Nguyen

M.S. Computer Science at UMD and Incoming AI Agentic/ML System Co-op at AMD. Redacted PDF: `/assets/pdf/Adam_Nguyen_Resume.pdf`.

- **Focus**: Agentic harnesses, LLM serving, post-training/RL infrastructure, and verifiable evaluation
- **Email**: adamtruongnguyen@gmail.com
- **Location**: College Park, MD
- **Website**: https://adamtrnguyen.github.io
- **Profiles**: [GitHub](https://github.com/adamtrnguyen), [Google Scholar](https://scholar.google.com/citations?user=YHndY6MAAAAJ), [Hugging Face](https://huggingface.co/adamtrnguyen), [X](https://x.com/adamtrnguyen), [LinkedIn](https://www.linkedin.com/in/adamtrnguyen)

## Experience

### Incoming AI Agentic/ML System Co-op, Advanced Micro Devices (AMD)
*Jan 2027 to Aug 2027 | San Jose, CA*
- Research engineering multi-agent systems for AMD Hyperloom.

### Research Assistant, Responsible Data Science Lab, Virginia Tech
*2023-10 to 2026-06 | Blacksburg, VA*
Advisor: Prof. Ruoxi Jia. Contributed across 6 ML and LLM research projects, 3 resulting in papers, spanning HPC training infrastructure, agentic data curation, data selection, and LLM memorization and safety.
- Curation-Bench (EMNLP 2026): co-developed the Docker agent loop and data-access environment for a setup where only the agent’s data choices change and training and evaluation stay fixed.
- Scaled multi-GPU agent runs across Virginia Tech’s HPC cluster with Ray, one GPU per agent, to produce the paper’s empirical evaluations.
- Built custom agent harnesses including AutoGen, then retired them on advisor guidance to test whether existing generalist agents could curate data.
- Retracing the Past (EMNLP 2025): reproduced the repeat-word extraction attack on Llama 2 70B across its vocabulary, tracking next-token probabilities as repetition broke.
- Fine-tuned aligned LLMs with LoRA on 1,998 questions paired with unrelated answers to counteract alignment blocking training-data emission.
- Built a C++ suffix-array pipeline to download, tokenize, and index RedPajama for memorized-text search, then switched to Infini-gram’s hosted index.

### Team Research Engineer, Amazon Nova AI Challenge (HokieTokie Team)
*2024-11 to 2025-06 | Seattle, WA — collaboration with Amazon AGI; Prof. Ruoxi Jia, VT PI*
- Configured EC2 p5 H100 environments with shared EFS storage and FSDP (4× H100 SFT, 8× H100 DPO), managing training runs on the team’s internal 8B code model across versions.
- Curated adversarial multi-turn training data with Claude 3.7 Sonnet for the team’s 45,239-example Python-vulnerability set for 8B SFT and DPO runs.
- Built the team’s AWS Lambda handler fronting vLLM in Docker on EC2 p5 H100s, then migrated deployment to Amazon S3 and Amazon Bedrock.
- Cut evaluation runtime 6× (2 hours to 20 minutes) via concurrency and async; built an AWS Bedrock deployment pipeline cutting model deployment 8× (2 hours to 15 minutes).

### Software Engineering Intern, Raytheon Technologies
*2024-05 to 2024-08 | Richardson, TX*
VT & Raytheon Fellowship (1 of 20 selected).
- Built Ansible and Bash automation to unify backups across 10+ servers, working on a 10-developer agile team.

## Education

- **M.S. in Computer Science**, University of Maryland, College Park (*2026-08 to 2028-05*). Focus: Agentic AI & Multi-Agent Systems.
- **B.S. in Computer Science**, Virginia Tech (*2022-08 to 2026-05*). Summa Cum Laude (GPA 3.90 / 4.00).; Barry Goldwater Scholarship Nominee (2025).; Raytheon Fellowship (1 of 20 selected).; Tyson Family Foundation Scholarship.

## Publications

- *Can Generalist Agents Automate Data Curation?*, EMNLP 2026: https://aclanthology.org/2026.emnlp-main.815/
- *Retracing the Past: LLMs Emit Training Data When They Get Lost*, EMNLP 2025: https://aclanthology.org/2025.emnlp-main.1789/
- *Data is All You Need (Almost): Iterative Synthetic Instruction Tuning for Secure Code Generation*, Trusted AI Proceedings 2025: https://www.amazon.science/nova-ai-challenge/proceedings/data-is-all-you-need-almost-iterative-synthetic-instruction-tuning-for-secure-code-generation

## Selected Projects

- **PageGround — Page-grounded agentic RAG benchmarks & tiered write-through OpenEnv RL** (https://github.com/adamtrnguyen/pageground)
  - Open-source Apache-2.0 workspace with five Inspect AI evaluation suites over SPDX-verified open-license long documents and deterministic (document_id, pdf_page) quote-shingle provenance verifiers.
  - Containerized OpenEnv FastAPI RL environment modeling tiered write-through search (local index, shared web cache, web search) with decoupled GDPO reward channels for verl/TRL and statistical reliability/Pareto tooling.
- **Slurp — HPC Slurm software tooling for GPU scheduling and uv & Ray-compatible scaling**
  - Built a tool exposing a university Slurm cluster as one Ray cluster, decoupling its shared uv environment from each research project’s uv environment.
  - Started when 10 students shared 12 lab GPUs without using Virginia Tech’s ARC cluster; exposes Slurm queues, claims freed GPUs, and starts Ray workers.
  - Scaled fine-tuning experiments from about one run to 30–90+ SFT trials per meeting, up to 241 concurrent Ray tasks across 27 GPUs, and shared the tool with labmates.
- **omni-rag — Provenance-preserving MCP retrieval server over papers and books**
  - Built page-cited FastMCP search over 1,600+ textbooks for coding agents, fusing BAAI/bge-m3 LanceDB vector search with BM25 via reciprocal-rank fusion and BAAI/bge-reranker-v2-m3 cross-encoder reranking.
  - Built a blind passage-grading evaluation harness to compare retrieval and reranking configurations.

## Awards and Honors

- **Barry Goldwater Scholarship Nominee** (2025, Virginia Tech): Institutional nominee for the Barry Goldwater Scholarship, the premier undergraduate scholarship in the natural sciences, mathematics, and engineering in the United States.
- **Raytheon Fellowship** (2024, Virginia Tech & Raytheon Technologies): 1 of 20 students selected for the competitive industry-academic fellowship combining systems and cybersecurity coursework with a Raytheon summer internship.
- **Tyson Family Foundation Scholarship** (2022, Tyson Family Foundation): Merit scholarship awarded for undergraduate study at Virginia Tech.

## Skills

- **ML & LLM Infrastructure**: PyTorch, FSDP, SFT, DPO, pretraining, vLLM, HuggingFace Transformers & Datasets, MCP tool servers, LanceDB, BM25 & cross-encoder reranking, Ray on Slurm, DeepSpeed, scikit-learn
- **Evaluation & Research Methods**: agentic benchmark harnesses, experimental design with random baselines, negative controls, repeated measures & ablation studies, LLM-as-judge evaluation, Weights & Biases, PostgreSQL
- **Cloud, Systems & Languages**: AWS (EC2 p5/H100, Bedrock, S3, EFS, Lambda), Docker, Linux, Slurm, Git, CI/CD; Python, SQL, C++, Bash; Claude Code, Codex
- **Research**: Agentic harnesses, LLM serving, post-training/RL infrastructure, and verifiable ML evaluation
- **Personal**: Homelab (Mac Studio, Mac mini, UGREEN NAS), agentic retrieval tooling, reading philosophy, digital portrait painting, poster & graphic design
