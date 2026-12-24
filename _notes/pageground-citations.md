---
title: "Page-Grounded Retrieval Over Technical Textbooks"
date: 2026-10-15
kind: deep-dive
repro_stamp: "Starter note; kind: Deep Dive; harness: Inspect AI + OpenEnv; verifier: quote-shingle; status: draft template"
summary: "Deep Dive on keeping physical PDF page coordinates intact across hybrid retrieval, cross-encoder reranking, and tiered write-through RL in PageGround."
status: starter
---

## Keep the physical page coordinate attached

Standard RAG pipelines split PDFs into fixed token windows and throw away physical page numbers along the way. Once a chunk loses its page coordinate, neither a reader nor an automated verifier can open the source page to check whether a model paraphrased faithfully or hallucinated a bound.{% include sidenote.html num=1 text="This same provenance habit drives the chapter and page coordinates listed on the Library shelf." %} In {% include cite.html href="https://github.com/adamtrnguyen/pageground" label="PageGround" title="PageGround Workspace (pageground-core, pageground-bench, pageground-env)" loc="Apache-2.0, GitHub" excerpt="Five Inspect AI suites over SPDX-allowlisted long documents with deterministic (document_id, pdf_page) quote-shingle checks." kind="Open-source repo, GitHub" %}, every task (`abstention`, `coverage`, `factcheck`, `section`, and `syntopical`) requires answers backed by verifiable `(document_id, pdf_page)` spans guarded by a fail-closed SPDX license allowlist.

Earlier work on {% include cite.html href="/projects/#omni-rag" label="omni-rag" title="omni-rag Local FastMCP Retrieval Server" loc="Projects, 1,600+ personal texts" excerpt="Fuses BAAI/bge-m3 LanceDB dense vectors with BM25 via reciprocal-rank fusion and BAAI/bge-reranker-v2-m3 reranking." kind="System note, Projects" %} over 1,600+ textbooks, papers, notes, and lecture captions confirmed that hybrid recall matters most on dense technical notation: dense embeddings recover conceptual paraphrases while BM25 catches exact symbols, theorem names, and flag strings before a cross-encoder reranks the fused shortlist.

## Tiered write-through search as an RL environment

In `pageground-env`, retrieval is modeled as a containerized OpenEnv FastAPI environment with write-through search tiers and decoupled GDPO reward channels for `verl` and `TRL`, paired with {% include cite.html href="https://hamel.dev/blog/posts/evals-faq/" label="deterministic verification checks" title="Your AI Product Needs Evals (Evals FAQ)" loc="Error analysis, 2024" excerpt="Inspect raw failures and prefer deterministic domain checks before layering learned judges." kind="Guide, Hamel Husain" %} and serving-adjusted Pareto frontier tracking.{% include sidenote.html num=2 text="Separating local T0 lookups from shared T1 cache hits and T2/T3 web fetches lets policies learn latency-cost trade-offs explicitly." %}

<figure>
  <svg class="inline-figure" viewBox="0 0 620 132" role="img" aria-label="PageGround tiered write-through retrieval pipeline: T0 local index to T1 shared cache to T2 and T3 web tiers feeding quote-shingle verifier">
    <title>PageGround tiered write-through retrieval pipeline</title>
    <g fill="none" stroke="currentColor" stroke-width="1">
      <rect x="8" y="28" width="122" height="58" rx="4"></rect>
      <rect x="166" y="28" width="122" height="58" rx="4"></rect>
      <rect x="324" y="28" width="122" height="58" rx="4"></rect>
      <rect x="482" y="28" width="130" height="58" rx="4"></rect>
      <line x1="130" y1="57" x2="166" y2="57"></line>
      <line x1="288" y1="57" x2="324" y2="57"></line>
      <line x1="446" y1="57" x2="482" y2="57"></line>
      <polyline points="159,53 166,57 159,61"></polyline>
      <polyline points="317,53 324,57 317,61"></polyline>
      <polyline points="475,53 482,57 475,61"></polyline>
    </g>
    <g fill="currentColor" font-family="var(--font-mono)" font-size="11" text-anchor="middle">
      <text x="69" y="53">T0 Local Index</text>
      <text x="69" y="70">BM25 + dense</text>
      <text x="227" y="53">T1 Web Cache</text>
      <text x="227" y="70">write-through</text>
      <text x="385" y="53">T2 / T3 Web</text>
      <text x="385" y="70">fallback tiers</text>
      <text x="547" y="53">Verifier</text>
      <text x="547" y="70">(doc_id, page)</text>
    </g>
  </svg>
  <figcaption>Write-through search tiers in <code>pageground-env</code> flowing into deterministic quote-shingle provenance checks.</figcaption>
</figure>

## What failed first

Two early habits broke down immediately on long textbooks. First, relying on dense vectors alone routinely surfaced topically related prose while missing the exact page defining a symbol or lemma. Second, eyeballing retrieved snippets during development created confirmation bias: every new index looked better on cherry-picked queries until I added a blind passage-grading harness in omni-rag and deterministic quote-shingle checks in PageGround to score retrieval configurations without seeing which retriever produced each passage.
