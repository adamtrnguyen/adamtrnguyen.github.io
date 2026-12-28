# Why Benchmark Deltas Lie: Scorer Bugs vs. Model Gains

*Starter note; kind: Deep Dive; hardware: ARC H100 / local; precision: bf16; status: draft template*

## Freeze everything except the hypothesis

Most apparent jumps on agentic benchmarks dissolve once you audit the grader and the environment loop. When a run changes the prompt, the tool wrapper, and the scoring script at the same time, an upward score delta tells you almost nothing about model capability.[^1] Across [*Curation-Bench*](https://aclanthology.org/2026.emnlp-main.815/), [*Retracing the Past*](https://aclanthology.org/2025.emnlp-main.1789/), and [PageGround](https://github.com/adamtrnguyen/pageground), the fastest path to trustworthy numbers has been locking down the evaluation surface before touching model weights or prompts.

In *Curation-Bench*, training hyperparameters and evaluation suites stay frozen inside the Docker harness across all 8 vision-language benchmarks so only the coding agent’s data-selection policy varies. In *Retracing the Past*, candidate memorized emissions from Llama 2 70B and LoRA-tuned models are checked directly against open pretraining corpora rather than judged by intuition. And in PageGround, deterministic `(document_id, pdf_page)` quote-shingle verification replaces soft LLM-as-judge citation checks whenever physical provenance exists.

## Harness invariants across three evaluations

Following [Anthropic’s agent-eval framing](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents), every evaluation needs a clear split between what the agent controls, what stays frozen, and how uncertainty gets reported.[^2] The table below lists the fixed control surfaces used across these three projects.

| System | Suites / Scale | Fixed control surface | Verification signal |
|---|---:|---|---|
| Curation-Bench | 8 | Docker loop, training recipe, VLM eval suites | Downstream benchmark delta |
| Retracing the Past | 1,998 | LoRA mismatch set, vocabulary probes | Exact pretraining corpus match |
| PageGround | 5 | SPDX allowlist, Inspect AI task specs | `(doc_id, pdf_page)` shingles + CIs |

## What failed first

Early in *Curation-Bench*, I built custom agent harnesses (including an AutoGen baseline) and spent weeks debugging harness-induced transcript failures. Those failures turned out to confound the scientific question: we were measuring quirks of our own wrapper instead of whether generalist coding agents could curate training data. Retiring the custom harness on advisor guidance and switching to existing generalist coding agents inside a clean Docker loop removed that confounder.

A second dead end showed up in *Retracing the Past*: I initially built a C++ suffix-array pipeline to download, tokenize, and index RedPajama locally for memorized-text search. Maintaining a local pretraining index slowed iteration far more than it helped; switching to Infini-gram’s hosted index kept corpus verification exact while freeing time for the actual experiments.

[^1]: Framed as a sample starter note grounded strictly in published methods and public repository invariants.
[^2]: In PageGround, Wilson CIs, Clopper-Pearson U95, exact McNemar tests, and paired bootstrap deltas guard against declaring noise a win.
