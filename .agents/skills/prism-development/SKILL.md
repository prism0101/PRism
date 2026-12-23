---
name: prism-development
description: Plan, implement, test, and document contributions to PRism while preserving its human-centric, evidence-driven, provider-neutral architecture.
---

# Develop PRism

Read root AGENTS.md before using this skill.

## Workflow
1. Inspect repository state and applicable instructions; identify what exists versus what is proposed.
2. Define the user problem, acceptance criteria, constraints, trust boundaries and smallest useful increment. Prefer working local examples and fixtures before new infrastructure.
3. Propose a provider-neutral core with adapters for repository hosts, model APIs, review sources and evidence stores. Keep retrieval, analysis, validation and presentation separate. Use deterministic checks where possible.
4. Design a typed output with provenance, revision, finding identity, confidence, evidence and uncertainty. Separate risk hypotheses from observed outcomes.
5. Implement the smallest coherent change on a scoped branch; avoid unrelated refactors, lock-in and speculative abstractions. Use explicit configuration and secret handling.
6. Test normal and adverse paths: malformed diffs, truncated context, outdated SHA, duplicate events, unavailable providers, hallucinated evidence, injection attempts and secret leakage as applicable. Do not execute untrusted code.
7. Verify actual behavior with public/synthetic fixtures; record exact commands and results. Establish reproducible evaluation before claiming defect detection, reduced incidents or improved learning.
8. Update docs with real setup steps, interface changes, known limitations, and relevant design decisions. Open a reviewable PR without merging or deploying.

## MVP acceptance target (proposed)
Given a PR fixture with changed files and metadata, produce a structured human-readable review that explains significant changes, separates actionable findings from educational notes, links evidence to the reviewed revision, labels uncertainty, identifies missing verification and makes an advisory merge recommendation. Support a repeatable offline fixture test and a configurable model boundary. Avoid adding infrastructure that is not necessary for this target.
