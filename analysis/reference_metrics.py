"""Reference (ground-truth) metric engine in pandas. Used to verify the web app's JS engine."""
import pandas as pd, sys, json
X=pd.read_excel('data/original/Attendee_Dataset.xlsx',sheet_name=None)
D=X['Daily Marketing'].drop_duplicates('activity_id'); P=X['People']; IE=X['Interest and Engagement'].drop_duplicates('interaction_id')
R=X['Registrations'].drop_duplicates('registration_id'); RH=X['Registration History'].drop_duplicates('history_id'); C=X['Check-ins'].drop_duplicates('event_id'); T=X['Targets']
ext=set(P[P.person_type=='external'].person_id)
def snap(date):
    end=pd.Timestamp(date)+pd.Timedelta(hours=23,minutes=59,seconds=59)
    t=T[T.effective_at<=end].sort_values('effective_at').iloc[-1]
    people=P[(P.first_seen_at<=end)&P.person_id.isin(ext)]
    regs=R[(R.registered_at<=end)&R.person_id.isin(ext)]
    rh=RH[RH.effective_at<=end].sort_values(['effective_at','history_id']).groupby('registration_id').tail(1)
    rh=rh[rh.registration_id.isin(regs.registration_id)]
    ch=C[(C.occurred_at<=end)&(C.result=='admitted')&(C.verification=='verified')&C.person_id.isin(ext)]
    d=D[D.activity_date<=pd.Timestamp(date)]
    out=dict(date=date,target=t.target_version,
      identified=people.person_id.nunique(), identified_goal=int(t.identified_external_people_goal),
      registrants=regs.person_id.nunique(), registrations=len(regs), reg_goal=int(t.registration_goal),
      status=rh.status.value_counts().to_dict(),
      visitors=ch.person_id.nunique(), visitor_goal=int(t.unique_external_visitors_goal),
      spend=int(d.marketing_spend_inr.sum()), budget=int(t.marketing_budget_inr),
      impressions=int(d.impressions.sum()), clicks=int(d.clicks.sum()), sessions=int(d.landing_page_sessions.sum()), reg_starts_anon=int(d.registration_starts.sum()))
    # per campaign
    camp=[]
    for cid,cn in X['Campaigns'][['campaign_id','campaign_name']].values:
        pr=people[people.first_campaign_id==cid]; rg=regs[regs.campaign_id==cid]
        st=rh[rh.campaign_id==cid].status.value_counts().to_dict()
        vis=ch[ch.registration_id.isin(rg.registration_id)].person_id.nunique()
        vis_c=ch[ch.campaign_id==cid].person_id.nunique()
        dd=d[d.campaign_id==cid]; sp=int(dd.marketing_spend_inr.sum())
        camp.append(dict(c=cn,leads=pr.person_id.nunique(),regs=rg.person_id.nunique(),confirmed=st.get('confirmed',0),cancel=st.get('cancelled',0),wait=st.get('waitlisted',0),
            visitors_by_reg=vis,visitors_by_checkin_campaign=vis_c,spend=sp,impr=int(dd.impressions.sum()),clicks=int(dd.clicks.sum()),sessions=int(dd.landing_page_sessions.sum()),
            cpl=round(sp/max(pr.person_id.nunique(),1),1),cpr=round(sp/max(rg.person_id.nunique(),1),1),cpv=round(sp/max(vis,1),1),show=round(vis/max(rg.person_id.nunique(),1),3)))
    out['campaigns']=camp
    out['walkin_visitors']=ch[ch.registration_id.isna()].person_id.nunique()
    out['unattributed_checkin_visitors']=ch[ch.campaign_id.isna()].person_id.nunique()
    return out
if __name__=='__main__':
    for dt in sys.argv[1:] or ['2025-03-14','2025-04-11','2025-04-12','2025-04-20']:
        o=snap(dt); cs=o.pop('campaigns'); print(json.dumps(o,default=str)); print(pd.DataFrame(cs).to_string())
