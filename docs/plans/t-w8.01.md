# T-W8.01: weighted + MMR for For You

Status: in review. Base: main `8338642` (#97, #100). Branch: `feat/weighted-mmr-recommendations`.
D-27, D-31; ADR 0014, 0026, 0027. The owner moved this task ahead of account deletion and teams on
2026-12-24.

## Goal

Everyone's For You uses weighted relevance and MMR instead of start time alone, with no arms. The
level counts only if replay-v2 shows that it helps; if it does, stop and ask the owner.

## Step 1: replay-v2

`python -m research.rq1.replay_v2` with the twelve categories, `rq1-candidate-v2`, seeds 80101 to
80103 and the scales frozen in `freeze-v1`. Both arms are weighted + MMR on the same requests,
candidates and labels; only level fit (last level against activity level, weight 0.20) differs.
Held-out time fold, 1,444 requests with a positive label, 1,318 of them with a level input.

| Pooled mean | With level | Without level |
|---|---|---|
| NDCG@10 | 0.4397 | 0.4497 |
| Recall@10 | 0.7323 | 0.7375 |

NDCG@10 difference: -0.0100, 95% interval -0.0204 to +0.0005 (users resampled within seed). It was
negative in all three seeds. The level shows no gain, so its serving weight is 0. This is
synthetic data with noisy level reports; it says nothing about real users. Full record:
`research/artifacts/rq1/replay-v2/manifest.json`. `freeze-v1` and `replay-v1` are unchanged.

## Step 2: serving

| | Home (`browse` absent or false) | Browse region (`browse=true`) |
|---|---|---|
| `ranker_version` | `weighted-mmr-serving-v1` | `weighted-mmr-browse-v1` |
| `feature_schema` | `rq1-candidate-v4` | `rq1-candidate-v5` |
| Interest | ordered pins (1.0, 0.7, 0.4) and booking share | active interests and booking share, never the pins |
| Distance | home area centre to venue, scale 12 km | weight 0 |
| Level | weight 0 | weight 0 |

- The other §11.1 weights keep their proportions and sum to 1. λ is 0.70.
- Distance is off in browse mode because no home place takes part in it (ADR 0027). This was not
  measured: both replay-v2 arms include distance.
- Signals follow the RQ1 replay: history is the user's confirmed bookings without hosting, and the
  soonest 200 eligible activities are ranked. `candidate_count` keeps the total before that cap.
- Candidates now also leave out activities that overlap the user's seats, and those with neither a
  seat nor waitlist room (§11.1).
- Eligibility is read again after ranking, without row locks, before impressions are stored.
- With research consent, each candidate's `signals` are stored, so a request can be replayed.
- No API, schema, migration or dependency change.

## Response time

5,000 upcoming public activities in the user's categories and area, 20,040 bookings, 4,740 eligible.
40 requests per row after 5 warm-ups, in process (no network) on the development PC with other work
running, in ms. `main` is the chronological ranker on the same data.

| Request | p50 | p95 | max | main p50 | main p95 |
|---|---|---|---|---|---|
| Home, no consent | 258 | 350 | 387 | 699 | 896 |
| Home, consent, new snapshot | 340 | 385 | 469 | 819 | 980 |
| Home, consent, reused | 81 | 99 | 106 | 69 | 79 |
| Browse, no consent | 249 | 317 | 875 | 824 | 1,234 |
| Browse, consent, new snapshot | 273 | 307 | 326 | not measured | not measured |
| Browse, consent, reused | 67 | 79 | 136 | not measured | not measured |

A list that is not reused is over 300 ms at p95 in all four cases, and at p50 for Home with a new
snapshot. Ranking 200 candidates takes about 29 ms of it. The `main` run hit its time limit before
the last two rows.

## Not in this task

- The roadmap row's offline join attribution, source and impression checks, and the retry of failed
  departure events.
- An activity whose host removed the user can still be recommended, as before, although joining it
  is refused.
