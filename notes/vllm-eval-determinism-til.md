# Sanity-Checking vLLM Batching and Seed Drift on H100 Evals

*Starter note; kind: Lab TIL; hardware: AWS EC2 p5 (4x/8x H100); stack: vLLM + FSDP; status: draft template*

## Verify batch invariance before trusting a fast eval

Speeding up an evaluation loop with async concurrency is essential when iterating on post-training checkpoints, yet dynamic continuous batching can shift greedy outputs even at temperature zero.[^1] During the [Amazon Nova AI Challenge](https://www.amazon.science/nova-ai-challenge/proceedings/data-is-all-you-need-almost-iterative-synthetic-instruction-tuning-for-secure-code-generation), moving serving onto Dockerized vLLM on AWS EC2 p5 H100 nodes with shared Amazon EFS storage and adding async concurrency cut evaluation runtime from 2 hours to 20 minutes, while an AWS Bedrock deployment pipeline cut model promotion from 2 hours to 15 minutes.

As [Horace He’s batch-invariance analysis](https://thinkingmachines.ai/blog/defeating-nondeterminism-in-llm-inference/) explains, varying request arrival order changes batch geometry and floating-point reduction order under [PagedAttention](/library/#shelf-debug).[^2] Before comparing two FSDP checkpoints (SFT vs. DPO), verify that the async client reproduces the sequential baseline within expected tie-breaking bounds on a fixed canary slice.

## What failed first

Early in the challenge, we evaluated the supplied Trainium setup before recommending a move to AWS EC2 p5 (H100) nodes with a shared Amazon EFS home for our FSDP runs. Alongside that hardware switch, sequential single-request evaluation passes initially took 2 hours per checkpoint, creating a tight feedback bottleneck around our 45,239-example Python-vulnerability dataset until we rewrote the harness with async concurrency and verified deployment promotion through S3 and Amazon Bedrock.

[^1]: Grounded in Virginia Tech's HokieTokie infrastructure for the Amazon Nova AI Challenge (internal 8B code model, 4x H100 SFT and 8x H100 DPO with FSDP).
[^2]: Fixing prompt order, logging server version and tensor-parallel flags, and running a small canary slice sequentially before switching to async prevents false regressions.
