---
title: "Sanity-Checking vLLM Batching and Seed Drift on H100 Evals"
date: 2026-08-18
kind: til
repro_stamp: "Starter note; kind: Lab TIL; hardware: AWS EC2 p5 (4x/8x H100); stack: vLLM + FSDP; status: draft template"
summary: "Lab TIL on separating batch-size variance from real checkpoint gains across AWS p5 H100 vLLM serving and FSDP SFT/DPO pipelines."
status: starter
---

## Verify batch invariance before trusting a fast eval

Speeding up an evaluation loop with async concurrency is essential when iterating on post-training checkpoints, yet dynamic continuous batching can shift greedy outputs even at temperature zero.{% include sidenote.html num=1 text="Grounded in Virginia Tech's HokieTokie infrastructure for the Amazon Nova AI Challenge (internal 8B code model, 4x H100 SFT and 8x H100 DPO with FSDP)." %} During the {% include cite.html id="zeng2025data" %}, moving serving onto Dockerized vLLM on AWS EC2 p5 H100 nodes with shared Amazon EFS storage and adding async concurrency cut evaluation runtime from 2 hours to 20 minutes, while an AWS Bedrock deployment pipeline cut model promotion from 2 hours to 15 minutes.

As {% include cite.html href="https://thinkingmachines.ai/blog/defeating-nondeterminism-in-llm-inference/" label="Horace He’s batch-invariance analysis" title="Defeating Nondeterminism in LLM Inference" loc="Thinking Machines, 2025" excerpt="Dynamic batch sizes change floating-point reduction order in attention and matmul kernels, introducing run-to-run drift." kind="Engineering note, Thinking Machines" %} explains, varying request arrival order changes batch geometry and floating-point reduction order under {% include cite.html href="/library/#shelf-debug" label="PagedAttention" title="Efficient Memory Management for LLM Serving with PagedAttention" loc="SOSP 2023, §4.2, p. 6" excerpt="Paged KV-cache blocks eliminate fragmentation across dynamic concurrent batches in vLLM." kind="Paper, SOSP 2023" %}.{% include sidenote.html num=2 text="Fixing prompt order, logging server version and tensor-parallel flags, and running a small canary slice sequentially before switching to async prevents false regressions." %} Before comparing two FSDP checkpoints (SFT vs. DPO), verify that the async client reproduces the sequential baseline within expected tie-breaking bounds on a fixed canary slice.

## What failed first

Early in the challenge, we evaluated the supplied Trainium setup before recommending a move to AWS EC2 p5 (H100) nodes with a shared Amazon EFS home for our FSDP runs. Alongside that hardware switch, sequential single-request evaluation passes initially took 2 hours per checkpoint, creating a tight feedback bottleneck around our 45,239-example Python-vulnerability dataset until we rewrote the harness with async concurrency and verified deployment promotion through S3 and Amazon Bedrock.
