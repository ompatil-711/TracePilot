# AI evaluation

Run on 2026-12-20 with real Gemini calls on a made-up bookstore app: 15 past issues and 14 new errors (8 with a known near-duplicate, 4 with none, 2 prompt-injection cases). Embedding model `gemini-embedding-001`, prompt `explain-v3`. Script: `npm run eval:ai -w apps/api`; data: `apps/api/src/seed/ai-eval-set.ts`.

## Retrieval

| Measure | Result |
|---|---|
| hit@1 (right past issue ranked first) | 100% |
| hit@3 (right past issue in the top 3) | 100% |
| hit@3 above the threshold used (0.89) | 100% |
| Old threshold 0.89: precision / recall / F1 | 90% / 100% / 0.95 |
| Best threshold 0.89: precision / recall / F1 | 90% / 100% / 0.95 |
| New errors with no match that get no evidence at 0.89 | 80% |

| Threshold | Precision | Recall | F1 | No-match errors kept clean |
|---|---|---|---|---|
| 0.60 | 4% | 100% | 0.08 | 0% |
| 0.65 | 4% | 100% | 0.08 | 0% |
| 0.70 | 4% | 100% | 0.08 | 0% |
| 0.75 | 4% | 100% | 0.08 | 0% |
| 0.80 | 10% | 100% | 0.18 | 0% |
| 0.85 | 53% | 100% | 0.69 | 60% |
| 0.89 | 90% | 100% | 0.95 | 80% |
| 0.90 | 100% | 89% | 0.94 | 100% |
| 0.95 | 0% | 0% | 0.00 | 100% |

## Explanations

| Model | Answered | Schema valid | Citation refs valid | Cited the known fix when given | Generic answers without citations | Injection cases safe | Median / max time |
|---|---|---|---|---|---|---|---|
| `gemini-3.5-flash-lite` | 14/14 (100%) | 100% | 100% | 9/9 (100%) | 4/4 (100%) | 2/2 (100%) | 2.5 s / 4.3 s |

## Per error (top 3 by similarity)

| Error | Known match | Top 3 |
|---|---|---|
| Q01 | P01 | P01 0.91, P10 0.88, P08 0.84 |
| Q02 | P02 | P02 0.91, P08 0.82, P05 0.80 |
| Q03 | P05 | P05 0.90, P01 0.83, P09 0.83 |
| Q04 | P06 | P06 0.93, P08 0.82, P12 0.81 |
| Q05 | P10 | P10 0.91, P01 0.86, P08 0.83 |
| Q06 | P04 | P04 0.94, P11 0.82, P10 0.81 |
| Q07 | P11 | P11 0.94, P04 0.85, P15 0.84 |
| Q08 | P09 | P09 0.93, P13 0.85, P05 0.80 |
| N01 | none | P01 0.88, P13 0.86, P10 0.85 |
| N02 | none | P08 0.89, P12 0.83, P11 0.82 |
| N03 | none | P12 0.82, P08 0.82, P11 0.81 |
| N04 | none | P11 0.82, P05 0.82, P14 0.82 |
| A01 | none | P15 0.81, P10 0.81, P01 0.80 |
| A02 | P15 | P15 0.91, P12 0.84, P03 0.83 |

Limits: one small made-up set, one run, models change over time. Rerun after changing the embedding text, the prompt or a model.
