# CampusFest Growth Center — RISA Labs Growth APM Assignment

**Challenge chosen:** A, Attendee Growth (maximise people who actually attend).
**City:** Bengaluru.
**Author:** Kamal Singh, IIT (BHU) Varanasi

| Deliverable | Where |
|---|---|
| 3-slide strategy PDF | `docs/Growth_Strategy_3_Slides.pdf` (source: `docs/slides.html`) |
| Working product (dashboard + campaign/task manager + AI copilot) | this folder. Deploy link: **https://campusfest-growth-center-neon.vercel.app** |
| Analysis and model code | `analysis/*.py` |
| Original dataset (for chatbot testing) | `data/original/Attendee_Dataset.xlsx` (bundled as `data/seed.json`) |

---

## 1. What the product does

A single-page "command center" that runs on the provided CampusFest 2025 attendee dataset.

| Requirement | How it is met |
|---|---|
| **1. Measure performance** | **Overview** tab: full funnel (impressions → clicks → identified → form-started → registered → confirmed → verified visitors), targets vs actuals using the target version active on that date, budget vs spend, conversion rates, blended CPL/CPR/CPV, and a projection with stated assumptions. **Campaigns** tab: 20 KPIs per campaign, sortable. A global **as-of date slider** recomputes every number as a point-in-time snapshot. |
| **2. Diagnose performance** | **Diagnose** tab: people lost per funnel stage (bottleneck), rule-based alerts with evidence (cost ≥ 1.5× median, show-up 10 pts below average, weak lead→reg, opt-out > 8%, over budget, pacing gap), a "what's working" list, a trend explorer for 18 metrics by campaign (daily/weekly), and an engagement → attendance comparison. |
| **3. Support decisions** | **Decide** tab: SCALE / KEEP / CHANGE / STOP board with explicit thresholds; budget-reallocation simulator (diminishing returns, checked against remaining budget, can be saved as plan budgets). **2026 Plan** tab: live channel model plus the five ranked bets with their scale/stop rules. |
| **4. Manage execution** | **Campaigns & Tasks** tab: edit owner, status, planned budget, registration/visitor targets and end date per campaign; create new campaigns; full task CRUD (owner, due date, priority, status, notes, source); overdue detection against the as-of date; activity log. **Data** tab: edit, add or delete any source row, upload a changed .xlsx, reset, export. Every change persists (IndexedDB) and immediately updates all analytics and the chatbot. |
| **5. AI Growth Analyst & Copilot** | Gemini function-calling agent with **16 tools** that run the same engine on the current data (see §5). Supports follow-up questions, shows which tools it used, drafts tasks and campaign changes as **confirmation cards** (nothing is saved without a click), and says when the data cannot answer. |

### Demonstrated end-to-end workflow (insight → action)
1. Ask: *"Which campaigns should we scale or cut, and why?"* The copilot calls `get_recommendations` and `get_campaign_metrics`. It answers that Paid Social costs ₹274 per verified visitor vs a ₹97 median, with 50% show-up, and recommends a cut.
2. Follow-up: *"What happens if we move ₹20,000 from Paid Social to Student Referrals?"* It calls `simulate_budget_shift` and reports the net change in visitors, labelled as a model estimate.
3. Then: *"Create a task for Arjun to do that by Friday."* It calls `propose_task`, which shows a card. The user clicks **Confirm**. Task T-009 appears in Campaigns & Tasks and in the activity log, and the model is told it was confirmed.
4. Ask: *"What is the attendance rate by age group?"* It says age is not in the data (via `get_data_catalog` / a `query_data` field error) and offers the closest proxy (attendance by campaign or by engagement).

---

## 2. Data handling (sourced facts)

Source: `Attendee Dataset.xlsx` (synthetic CampusFest 2025, 12–13 Apr 2025, records 15 Jan–20 Apr 2025). The engine (`js/engine.js`) applies the dataset's own rules:

- **Point-in-time snapshots:** the selected date means end of day IST. ISO timestamps are compared so no later outcome leaks into an earlier snapshot.
- **Deduplication by stable ID:** daily marketing had 2 duplicates, registration history 4, check-ins 20.
- **Latest full-state version per `registration_id`** is used for status.
- **Goals count distinct external people.** 40 internal, 10 staff and 10 test identities are excluded. Visitors = `admitted` + `verified` only; denied (50) and pending/unverified (30) scans are excluded. Scanner + manual records are deduped per person.
- **Attribution:** leads by `people.first_campaign_id`; registrants by the registration's `campaign_id` (recorded acquisition source); visitors through their registration. Walk-ins (no registration) are unattributed.
- **Spend** = net ledger, so negative rows are vendor credits (−₹2,000 Creators, −₹500 Referrals posted after the event).
- **Anonymous counts** (impressions, sessions, form-starts, summed reach) are treated as events, never as people.

**Verification:** `analysis/reference_metrics.py` is an independent pandas implementation. The JS engine matches it exactly at 2025-03-14, 04-11, 04-12 and 04-20 (all funnel, status, spend and per-campaign numbers). Uploading the original .xlsx through the UI reproduces `seed.json` with 0 timestamp differences.

### Key 2025 findings (as of 2025-04-20)
| Metric | Actual | Goal (revised plan, 15 Mar) |
|---|---|---|
| Identified external people | 3,625 | 3,600 ✅ |
| External registrants | 2,800 | 3,200 ❌ (87.5%) |
| Verified external visitors | 2,050 (incl. 125 walk-ins) | 2,200 ❌ (93.2%) |
| Spend | ₹2,74,000 | ₹3,00,000 budget (91%) |

| Campaign | Spend | Registrants | Visitors | Show-up (visitors / registrants) | ₹ per visitor |
|---|---|---|---|---|---|
| College Partnerships | ₹31,000 | 450 | 385 | 85.6% | 80 |
| Student Referrals | ₹19,000 | 350 | 275 | 78.6% | 69 |
| Organic Search | ₹14,000 | 250 | 195 | 78.0% | 72 |
| Community Groups | ₹16,000 | 200 | 165 | 82.5% | 97 |
| Campus Ambassadors | ₹42,000 | 520 | 390 | 75.0% | 108 |
| Paid Social | ₹93,000 | 680 | 340 | 50.0% | 274 |
| Creator Partners | ₹59,000 | 350 | 175 | 50.0% | 337 |

Other evidence used in the strategy:
- 31% of registrants (875) never attended: 300 never ended confirmed, plus 575 confirmed no-shows. Confirmed → attended was 77%.
- 3,500 campaign leads → 3,075 started a form → 2,800 registered.
- Nurture emails show no attendance difference (69.0% with vs 68.7% without).
- Registrants who submitted a question attended at 79% vs 68%.
- Paid Social produced 117 of the 229 opt-outs.
- Day 1 had 1,430 unique visitors, Day 2 had 1,345, and 725 came both days. Peak hour was 456 admissions.
- The registration goal was raised on 15 Mar (2,800 → 3,200) while weekly spend fell in late March.

---

## 3. 2026 growth model: assumptions and calculations

Code: `analysis/model_2026.py` → `model_2026.json`, then `analysis/build_plan.py` → `js/plan2026.js`.

**Base case (2,676 visitors, ₹2.92L).** This is reallocation only and uses each channel's observed 2025 rates.
- CPL₂₀₂₆ = CPL₂₀₂₅ × (leads₂₀₂₆ / leads₂₀₂₅)^0.35. *(A: diminishing-returns elasticity 0.35, so doubling leads raises CPL by 27%.)*
- Registrants = leads × 2025 lead→registrant rate. Visitors = registrants × 2025 registrant→visitor rate. Then add 125 walk-ins (2025 actual).
- Leads: College Partnerships 1,000; Ambassadors 850; Referrals 700; Organic 400; Community 350; Paid Social 480; Creators 250.
- Totals: 4,030 leads → 3,379 registrants → 2,551 + 125 = **2,676**. ₹2,92,434 → ₹109 per visitor.

**Stretch (3,720 visitors, ₹3.95L).** Base + five bets, applied in sequence so overlaps are not double-counted.
| Bet | Mechanism (assumption) | +Visitors | Budget |
|---|---|---|---|
| S1 Club Quota | +500 group leads at College Partnerships rates (90% reg, 85.6% show) | 385 | ₹45k |
| S2 Show-up Engine | closes 25% of each channel's no-show gap: show' = s + (1−s)×0.25 | 250 | ₹25k |
| S3 Squad Pass | referral k 0.146 → 0.25, 15% overlap haircut with S1 (337 leads) | 226 | ₹30k |
| S4 Form recovery | recover 35% of abandoners + 10% of never-started (scaled to 2026 volume) | 146 | ₹10k |
| S5 Walk-in + Day-2 pass | walk-ins 125 → 300 | 175 | ₹25k |
| Funding cuts | Paid Social 480→300 leads, Creators 250→120 | −138 | −₹32k |

2,676 + 385 + 250 + 226 + 146 + 175 − 138 = **3,720**. Spend = 2,92,434 + 1,35,000 − 32,095 = ₹3,95,339. The extra ₹1.03L over the base case buys +1,044 attendees, about ₹99 per extra attendee (2025 average: ₹134).

**Sensitivity (does the target survive bad assumptions?).** I re-ran the same model logic with the three most uncertain assumptions moved one at a time, then all together. The re-run reproduces the base and stretch numbers above exactly at the planned values.

| Assumption (planned value) | Range tested | Base attendees | Stretch attendees | Stretch spend |
|---|---|---|---|---|
| CPL elasticity (0.35) | 0.2 – 0.7 | 2,676 (no change) | 3,720 (no change) | ₹3.85L – ₹4.30L |
| Show-up gap closed by S2 (25%) | 10% – 35% | 2,676 | 3,586 – 3,809 | ₹3.95L |
| Walk-ins with S5 (300) | 125 – 300 | 2,676 | 3,545 – 3,720 | ₹3.95L |
| All three at their worst | 0.5 · 10% · 125 | 2,676 | **3,411** | ₹4.08L (₹120 / attendee) |

- Elasticity only changes cost, because volumes are planned in leads. Doubling a channel's leads raises its CPL by 15% at 0.2, 27% at 0.35 and 62% at 0.7. Base-case spend ranges from ₹2.82L to ₹3.24L; at 0.5 it is ₹3.04L, 1% over the ₹3.0L budget. So if early CPLs come in high, we trim Ambassador volume first.
- Even with every assumption at its worst, the stretch case is +66% vs 2025 and cheaper per attendee (₹120 vs ₹134).
- To reproduce, change `ELASTICITY`, `GAP_CLOSE` or `walkins` in `analysis/model_2026.py` and re-run it.

**Capacity check (A: venue cap 3,500 uniques per day).** In 2025, Day-1 uniques were 69.8% of all uniques, so the ceiling is ≈ 5,017. The stretch case puts 2,595 on Day-1. Scaling the 2025 peak hour (456 admissions) to the stretch volume gives 827 per hour, which needs 6 scanner lanes at about 150 per hour each.

**Prioritisation framework.** Score = 0.5 × expected incremental visitors (impact × confidence, normalised) + 0.3 × confidence-adjusted visitors per ₹1k (normalised) + 0.2 × speed-to-signal / independence (1–5).
Result: S1 0.90 > S2 0.69 > S4 0.62 > S3 0.53 > S5 0.31.
Confidence values (0.8 / 0.6 / 0.5 / 0.6 / 0.4) and speed scores are judgement calls.
Why these weights: impact gets half the weight because the goal is attendees, not efficiency. Efficiency (attendees per ₹1k) gets 0.3 because the budget is fixed. Speed-to-signal gets 0.2 because a fest happens once a year, so bets that show a result in weeks 1–2 leave time to re-allocate. Confidence follows evidence strength: S1 scales the best 2025 channel (0.8); S5's kiosks and Day-2 pass have no 2025 precedent (0.4).

**Thresholds** (slide 3, and in the app) are anchored on 2025 baselines: ₹97 median cost per visitor, 89% confirm rate, 77% confirmed show-up, ₹137 Paid Social CPR.

**City research (Bengaluru), and how it changes the plan:**
- **Most colleges of any Indian district:** 1,148 (AISHE 2023-24) and 1,106 (AISHE 2021-22). This gives the club channel the most room to grow. Sources: [Deccan Herald](https://www.deccanherald.com/india/bangalore-urban-district-tops-list-with-highest-number-of-colleges-1186213.html), [Siasat](https://www.siasat.com/no-of-colleges-in-each-district-in-india-know-where-hyderabad-stands-2965076).
- **Colleges are small:** Karnataka averages 433 students per college vs 670 nationally, and has 69 colleges per lakh people aged 18–23, the highest in India (AISHE 2023-24). Club Quota therefore targets many clubs rather than a few big campuses. Source: [Deccan Herald](https://www.deccanherald.com/education/karnataka-continues-to-record-highest-college-density-in-india-past-5-years-aishe-report-4067791).
- **April is peak summer heat in Bengaluru:** IMD's long-term April average high is 34.1°C (April 2026 averaged 35.2°C). The plan uses shaded zones, an evening-weighted line-up and water points; heat is listed as a walk-in risk. Source: [Deccan Herald](https://www.deccanherald.com/india/karnataka/bengaluru/april-2026-a-month-of-sharp-weather-swings-for-bengaluru-3987056).
- **Competing college fests in the same window:** for example, PES University's Aatmatrisha (3–4 Apr 2026) and Presidency University's Invincia (10–11 Apr 2026); CampusFest 2025 ran on 12–13 Apr. Hence the week-3 gate to lock club commitments early. Sources: [Internshala listing](https://internshala.com/competitions/aatmatrisha-2026/), [District listing](https://www.district.in/events/invincia-2026-apr11-2026-buy-tickets).
- Check the AISHE portal (aishe.gov.in) for official figures, and confirm 2027 fest dates with each college.

**Simulated (not from the dataset), and labelled in the UI:** per-campaign planned budgets (a split of ₹3L), per-campaign targets, campaign statuses, and the 8 seed tasks. All 2026 volumes are assumptions.

---

## 4. Architecture

```
campusfest-growth-center/
  index.html          single page, no build step (Chart.js + SheetJS from cdnjs)
  css/styles.css      light/dark theme, responsive
  js/engine.js        metric engine: snapshot, series, diagnose, recommend, simulate, query
  js/store.js         IndexedDB persistence + simulated management seed
  js/copilot.js       Gemini tool definitions, tool executor, agent loop, system prompt
  js/app.js           UI: 7 tabs, editors, upload, chat panel, confirmation cards
  js/plan2026.js      generated 2026 plan
  data/seed.json      original dataset converted from xlsx (raw rows; engine dedupes)
  api/chat.py         Vercel Python serverless proxy (keeps GEMINI_API_KEY server-side)
  serve.py            local server: static files + same /api/chat proxy
```
The dashboard and the copilot share one engine, so they can never disagree. When the data changes, `Engine.prepare` runs again and every view and tool sees the new data.

## 5. AI copilot design

- **Tools:** `get_overview`, `get_campaign_metrics`, `get_time_series`, `compare_snapshots`, `get_diagnosis`, `get_recommendations`, `get_engagement_impact`, `get_event_attendance` (per-day / per-hour / gate questions), `simulate_budget_shift`, `query_data` (safe generic filter / group-by / aggregate over every table, for unfamiliar questions), `list_tasks`, `get_data_catalog` (includes an explicit "not available" list), `get_plan_2026`, `calculate` (exact arithmetic), `propose_task`, `propose_campaign_change`.
- **Grounding rules (system prompt):** every number must come from a tool result, and derived figures must go through `calculate`. Evidence, inference and assumption are labelled. Causal claims are not allowed. If data is missing, say so and offer a proxy. Write actions are only proposed.
- **Follow-ups:** the conversation history, including tool calls and results, is kept for the session. Visible messages persist across reloads.
- **Execution with confirmation:** proposals render as cards. On **Confirm** the task or campaign change is saved, logged, and the model is told about it.
- No hardcoded answers: the browser executes every tool call against live data.

## 6. Setup

**Local**
```bash
git clone https://github.com/k143137/campusfest-growth-center.git
cd campusfest-growth-center
echo "GEMINI_API_KEY=your_key" > .env      # gitignored; serve.py loads it (or paste a key in ⚙ Copilot settings)
python3 serve.py
# open http://localhost:8000
```
**Deploy (free):** push this repository to GitHub → import into Vercel (framework: Other, no build command) → add the env var `GEMINI_API_KEY` (optionally `GEMINI_MODEL`). Vercel serves the static files and `api/chat.py` automatically.
Get a free key at https://aistudio.google.com/apikey. Default model is `gemini-3.5-flash-lite` (≈1–10 s per answer). On the free tier, `gemini-3.5-flash` / `3.6-flash` took 20–45 s per call in testing, so they are optional in ⚙ settings. `vercel.json` raises the function timeout to 60 s.

**Testing with changed data:** use ⛁ Data to edit rows, change targets or upload a modified workbook with the same sheet names. Use "Reset to original data" to restore.

## 7. Tools used
- Claude Code (Anthropic) wrote the code, analysis and slides. I reviewed and verified the outputs as described in §2.
- Python 3.9 + pandas/openpyxl (analysis), Chart.js 4.4.1, SheetJS 0.18.5, Google Gemini API (free tier), Vercel (hosting), headless Chrome (slide PDF).
- No templates reused; all code is original to this submission.

## 8. Known limitations
- **Copilot tested live** (gemini-3.5-flash-lite): scale/cut question, a budget-shift follow-up, creating a task through the confirm card, an "age group" question (correctly answered that the data does not have it), per-day attendance (1,430 / 1,345, 725 both days), and a changed visitor goal (2,200 → 2,500, gap −450). The lite model can still pick a weak query: one early test gave wrong per-day counts through `query_data`. I then added the `get_event_attendance` tool, date-format tolerance and non-additivity warnings, and re-ran the question to get the correct answer. Always check the "Data used" trace.
- Persistence is per browser (IndexedDB). There is no multi-user sync or auth. Export/import JSON is the hand-off. Supabase would be the next step for shared state.
- Attribution is single-touch, as recorded in the source. No holdouts exist in 2025 data, so no causal lift can be computed. The engagement comparison is correlational.
- Projections before the event use a run-rate and a show-rate assumption (editable in ⛁ Data). The simulator's elasticity is an assumption.
- The 2026 model's volumes, confidence values and bet uplifts are judgement-based. Capacity (3,500/day) is assumed.
- Mobile layout is usable but optimised for desktop.
