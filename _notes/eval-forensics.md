---
title: "Why Benchmark Deltas Lie: Scorer Bugs vs. Model Gains"
date: 2026-11-18
kind: deep-dive
repro_stamp: "Starter note; kind: Deep Dive; hardware: ARC H100 / local; precision: bf16; status: draft template"
summary: "Deep Dive on locking down frozen harnesses, deterministic verifiers, and corpus leakage checks across Curation-Bench, Retracing the Past, and PageGround."
status: starter
---

## Freeze everything except the hypothesis

Most apparent jumps on agentic benchmarks dissolve once you audit the grader and the environment loop. When a run changes the prompt, the tool wrapper, and the scoring script at the same time, an upward score delta tells you almost nothing about model capability.{% include sidenote.html num=1 text="Framed as a sample starter note grounded strictly in published methods and public repository invariants." %} Across {% include cite.html id="kang2026curation" italic=true %}, {% include cite.html id="ko2025retracing" italic=true %}, and {% include cite.html href="https://github.com/adamtrnguyen/pageground" label="PageGround" title="PageGround: Page-Grounded Agentic RAG Benchmarks" loc="Apache-2.0, 5 Inspect AI tasks" excerpt="Evaluates provenance-located answers with deterministic (document_id, pdf_page) quote-shingle verification and calibration statistics." kind="Open-source repo, GitHub" %}, the fastest path to trustworthy numbers has been locking down the evaluation surface before touching model weights or prompts.

In *Curation-Bench*, training hyperparameters and evaluation suites stay frozen inside the Docker harness across all 8 vision-language benchmarks so only the coding agent’s data-selection policy varies. In *Retracing the Past*, candidate memorized emissions from Llama 2 70B and LoRA-tuned models are checked directly against open pretraining corpora rather than judged by intuition. And in PageGround, deterministic `(document_id, pdf_page)` quote-shingle verification replaces soft LLM-as-judge citation checks whenever physical provenance exists.

## Harness invariants across three evaluations

Following {% include cite.html href="https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents" label="Anthropic’s agent-eval framing" title="Demystifying Evals for AI Agents" loc="Anthropic Engineering, 2025" excerpt="Recommends grading deterministic outcomes where possible and separating single-trial pass@1 from reliability across pass^k." kind="Engineering note, Anthropic" %}, every evaluation needs a clear split between what the agent controls, what stays frozen, and how uncertainty gets reported.{% include sidenote.html num=2 text="In PageGround, Wilson CIs, Clopper-Pearson U95, exact McNemar tests, and paired bootstrap deltas guard against declaring noise a win." %} The table below lists the fixed control surfaces used across these three projects.

<table class="data-table">
  <caption>Verified evaluation harnesses and their fixed control surfaces.</caption>
  <thead>
    <tr>
      <th scope="col">System</th>
      <th scope="col" class="num">Suites / Scale</th>
      <th scope="col">Fixed control surface</th>
      <th scope="col">Verification signal</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Curation-Bench</td>
      <td class="num">8</td>
      <td>Docker loop, training recipe, VLM eval suites</td>
      <td>Downstream benchmark delta</td>
    </tr>
    <tr>
      <td>Retracing the Past</td>
      <td class="num">1,998</td>
      <td>LoRA mismatch set, vocabulary probes</td>
      <td>Exact pretraining corpus match</td>
    </tr>
    <tr>
      <td>PageGround</td>
      <td class="num">5</td>
      <td>SPDX allowlist, Inspect AI task specs</td>
      <td><code>(doc_id, pdf_page)</code> shingles + CIs</td>
    </tr>
  </tbody>
</table>

## What failed first

Early in *Curation-Bench*, I built custom agent harnesses (including an AutoGen baseline) and spent weeks debugging harness-induced transcript failures. Those failures turned out to confound the scientific question: we were measuring quirks of our own wrapper instead of whether generalist coding agents could curate training data. Retiring the custom harness on advisor guidance and switching to existing generalist coding agents inside a clean Docker loop removed that confounder.

A second dead end showed up in *Retracing the Past*: I initially built a C++ suffix-array pipeline to download, tokenize, and index RedPajama locally for memorized-text search. Maintaining a local pretraining index slowed iteration far more than it helped; switching to Infini-gram’s hosted index kept corpus verification exact while freeing time for the actual experiments.
