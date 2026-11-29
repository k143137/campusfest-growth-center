"""Builds growth-center/js/plan2026.js from model_2026.json: ranked bets, thresholds, prioritisation scores."""
import json
m=json.load(open('analysis/model_2026.json'))
V={b[0].split()[0]:b[2] for b in m['bets']}  # S1..S5 incremental visitors
B={b[0].split()[0]:b[1] for b in m['bets']}
bets=[
 dict(id='S1',name='Club Quota (college clubs + ambassadors)',confidence=0.8,speed=3,
  concept='Recruit fest committees / clubs across Bengaluru colleges with group-registration links, club leaderboards and a prize pool; each ambassador owns 3-5 clubs.',
  why='Best 2025 unit economics: College Partnerships 85.6% registrant show-up at ₹80 per visitor; Campus Ambassadors 75%. Bengaluru Urban has the most colleges of any district (1,148, AISHE 2023-24).',
  kpis=['clubs signed / week','registrations per club','confirm rate','cost per confirmed registrant'],
  early='>= 5 clubs signed in week 1 and >= 12 registrations per club in their first 7 days',
  scale='>= 15 clubs by week 3 and cost per confirmed <= ₹90 -> release next ₹15k tranche for 15 more clubs',change='< 8 registrations per club -> tiered prizes, pair every club with an ambassador',stop='< 6 clubs by week 3 or cost per confirmed > ₹150 -> fold budget into referrals',
  risk='Club fatigue / competing fests on same weekend; leaderboard gaming (fake sign-ups) -> pay prizes on verified check-ins only',timeline='Weeks 1-8 (peak weeks 4-7)',resources='2 ambassador leads + 25 ambassadors, ₹30k prizes + ₹15k stipends'),
 dict(id='S2',name='Show-up Engine (confirmed -> attended)',confidence=0.6,speed=5,
  concept='WhatsApp reconfirm at D-7, reminder + QR ticket at D-1 and morning-of, auto-release waitlist seats, win-back for cancellations; keep a 10% holdout to measure true lift.',
  why='After paying to acquire them, 31% of 2025 registrants never attended: 875 of 2,800 (300 never confirmed + 575 confirmed no-shows). Model: close 25% of each channel\'s no-show gap.',
  kpis=['D-7 reconfirm rate','message read rate','show-up vs 10% holdout','opt-out rate'],
  early='D-7 reconfirm rate >= 70% and read rate >= 80% within 24h',
  scale='Holdout lift >= +5 pts show-up and opt-out < 3% -> roll out to 100% + phone calls to non-responders',change='Lift 0-5 pts -> change timing, add early-entry-slot incentive',stop='Lift <= 0 or opt-out > 5% -> stop messaging, keep QR ticket only',
  risk='Message fatigue (2025: 229 opt-outs); lift only measurable after the event -> use reconfirm rate as leading proxy',timeline='Build weeks 1-2, live from D-21',resources='WhatsApp Business API (~₹11k), QR ticketing (~₹8k), 2 callers (~₹6k)'),
 dict(id='S3',name='Squad Pass referrals',confidence=0.6,speed=3,
  concept='After registering, invite 3 friends -> fast-lane entry + merch when all 3 attend; one-tap WhatsApp/Instagram share card with personal code.',
  why='Student Referrals: ₹69 per visitor and 78.6% show-up, but only 0.15 referred leads per registrant in 2025 (410 / 2,800). Target k = 0.25 with a 15% overlap haircut vs Club Quota.',
  kpis=['share rate of new registrants','k = referred registrants per registrant','referred show-up','reward cost per referred visitor'],
  early='>= 20% of new registrants share within 7 days',
  scale='k >= 0.20 and referred show-up >= 70% -> add a second reward tier',change='k 0.10-0.20 -> simplify to 2 friends / instant reward',stop='k < 0.08 after 2 weeks or reward cost > ₹150 per referred visitor',
  risk='Overlap with Club Quota (same friend groups) -> attribution by referral code first',timeline='Weeks 2-9',resources='₹30k rewards/merch, share-card design, 1 owner'),
 dict(id='S4',name='Form-completion recovery',confidence=0.5,speed=5,
  concept='One-page form with WhatsApp-OTP autofill; 1h + 24h nudges to identified people who started but did not finish; "register a friend" option.',
  why='2025: 3,500 identified campaign leads -> 3,075 started a form -> 2,800 registered: 275 abandoners + 425 never started. Recover 35% / 10%.',
  kpis=['starter -> registrant %','recovered registrations / week','drop-off step'],
  early='48h recovery rate on the first 100 abandoners >= 25%',
  scale='Recovery >= 25% -> extend nudges to never-started leads',change='10-25% -> shorter form, new nudge copy',stop='< 10% recovery after 2 weeks',
  risk='Small absolute pool; nudges can annoy -> max 2 nudges',timeline='Weeks 1-2 build, always-on',resources='₹10k tooling, 1 engineer-week'),
 dict(id='S5',name='Walk-in + Day-2 friend pass',confidence=0.4,speed=2,
  concept='Hostel/PG cluster activations within 5 km of the venue, on-spot registration kiosks; every Day-1 attendee gets a Day-2 friend pass.',
  why='2025 had 125 walk-ins (6% of visitors) with no campaign spend; Day-2 admitted 1,345 uniques vs 1,430 on Day-1 -> spare Day-2 capacity.',
  kpis=['Day-1 walk-ins','friend-pass redemptions','gate wait time'],
  early='>= 300 kiosk interest scans in the final week',
  scale='Day-1 walk-ins >= 120 -> push friend pass harder for Day-2',change='Redemptions < 10% -> group discount at gate',stop='Day-1 walk-ins < 50 -> move staff to gate throughput',
  risk='Signal arrives only on event days; gate congestion',timeline='Week 8 -> event',resources='₹25k kiosks/promoters, 6 volunteers'),
]
maxE=max(V[b['id']]*b['confidence'] for b in bets)
for b in bets:
    b['budget']=B[b['id']]; b['visitors']=V[b['id']]
    b['expected_visitors']=round(b['visitors']*b['confidence'])
    b['cav_per_1k']=round(b['visitors']*b['confidence']/b['budget']*1000,1)
maxC=max(b['cav_per_1k'] for b in bets)
for b in bets:
    b['score']=round(0.5*b['expected_visitors']/maxE+0.3*b['cav_per_1k']/maxC+0.2*b['speed']/5,2)
bets.sort(key=lambda b:-b['score'])
dec=['DOUBLE DOWN','DOUBLE DOWN','INVEST (cheap)','INVEST, gated','TEST small']
for i,b in enumerate(bets): b['rank']=i+1; b['decision']=dec[i]
plan=dict(city='Bengaluru',why_city=['Bengaluru Urban has the most colleges of any Indian district (1,148 in AISHE 2023-24; 1,106 in 2021-22) -> deepest pool of clubs to recruit','Young, digitally active student and early-career population -> cheap peer/referral reach; dense hostel/PG clusters for walk-ins','Pre-monsoon April weather suits a 2-day open-air fest; strong startup ecosystem helps sponsor-funded activations'],
 actual_2025=m['actual_2025'],base=m['base'],base_channels=m['base_channels'],stretch=m['stretch'],capacity=m['capacity'],bets=bets,bet_budget=m['bet_budget'],cut_saving=m['cut_saving'],cut_visitor_loss=m['cut_visitor_loss'],
 framework='Score = 0.5 x expected incremental visitors (impact x confidence, normalised) + 0.3 x confidence-adjusted visitors per ₹1k (normalised) + 0.2 x speed-to-signal / independence (1-5)',
 deprioritised=[dict(name='Broad Paid Social prospecting',why='34% of 2025 spend, 50% show-up, ₹274 per visitor; 117 of 229 opt-outs (51%). Keep retargeting only, kill-switch at cost per registrant > ₹150.'),
   dict(name='Creator Partners at scale',why='₹337 per visitor, 50% show-up. Keep a ₹8-12k micro-creator test with per-creator codes.'),
   dict(name='Nurture email blasts',why='Registrants who got nurture emails attended at 69.0% vs 68.7% without — no measurable difference.'),
   dict(name='Celebrity headline act',why='Large fixed cost, unproven incremental footfall, and venue capacity (~5,000 uniques) caps the upside.')],
 assumptions=dict(elasticity=0.35,venue_cap_per_day=3500,no_show_gap_closed=m['gap_close'],walkins_stretch=300,referral_k_target=0.25),
 sources=['CampusFest 2025 dataset (RISA, synthetic) — all 2025 rates','AISHE (Ministry of Education) district college counts, as reported by Deccan Herald / Siasat'])
open('./js/plan2026.js','w').write('/* Generated by analysis/build_plan.py from analysis/model_2026.json. 2026 plan = assumptions; 2025 numbers = dataset actuals. */\nwindow.PLAN_2026='+json.dumps(plan,indent=1,ensure_ascii=False)+';\n')
for b in bets: print(b['rank'],b['id'],b['decision'],b['visitors'],b['expected_visitors'],b['budget'],b['cav_per_1k'],b['score'])
