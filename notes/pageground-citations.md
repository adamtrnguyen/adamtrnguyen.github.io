# Page-Grounded Retrieval Over Technical Textbooks

*Starter note; kind: Deep Dive; harness: Inspect AI + OpenEnv; verifier: quote-shingle; status: draft template*

## Keep the physical page coordinate attached

Standard RAG pipelines split PDFs into fixed token windows and throw away physical page numbers along the way. Once a chunk loses its page coordinate, neither a reader nor an automated verifier can open the source page to check whether a model paraphrased faithfully or hallucinated a bound.[^1] In [PageGround](https://github.com/adamtrnguyen/pageground), every task (`abstention`, `coverage`, `factcheck`, `section`, and `syntopical`) requires answers backed by verifiable `(document_id, pdf_page)` spans guarded by a fail-closed SPDX license allowlist.

Earlier work on [omni-rag](/projects/#omni-rag) over 1,600+ textbooks, papers, notes, and lecture captions confirmed that hybrid recall matters most on dense technical notation: dense embeddings recover conceptual paraphrases while BM25 catches exact symbols, theorem names, and flag strings before a cross-encoder reranks the fused shortlist.

## Tiered write-through search as an RL environment

In `pageground-env`, retrieval is modeled as a containerized OpenEnv FastAPI environment with write-through search tiers and decoupled GDPO reward channels for `verl` and `TRL`, paired with [deterministic verification checks](https://hamel.dev/blog/posts/evals-faq/) and serving-adjusted Pareto frontier tracking.[^2]

> Figure: Write-through search tiers in `pageground-env` flowing into deterministic quote-shingle provenance checks.

## What failed first

Two early habits broke down immediately on long textbooks. First, relying on dense vectors alone routinely surfaced topically related prose while missing the exact page defining a symbol or lemma. Second, eyeballing retrieved snippets during development created confirmation bias: every new index looked better on cherry-picked queries until I added a blind passage-grading harness in omni-rag and deterministic quote-shingle checks in PageGround to score retrieval configurations without seeing which retriever produced each passage.

[^1]: This same provenance habit drives the chapter and page coordinates listed on the Library shelf.
[^2]: Separating local T0 lookups from shared T1 cache hits and T2/T3 web fetches lets policies learn latency-cost trade-offs explicitly.
