import pandas as pd
pd.set_option('display.width',250)
X=pd.read_excel('data/original/Attendee_Dataset.xlsx',sheet_name=None)
D=X['Daily Marketing'].drop_duplicates('activity_id'); P=X['People']; IE=X['Interest and Engagement'].drop_duplicates('interaction_id')
R=X['Registrations']; RH=X['Registration History'].drop_duplicates('history_id'); C=X['Check-ins'].drop_duplicates('event_id')
ext=set(P[P.person_type=='external'].person_id)
V=C[(C.result=='admitted')&(C.verification=='verified')&C.person_id.isin(ext)]
vis=set(V.person_id)
fin=RH.sort_values(['effective_at','history_id']).groupby('registration_id').tail(1)
fin['att']=fin.person_id.isin(vis); print('attend by final status\n',fin.groupby('status').att.agg(['count','sum','mean']))
# status transitions
print(RH.groupby('registration_id').status.apply(lambda s:'>'.join(s)).value_counts().head(12))
# engagement → attendance among registrants
regp=set(R.person_id)&ext
for et in IE.event_type.unique():
    s=set(IE[IE.event_type==et].person_id)&regp
    o=regp-s
    print(f'{et:26s} has={len(s):5d} att={len(s&vis)/max(len(s),1):.3f}  without={len(o&vis)/max(len(o),1):.3f}')
# lead->registration conversion by campaign and time to register
m=R.merge(P[['person_id','first_seen_at']],on='person_id'); m['days']=(m.registered_at-m.first_seen_at).dt.days
print(m.groupby('campaign_name').days.describe()[['mean','50%']])
# weekly pacing
R['wk']=R.registered_at.dt.to_period('W'); print(R[R.person_id.isin(ext)].groupby('wk').size().to_string())
D['wk']=D.activity_date.dt.to_period('W'); print(D.groupby('wk')[['marketing_spend_inr','clicks','registration_starts']].sum().to_string())
print(D[D.marketing_spend_inr<0][['campaign_name','activity_date','marketing_spend_inr','platform']])
print(D[D.platform=='marketing ledger adjustment'][['campaign_name','activity_date','marketing_spend_inr']])
# day split, repeat visitors, manual-only
print('day1',V[V.occurred_at.dt.day==12].person_id.nunique(),'day2',V[V.occurred_at.dt.day==13].person_id.nunique(),'both',len(set(V[V.occurred_at.dt.day==12].person_id)&set(V[V.occurred_at.dt.day==13].person_id)))
sc=set(V[V.source=='scanner'].person_id); mn=set(V[V.source=='manual'].person_id); print('scanner',len(sc),'manual',len(mn),'manual only',len(mn-sc))
print('admitted non-external', C[(C.result=='admitted')&~C.person_id.isin(ext)].person_id.nunique())
print('denied persons',C[C.result=='denied'].person_id.nunique(),'pending', C[C.result=='pending'].person_id.nunique(), 'pending later admitted', len(set(C[C.result=='pending'].person_id)&vis))
print('hour dist', V.occurred_at.dt.hour.value_counts().sort_index().to_dict())
# opt-outs by campaign; email funnel
print(IE.groupby(['campaign_name','event_type']).person_id.nunique().unstack(fill_value=0).to_string())
# CTR, session->start per campaign
g=D.groupby('campaign_name')[['impressions','clicks','reported_reach','landing_page_sessions','registration_starts','marketing_spend_inr']].sum()
g['ctr']=g.clicks/g.impressions; g['sess_per_click']=g.landing_page_sessions/g.clicks; g['start_per_sess']=g.registration_starts/g.landing_page_sessions; print(g.round(3).to_string())
# waitlisted people who attended / cancelled who attended
print(D.groupby(['campaign_name','platform']).size())
print('walk-in people',len(P[P.first_touch_source=='walk_in']), 'their first_seen', P[P.first_touch_source=='walk_in'].first_seen_at.dt.date.value_counts().to_dict())
