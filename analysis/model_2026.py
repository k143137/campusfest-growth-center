"""CampusFest 2026 (Bengaluru) attendee growth model.
SOURCED = CampusFest 2025 dataset actuals (as of 2025-04-20). ASSUMED = labelled planning assumptions."""
import json
# ---- SOURCED: 2025 channel actuals (leads = identified external people by first campaign; regs = distinct external registrants by acquisition campaign;
# visitors = distinct external admitted+verified, joined via registration campaign; spend = net ledger INR)
A25={'College Partnerships':(500,450,385,31000),'Campus Ambassadors':(600,520,390,42000),'Student Referrals':(410,350,275,19000),
     'Organic Search':(290,250,195,14000),'Community Groups':(250,200,165,16000),'Paid Social':(960,680,340,93000),'Creator Partners':(490,350,175,59000)}
WALKIN25=125
ELASTICITY=0.35   # ASSUMED: CPL rises with scale: CPL26 = CPL25 * (L26/L25)^0.35
# ---- BASE CASE (budget ~Rs3.0L, same approved budget as 2025 revised plan; reallocation only; 2025 conversion rates)
BASE_LEADS={'College Partnerships':1000,'Campus Ambassadors':850,'Student Referrals':700,'Organic Search':400,'Community Groups':350,'Paid Social':480,'Creator Partners':250}
def chan(name,L):
    l,r,v,s=A25[name]; cpl=s/l*(L/l)**ELASTICITY; regs=L*r/l; vis=regs*v/r
    return dict(channel=name,leads=L,cpl=round(cpl,1),spend=round(L*cpl),lead_to_reg=round(r/l,3),show_rate=round(v/r,3),regs=round(regs),visitors=round(vis))
base=[chan(n,L) for n,L in BASE_LEADS.items()]
B=dict(spend=sum(c['spend'] for c in base),leads=sum(c['leads'] for c in base),regs=sum(c['regs'] for c in base),
       visitors=sum(c['visitors'] for c in base)+WALKIN25)
B['cpv']=round(B['spend']/B['visitors'],1)
# ---- STRETCH: base + 5 bets, applied sequentially so overlaps are not double counted
show_base=sum(c['visitors'] for c in base)/B['regs']           # blended registrant->visitor in base mix
s=[]
# S1 Club Quota: +500 group leads via partner-college clubs & ambassadors (2025 CP rates: 90% reg, 85.6% show) ASSUMED volume
s1_regs=500*0.90; s.append(('S1 Club Quota (college clubs + ambassadors)',45000,s1_regs,0))
# S3 Squad Pass: referral leads per registrant 0.146 (2025: 410/2800) -> 0.25 ASSUMED; 15% overlap haircut with S1
s3_leads=(0.25-410/2800)*(B['regs']+s1_regs)*0.85; s3_regs=s3_leads*350/410; s.append(('S3 Squad Pass referrals',30000,s3_regs,0))
# S4 Form-completion recovery: 2025 abandon 275/3075 starters (8.9%), never-started 425/3500 leads. Recover 35% / 10% ASSUMED
lead_scale=(B['leads']+500+s3_leads)/3500
s4_regs=(275*0.35+425*0.10)*lead_scale; s.append(('S4 Form-completion recovery',10000,s4_regs,0))
regs_total=B['regs']+s1_regs+s3_regs+s4_regs
# S2 Show-up Engine: close GAP_CLOSE of each registrant's no-show gap (ASSUMED 25%): show' = s + (1-s)*0.25.
# 2025 evidence: 875 of 2,800 registrants (31%) never attended. Gap-closure avoids pushing high-show channels above ~90%.
GAP_CLOSE=0.25
# S5 Walk-in + Day-2 friend pass: walk-ins 125 -> 300 ASSUMED
walkins=300
v1=s1_regs*0.856; v3=s3_regs*(275/350); v4=s4_regs*show_base
pre_s2_regs={'base':B['regs'],'s1':s1_regs,'s3':s3_regs,'s4':s4_regs}
pre_s2=sum(c['visitors'] for c in base)+v1+v3+v4
# S2 adds (1-s)*GAP_CLOSE per registrant, channel by channel
v2=sum(c['regs']*(1-c['show_rate'])*GAP_CLOSE for c in base)+s1_regs*(1-0.856)*GAP_CLOSE+s3_regs*(1-275/350)*GAP_CLOSE+s4_regs*(1-show_base)*GAP_CLOSE
v5=walkins-WALKIN25
# reallocation that funds the bets (ASSUMED): Paid Social -> retargeting only (480->300 leads), Creators -> micro-creator test (250->120)
cut=[chan('Paid Social',300),chan('Creator Partners',120)]
old={c['channel']:c for c in base}
cut_saving=sum(old[c['channel']]['spend']-c['spend'] for c in cut); cut_vis_loss=sum((old[c['channel']]['regs']-c['regs'])*(c['show_rate']+(1-c['show_rate'])*GAP_CLOSE) for c in cut)
bets=[('S1 Club Quota',45000,round(v1)),('S2 Show-up Engine',25000,round(v2)),('S3 Squad Pass referrals',30000,round(v3)),('S4 Form-completion recovery',10000,round(v4)),('S5 Walk-in + Day-2 friend pass',25000,round(v5))]
bet_budget=sum(b[1] for b in bets)
S=dict(leads=B['leads']+500+round(s3_leads)-sum(old[c['channel']]['leads']-c['leads'] for c in cut),spend=B['spend']+bet_budget-cut_saving, visitors=round(B['visitors']+v1+v2+v3+v4+v5-cut_vis_loss), regs=round(regs_total-sum(old[c['channel']]['regs']-c['regs'] for c in cut)))
S['cpv']=round(S['spend']/S['visitors'],1)
# capacity check (SOURCED 2025: visitor-days/unique = 2775/2050, day-1 share of uniques = 1430/2050, peak hour admissions 456)
vd_ratio=2775/2050; d1_share=1430/2050; CAP_PER_DAY=3500   # ASSUMED venue cap per day
cap=dict(day1_expected=round(S['visitors']*d1_share),cap_per_day=CAP_PER_DAY,max_uniques_at_cap=round(CAP_PER_DAY/d1_share),
         visitor_days=round(S['visitors']*vd_ratio),peak_hour=round(456*S['visitors']/2050),scanner_lanes_needed=-(-round(456*S['visitors']/2050)//150))
out=dict(base_channels=base,base=B,bets=bets,bet_budget=bet_budget,cut_saving=cut_saving,cut_visitor_loss=round(cut_vis_loss),stretch=S,capacity=cap,
         show_base=round(show_base,3),gap_close=GAP_CLOSE,s3_leads=round(s3_leads),actual_2025=dict(visitors=2050,regs=2800,leads=3625,spend=274000,cpv=round(274000/2050,1)))
print(json.dumps(out,indent=1))
json.dump(out,open('analysis/model_2026.json','w'),indent=1)
