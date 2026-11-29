"""Convert the original Attendee Dataset.xlsx into the app's seed.json (raw rows, ISO strings).
Dedup is NOT done here on purpose: the app's engine dedups by stable IDs so uploaded/changed data gets the same treatment."""
import pandas as pd, json, sys
src=sys.argv[1] if len(sys.argv)>1 else 'data/original/Attendee_Dataset.xlsx'
X=pd.read_excel(src,sheet_name=None)
cols={
 'Event':None,'Targets':None,'Campaigns':None,
 'Daily Marketing':['activity_id','campaign_id','activity_date','impressions','clicks','reported_reach','landing_page_sessions','registration_starts','marketing_spend_inr','platform'],
 'People':['person_id','person_type','first_seen_at','first_touch_source','first_campaign_id'],
 'Interest and Engagement':['interaction_id','person_id','campaign_id','occurred_at','event_type'],
 'Registrations':['registration_id','person_id','campaign_id','registered_at'],
 'Registration History':['history_id','registration_id','person_id','campaign_id','effective_at','status'],
 'Check-ins':['event_id','person_id','registration_id','campaign_id','occurred_at','result','verification','source'],
}
key={'Event':'event','Targets':'targets','Campaigns':'campaigns','Daily Marketing':'daily','People':'people','Interest and Engagement':'interactions','Registrations':'registrations','Registration History':'reg_history','Check-ins':'checkins'}
out={}
for s,c in cols.items():
    df=X[s] if c is None else X[s][c]
    df=df.copy()
    for col in df.columns:
        if pd.api.types.is_datetime64_any_dtype(df[col]):
            df[col]=df[col].dt.strftime('%Y-%m-%d' if col=='activity_date' else '%Y-%m-%dT%H:%M:%S')
    df=df.astype(object).where(df.notna(),None)
    out[key[s]]=df.to_dict('records')
out['meta']={'source':'Attendee Dataset.xlsx (RISA Labs, synthetic CampusFest 2025)','rows':{k:len(v) for k,v in out.items()}}
json.dump(out,open('./data/seed.json','w'),separators=(',',':'))
print(out['meta'])
