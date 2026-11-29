/* CampusFest Growth Center — metric engine.
   Pure functions over the raw source tables. Every number in the UI and every number the AI copilot
   quotes comes from here, so dashboard and chatbot can never disagree.
   Source rules implemented (from the dataset Read-me):
   - selected date = end of that day IST; ISO local strings compare lexicographically
   - dedupe exact repeated stable IDs (activity_id, history_id, event_id, interaction_id ...)
   - latest eligible full-state version per registration_id
   - attendee goals count DISTINCT EXTERNAL people; visitors = admitted + verified only
   - no later outcome leaks into an earlier snapshot */
(function (global) {
  'use strict';

  const STAGES = ['identified', 'registrants', 'confirmed', 'visitors'];
  const END = d => d + 'T23:59:59';
  const r1 = x => Math.round(x * 10) / 10;
  const r3 = x => Math.round(x * 1000) / 1000;
  const div = (a, b) => (b ? a / b : null);
  const fmtDate = dt => dt.toISOString().slice(0, 10);
  function addDays(d, n) { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return fmtDate(t); }
  function daysBetween(a, b) { return Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 86400000); }
  function weekStart(d) { const t = new Date(d.slice(0, 10) + 'T00:00:00Z'); const wd = (t.getUTCDay() + 6) % 7; t.setUTCDate(t.getUTCDate() - wd); return fmtDate(t); }
  function dedupe(rows, key) { const seen = new Set(), out = []; let dup = 0; for (const r of rows || []) { const k = r[key]; if (k == null || k === '') { out.push(r); continue; } if (seen.has(k)) { dup++; continue; } seen.add(k); out.push(r); } return { rows: out, dup }; }
  const num = v => (v == null || v === '' || isNaN(+v) ? 0 : +v);

  /* ---------- prepare: dedupe + joins (cached per data version) ---------- */
  function prepare(data, mgmt) {
    const q = {};
    const campaigns = (data.campaigns || []).map(c => ({ ...c }));
    const extraCampaigns = (mgmt && mgmt.newCampaigns) || [];
    for (const c of extraCampaigns) if (!campaigns.find(x => x.campaign_id === c.campaign_id)) campaigns.push({ ...c });
    const cmap = Object.fromEntries(campaigns.map(c => [c.campaign_id, c]));
    const dd = {};
    const tables = [['daily', 'activity_id'], ['people', 'person_id'], ['interactions', 'interaction_id'], ['registrations', 'registration_id'], ['reg_history', 'history_id'], ['checkins', 'event_id']];
    for (const [t, k] of tables) { const r = dedupe(data[t], k); dd[t] = r.rows; q[t] = { raw: (data[t] || []).length, duplicates_removed: r.dup, kept: r.rows.length }; }
    const ptype = new Map(dd.people.map(p => [p.person_id, p.person_type]));
    const ext = new Set(dd.people.filter(p => p.person_type === 'external').map(p => p.person_id));
    const regCampaign = new Map(dd.registrations.map(r => [r.registration_id, r.campaign_id]));
    const cname = id => (cmap[id] ? cmap[id].campaign_name : (id ? id : null));
    for (const t of ['daily', 'people', 'interactions', 'registrations', 'reg_history', 'checkins']) {
      for (const r of dd[t]) {
        const cid = t === 'people' ? r.first_campaign_id : r.campaign_id;
        r.campaign_name = cname(cid);
        if (t !== 'daily' && t !== 'people') r.person_type = ptype.get(r.person_id) || 'unknown';
      }
    }
    for (const c of dd.checkins) c.attributed_campaign_id = (c.registration_id && regCampaign.get(c.registration_id)) || c.campaign_id || null;
    for (const d of dd.daily) for (const f of ['impressions', 'clicks', 'reported_reach', 'landing_page_sessions', 'registration_starts', 'marketing_spend_inr']) d[f] = num(d[f]);
    const targets = (data.targets || []).slice().sort((a, b) => String(a.effective_at).localeCompare(String(b.effective_at)));
    const ev = (data.event || [])[0] || {};
    const hs = String(ev.history_start || '2025-01-15').slice(0, 10), he = String(ev.history_end || '2025-04-20').slice(0, 10);
    q.excluded_non_external_people = dd.people.length - ext.size;
    q.negative_spend_rows = dd.daily.filter(d => d.marketing_spend_inr < 0).length;
    return { dd, campaigns, cmap, ext, targets, event: ev, historyStart: hs, historyEnd: he, eventStart: String(ev.event_starts_at || '2025-04-12T10:00:00').slice(0, 19), eventEnd: String(ev.event_ends_at || '2025-04-13T20:00:00').slice(0, 19), quality: q };
  }

  function targetAt(P, date) {
    let t = null; for (const x of P.targets) if (String(x.effective_at) <= END(date)) t = x; return t || P.targets[0] || {};
  }

  /* ---------- snapshot as of a date ---------- */
  function snapshot(P, mgmt, date, opts) {
    opts = opts || {};
    const end = END(date), dd = P.dd, ext = P.ext;
    const settings = (mgmt && mgmt.settings) || {};
    const t = targetAt(P, date);
    const daily = dd.daily.filter(d => String(d.activity_date) <= date);
    const people = dd.people.filter(p => String(p.first_seen_at) <= end && ext.has(p.person_id));
    const regs = dd.registrations.filter(r => String(r.registered_at) <= end && ext.has(r.person_id));
    const regIds = new Set(regs.map(r => r.registration_id));
    const latest = new Map();
    for (const h of dd.reg_history) {
      if (String(h.effective_at) > end || !regIds.has(h.registration_id)) continue;
      const cur = latest.get(h.registration_id);
      if (!cur || String(h.effective_at) > String(cur.effective_at) || (h.effective_at === cur.effective_at && String(h.history_id) > String(cur.history_id))) latest.set(h.registration_id, h);
    }
    const inter = dd.interactions.filter(i => String(i.occurred_at) <= end && ext.has(i.person_id));
    const vis = dd.checkins.filter(c => String(c.occurred_at) <= end && c.result === 'admitted' && c.verification === 'verified' && ext.has(c.person_id));
    const visitorSet = new Set(vis.map(v => v.person_id));
    const visitorFirst = new Map(); for (const v of vis) { const c = visitorFirst.get(v.person_id); if (!c || v.occurred_at < c.occurred_at) visitorFirst.set(v.person_id, v); }
    const walkins = [...visitorFirst.values()].filter(v => !v.attributed_campaign_id).length;
    const status = { interested: 0, confirmed: 0, cancelled: 0, waitlisted: 0 };
    for (const h of latest.values()) status[h.status] = (status[h.status] || 0) + 1;
    const regPersons = new Set(regs.map(r => r.person_id));
    const confirmedPersons = new Set([...latest.values()].filter(h => h.status === 'confirmed').map(h => h.person_id));
    const starters = new Set(inter.filter(i => i.event_type === 'registration_start').map(i => i.person_id));
    const sum = (rows, f) => rows.reduce((a, r) => a + num(r[f]), 0);
    const spend = sum(daily, 'marketing_spend_inr');
    const budget = num(t.marketing_budget_inr);
    const regVisitors = [...visitorSet].filter(p => regPersons.has(p)).length;
    const confVisitors = [...visitorSet].filter(p => confirmedPersons.has(p)).length;
    const funnel = {
      impressions: sum(daily, 'impressions'), clicks: sum(daily, 'clicks'), reported_reach_summed: sum(daily, 'reported_reach'), landing_page_sessions: sum(daily, 'landing_page_sessions'), registration_starts_anonymous: sum(daily, 'registration_starts'),
      identified: new Set(people.map(p => p.person_id)).size, identified_starters: starters.size, registrants: regPersons.size, registrations: regs.length,
      confirmed: confirmedPersons.size, visitors: visitorSet.size, visitors_registered: regVisitors, visitors_confirmed: confVisitors, walk_in_visitors: walkins
    };
    const goals = { identified: num(t.identified_external_people_goal), registrants: num(t.registration_goal), visitors: num(t.unique_external_visitors_goal), budget };
    const eventStarted = end >= P.eventStart;
    const eventDate = P.eventStart.slice(0, 10);
    // ---- per campaign
    const byC = {};
    const mk = c => ({ campaign_id: c.campaign_id, campaign_name: c.campaign_name, channel: c.channel, owner_name: c.owner_name, impressions: 0, clicks: 0, reported_reach_summed: 0, landing_page_sessions: 0, registration_starts_anonymous: 0, spend: 0, leads: 0, starters: 0, registrants: 0, confirmed: 0, cancelled: 0, waitlisted: 0, interested: 0, visitors: 0, opted_out: 0, emails_sent: 0, emails_opened: 0, questions: 0, brochures: 0 });
    for (const c of P.campaigns) byC[c.campaign_id] = mk(c);
    const get = id => byC[id] || (byC[id] = mk({ campaign_id: id, campaign_name: id, channel: '?', owner_name: '?' }));
    for (const d of daily) { const c = get(d.campaign_id); c.impressions += d.impressions; c.clicks += d.clicks; c.reported_reach_summed += d.reported_reach; c.landing_page_sessions += d.landing_page_sessions; c.registration_starts_anonymous += d.registration_starts; c.spend += d.marketing_spend_inr; }
    const seenLead = new Set(); for (const p of people) { if (!p.first_campaign_id || seenLead.has(p.person_id)) continue; seenLead.add(p.person_id); get(p.first_campaign_id).leads++; }
    const regSeen = new Map(); for (const r of regs) { if (!regSeen.has(r.person_id)) regSeen.set(r.person_id, r.campaign_id); }
    for (const [, cid] of regSeen) get(cid).registrants++;
    for (const h of latest.values()) { const c = get(h.campaign_id); c[h.status] = (c[h.status] || 0) + 1; }
    for (const v of visitorFirst.values()) if (v.attributed_campaign_id) get(v.attributed_campaign_id).visitors++;
    const stSeen = new Set();
    for (const i of inter) {
      const c = i.campaign_id ? get(i.campaign_id) : null; if (!c) continue;
      if (i.event_type === 'registration_start') { const k = i.campaign_id + '|' + i.person_id; if (!stSeen.has(k)) { stSeen.add(k); c.starters++; } }
      else if (i.event_type === 'opted_out') c.opted_out++; else if (i.event_type === 'nurture_email_sent') c.emails_sent++; else if (i.event_type === 'nurture_email_opened') c.emails_opened++;
      else if (i.event_type === 'event_question_submitted') c.questions++; else if (i.event_type === 'brochure_download') c.brochures++;
    }
    const meta = (mgmt && mgmt.campaignMeta) || {};
    const rows = Object.values(byC).map(c => {
      const m = meta[c.campaign_id] || {};
      const o = Object.assign(c, {
        status: m.status || 'active', planned_budget: num(m.planned_budget), registration_target: num(m.registration_target), visitor_target: num(m.visitor_target), owner_name: m.owner_name || c.owner_name,
        ctr: r3(div(c.clicks, c.impressions) || 0), lead_to_registrant: r3(div(c.registrants, c.leads) || 0), registrant_to_confirmed: r3(div(c.confirmed, c.registrants) || 0),
        show_rate: eventStarted ? r3(div(c.visitors, c.registrants) || 0) : null, confirmed_show_rate: eventStarted ? r3(div(c.visitors, c.confirmed) || 0) : null,
        cpl: div(c.spend, c.leads) != null ? r1(c.spend / c.leads) : null, cpr: div(c.spend, c.registrants) != null ? r1(c.spend / c.registrants) : null,
        cpc_confirmed: div(c.spend, c.confirmed) != null ? r1(c.spend / c.confirmed) : null, cpv: eventStarted && c.visitors ? r1(c.spend / c.visitors) : null,
        budget_used: num(m.planned_budget) ? r3(c.spend / num(m.planned_budget)) : null, opt_out_rate: r3(div(c.opted_out, c.leads) || 0),
        email_open_rate: r3(div(c.emails_opened, c.emails_sent) || 0), cancel_rate: r3(div(c.cancelled, c.registrants) || 0),
        spend_share: r3(div(c.spend, spend) || 0), visitor_share: eventStarted ? r3(div(c.visitors, funnel.visitors - walkins) || 0) : null, registrant_share: r3(div(c.registrants, funnel.registrants) || 0)
      });
      return o;
    });
    // ---- pacing & projection
    const elapsedDays = Math.max(1, daysBetween(P.historyStart, date) + 1);
    const planDays = Math.max(1, daysBetween(P.historyStart, eventDate));
    const last14 = regs.filter(r => String(r.registered_at) > END(addDays(date, -14))).length;
    const regCloseDays = Math.max(0, daysBetween(date, eventDate) - 1);
    const showAssumption = num(settings.show_rate_assumption) || 0.75;
    const walkAssumption = settings.walkin_assumption != null ? num(settings.walkin_assumption) : 125;
    const projRegistrants = eventStarted ? funnel.registrants : Math.round(funnel.registrants + (last14 / 14) * regCloseDays);
    const confRate = div(funnel.confirmed, funnel.registrants) || 0.89;
    const projVisitors = eventStarted && end >= P.eventEnd ? funnel.visitors : Math.round(Math.max(funnel.visitors, projRegistrants * confRate * showAssumption + walkAssumption));
    const projection = {
      basis: eventStarted && end >= P.eventEnd ? 'actual (event finished)' : 'ASSUMPTION: registrants grow at last-14-day run rate until the day before the event; visitors = projected registrants x current confirmed rate x show-rate assumption + walk-in assumption',
      registration_run_rate_per_day_last14: r1(last14 / 14), days_left_to_event: Math.max(0, daysBetween(date, eventDate)), projected_registrants: projRegistrants, projected_visitors: projVisitors,
      show_rate_assumption: showAssumption, walkin_assumption: walkAssumption, confirmed_rate_used: r3(confRate),
      projected_visitor_gap_to_goal: projVisitors - goals.visitors, projected_registrant_gap_to_goal: projRegistrants - goals.registrants
    };
    const pacing = {
      time_elapsed_share: r3(Math.min(1, elapsedDays / planDays)),
      identified_vs_goal: r3(div(funnel.identified, goals.identified) || 0), registrants_vs_goal: r3(div(funnel.registrants, goals.registrants) || 0), visitors_vs_goal: r3(div(funnel.visitors, goals.visitors) || 0), spend_vs_budget: r3(div(spend, budget) || 0)
    };
    const conv = {
      click_through_rate: r3(div(funnel.clicks, funnel.impressions) || 0), identified_to_starter: r3(div(funnel.identified_starters, funnel.identified) || 0), starter_to_registrant: r3(div(funnel.registrants, funnel.identified_starters) || 0),
      identified_to_registrant: r3(div(funnel.registrants, funnel.identified) || 0), registrant_to_confirmed: r3(div(funnel.confirmed, funnel.registrants) || 0),
      confirmed_to_visitor: eventStarted ? r3(div(funnel.visitors_confirmed, funnel.confirmed) || 0) : null, registrant_to_visitor: eventStarted ? r3(div(funnel.visitors_registered, funnel.registrants) || 0) : null
    };
    const totalAttrVisitors = funnel.visitors - walkins;
    const blended = { cpl: r1(div(spend, funnel.identified) || 0), cpr: r1(div(spend, funnel.registrants) || 0), cpv: eventStarted && funnel.visitors ? r1(spend / funnel.visitors) : null };
    return { as_of: date, event_started: eventStarted, event_finished: end >= P.eventEnd, target_version: t.target_version || null, target_effective_at: t.effective_at || null, goals, funnel, status, spend, budget, budget_remaining: budget - spend, conv, blended, pacing, projection, campaigns: rows, attributed_visitors: totalAttrVisitors };
  }

  /* ---------- daily time series ---------- */
  const SERIES = ['registrations', 'identified_people', 'spend', 'impressions', 'clicks', 'landing_page_sessions', 'registration_starts_anonymous', 'visitors', 'cancellations', 'confirmations', 'page_visit', 'brochure_download', 'registration_start', 'event_question_submitted', 'nurture_email_sent', 'nurture_email_opened', 'nurture_email_clicked', 'opted_out'];
  function series(P, date, metric, campaignId, gran, start) {
    const end = END(date), ext = P.ext, dd = P.dd;
    const s0 = start || P.historyStart;
    const bucket = d => (gran === 'week' ? weekStart(d) : d.slice(0, 10));
    const m = new Map();
    const add = (d, v) => { const k = bucket(String(d)); if (k.slice(0, 10) < bucket(s0)) return; m.set(k, (m.get(k) || 0) + v); };
    const okC = id => !campaignId || id === campaignId;
    if (['spend', 'impressions', 'clicks', 'landing_page_sessions', 'registration_starts_anonymous'].includes(metric)) {
      const f = { spend: 'marketing_spend_inr', registration_starts_anonymous: 'registration_starts' }[metric] || metric;
      for (const d of dd.daily) if (String(d.activity_date) <= date && okC(d.campaign_id)) add(d.activity_date, d[f]);
    } else if (metric === 'registrations') {
      const seen = new Set(); for (const r of dd.registrations.slice().sort((a, b) => String(a.registered_at).localeCompare(String(b.registered_at)))) if (String(r.registered_at) <= end && ext.has(r.person_id) && !seen.has(r.person_id)) { seen.add(r.person_id); if (okC(r.campaign_id)) add(r.registered_at, 1); }
    } else if (metric === 'identified_people') {
      for (const p of dd.people) if (String(p.first_seen_at) <= end && ext.has(p.person_id) && okC(p.first_campaign_id)) add(p.first_seen_at, 1);
    } else if (metric === 'visitors') {
      const first = new Map(); for (const c of dd.checkins) if (String(c.occurred_at) <= end && c.result === 'admitted' && c.verification === 'verified' && ext.has(c.person_id)) { const f = first.get(c.person_id); if (!f || c.occurred_at < f.occurred_at) first.set(c.person_id, c); }
      for (const v of first.values()) if (!campaignId || v.attributed_campaign_id === campaignId) add(v.occurred_at, 1);
    } else if (metric === 'cancellations' || metric === 'confirmations') {
      const st = metric === 'cancellations' ? 'cancelled' : 'confirmed';
      for (const h of dd.reg_history) if (String(h.effective_at) <= end && h.status === st && ext.has(h.person_id) && okC(h.campaign_id)) add(h.effective_at, 1);
    } else {
      for (const i of dd.interactions) if (i.event_type === metric && String(i.occurred_at) <= end && ext.has(i.person_id) && okC(i.campaign_id)) add(i.occurred_at, 1);
    }
    const out = []; let d = gran === 'week' ? weekStart(s0) : s0;
    while (d <= date) { out.push({ period: d, value: Math.round((m.get(d) || 0) * 100) / 100 }); d = addDays(d, gran === 'week' ? 7 : 1); }
    return out;
  }

  /* ---------- engagement -> attendance (correlation, not causation) ---------- */
  function engagementImpact(P, date) {
    const end = END(date), ext = P.ext, dd = P.dd;
    if (end < P.eventStart) return { available: false, reason: 'Attendance is only observable after the event starts (' + P.eventStart + '). Pick an as-of date on/after 2025-04-12.' };
    const regP = new Set(dd.registrations.filter(r => String(r.registered_at) <= end && ext.has(r.person_id)).map(r => r.person_id));
    const vis = new Set(dd.checkins.filter(c => String(c.occurred_at) <= end && c.result === 'admitted' && c.verification === 'verified').map(c => c.person_id));
    const types = ['brochure_download', 'event_question_submitted', 'nurture_email_sent', 'nurture_email_opened', 'nurture_email_clicked', 'opted_out'];
    const rows = types.map(t => {
      const has = new Set(dd.interactions.filter(i => i.event_type === t && String(i.occurred_at) <= end && regP.has(i.person_id)).map(i => i.person_id));
      const hv = [...has].filter(p => vis.has(p)).length, without = regP.size - has.size, wv = [...regP].filter(p => !has.has(p) && vis.has(p)).length;
      const a = div(hv, has.size), b = div(wv, without);
      return { engagement: t, registrants_with: has.size, attendance_rate_with: a == null ? null : r3(a), registrants_without: without, attendance_rate_without: b == null ? null : r3(b), lift_points: a == null || b == null ? null : r1((a - b) * 100) };
    });
    return { available: true, base_registrants: regP.size, note: 'Observational comparison among registrants. Differences can reflect self-selection (keen people engage more); it does not prove the action caused attendance.', rows };
  }

  /* ---------- diagnosis: bottlenecks, under/over performers, pacing ---------- */
  function median(a) { const s = a.filter(x => x != null).sort((x, y) => x - y); if (!s.length) return null; const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }
  function diagnose(P, mgmt, date, S) {
    S = S || snapshot(P, mgmt, date);
    const f = S.funnel, issues = [], wins = [];
    const stageLoss = [
      // walk-ins are identified only at the gate, so they are not "lost" leads
      { stage: 'Identified → Registered', lost: f.identified - f.registrants - f.walk_in_visitors, from: f.identified - f.walk_in_visitors, rate: Math.round(f.registrants / Math.max(1, f.identified - f.walk_in_visitors) * 1000) / 1000 },
      { stage: 'Registered → Confirmed', lost: f.registrants - f.confirmed, from: f.registrants, rate: S.conv.registrant_to_confirmed }
    ];
    if (S.event_started) stageLoss.push({ stage: 'Confirmed → Attended', lost: f.confirmed - f.visitors_confirmed, from: f.confirmed, rate: S.conv.confirmed_to_visitor });
    const bottleneck = stageLoss.slice().sort((a, b) => b.lost - a.lost)[0];
    const camps = S.campaigns.filter(c => c.spend > 0 || c.leads > 0);
    const eff = c => (S.event_started ? (c.visitors ? c.spend / c.visitors : null) : (c.confirmed ? c.spend / c.confirmed : null));
    const effLabel = S.event_started ? 'cost per verified visitor' : 'cost per confirmed registrant';
    const med = median(camps.map(eff));
    for (const c of camps) {
      const e = eff(c);
      if (e != null && med && e > 1.5 * med) issues.push({ severity: 'high', campaign: c.campaign_name, type: 'cost', message: `${c.campaign_name}: ${effLabel} ₹${Math.round(e)} is ${r1(e / med)}× the campaign median (₹${Math.round(med)}).`, evidence: { spend: c.spend, visitors: c.visitors, confirmed: c.confirmed } });
      if (e != null && med && e < 0.75 * med) wins.push({ campaign: c.campaign_name, message: `${c.campaign_name}: ${effLabel} ₹${Math.round(e)} vs median ₹${Math.round(med)} — efficient.`, evidence: { spend: c.spend, visitors: c.visitors, confirmed: c.confirmed } });
      if (S.event_started && c.show_rate != null && S.conv.registrant_to_visitor != null && c.registrants >= 30 && c.show_rate < S.conv.registrant_to_visitor - 0.1) issues.push({ severity: 'high', campaign: c.campaign_name, type: 'show-up', message: `${c.campaign_name}: only ${Math.round(c.show_rate * 100)}% of registrants attended vs ${Math.round(S.conv.registrant_to_visitor * 100)}% overall.`, evidence: { registrants: c.registrants, visitors: c.visitors } });
      if (c.leads >= 30 && c.lead_to_registrant < S.conv.identified_to_registrant - 0.07) issues.push({ severity: 'medium', campaign: c.campaign_name, type: 'conversion', message: `${c.campaign_name}: lead→registration ${Math.round(c.lead_to_registrant * 100)}% vs ${Math.round(S.conv.identified_to_registrant * 100)}% overall.`, evidence: { leads: c.leads, registrants: c.registrants } });
      if (c.leads >= 30 && c.opt_out_rate > 0.08) issues.push({ severity: 'medium', campaign: c.campaign_name, type: 'opt-out', message: `${c.campaign_name}: ${Math.round(c.opt_out_rate * 100)}% of its leads opted out of messages (fatigue / audience mismatch).`, evidence: { leads: c.leads, opted_out: c.opted_out } });
      if (c.planned_budget && c.spend > c.planned_budget) issues.push({ severity: 'medium', campaign: c.campaign_name, type: 'budget', message: `${c.campaign_name}: spent ₹${c.spend.toLocaleString('en-IN')} vs planned ₹${c.planned_budget.toLocaleString('en-IN')} (${Math.round(c.spend / c.planned_budget * 100)}%).`, evidence: { spend: c.spend, planned_budget: c.planned_budget } });
    }
    const pace = S.pacing;
    if (!S.event_started) {
      if (S.projection.projected_registrant_gap_to_goal < 0) issues.push({ severity: 'high', campaign: null, type: 'pacing', message: `Registrations projected to land at ${S.projection.projected_registrants} vs goal ${S.goals.registrants} (gap ${S.projection.projected_registrant_gap_to_goal}) at the last-14-day run rate of ${S.projection.registration_run_rate_per_day_last14}/day.`, evidence: S.projection });
      if (pace.spend_vs_budget > pace.time_elapsed_share + 0.1) issues.push({ severity: 'medium', campaign: null, type: 'budget-pace', message: `Spend is ${Math.round(pace.spend_vs_budget * 100)}% of budget with ${Math.round(pace.time_elapsed_share * 100)}% of the campaign window elapsed.`, evidence: { spend: S.spend, budget: S.budget } });
    } else {
      if (f.visitors < S.goals.visitors) issues.push({ severity: 'high', campaign: null, type: 'goal', message: `Verified external visitors ${f.visitors} vs goal ${S.goals.visitors} (${Math.round(pace.visitors_vs_goal * 100)}%).`, evidence: { visitors: f.visitors, goal: S.goals.visitors } });
    }
    if (f.registrants < S.goals.registrants) issues.push({ severity: S.event_started ? 'medium' : 'high', campaign: null, type: 'goal', message: `Registrants ${f.registrants} vs goal ${S.goals.registrants} (${Math.round(pace.registrants_vs_goal * 100)}%).`, evidence: { registrants: f.registrants, goal: S.goals.registrants } });
    const sev = { high: 0, medium: 1, low: 2 };
    issues.sort((a, b) => sev[a.severity] - sev[b.severity]);
    return { as_of: date, efficiency_metric: effLabel, median_efficiency: med && Math.round(med), bottleneck, stage_losses: stageLoss, issues, wins };
  }

  /* ---------- scale / change / stop recommendations ---------- */
  function recommend(P, mgmt, date, S) {
    S = S || snapshot(P, mgmt, date);
    const out = [];
    const valueOf = c => (S.event_started ? c.visitors : c.confirmed * (S.projection.show_rate_assumption || 0.75));
    const totalSpend = S.campaigns.reduce((a, c) => a + Math.max(0, c.spend), 0);
    const totalVal = S.campaigns.reduce((a, c) => a + valueOf(c), 0);
    const blended = totalSpend ? totalVal / totalSpend * 1000 : 0;
    for (const c of S.campaigns) {
      if (c.spend <= 0 && c.leads === 0) { out.push({ campaign_id: c.campaign_id, campaign: c.campaign_name, verdict: 'NO DATA', reason: 'No spend or leads recorded yet — cannot judge.', value_per_1k: null }); continue; }
      const v = c.spend > 0 ? valueOf(c) / c.spend * 1000 : null;
      const idx = v != null && blended ? v / blended : null;
      const quality = S.event_started ? c.show_rate : c.registrant_to_confirmed;
      const qBase = S.event_started ? S.conv.registrant_to_visitor : S.conv.registrant_to_confirmed;
      let verdict, reason;
      const unit = S.event_started ? 'verified visitors' : 'expected visitors (confirmed × show-rate assumption)';
      if (idx == null) { verdict = 'KEEP'; reason = 'Zero spend — organic contribution; keep and monitor.'; }
      else if (idx >= 1.25 && quality >= qBase - 0.02) { verdict = 'SCALE'; reason = `${r1(v)} ${unit} per ₹1k vs ${r1(blended)} blended (${r1(idx)}×) with above-average quality.`; }
      else if (idx <= 0.6) { verdict = 'STOP / CUT'; reason = `${r1(v)} ${unit} per ₹1k is ${r1(idx)}× blended — the weakest return on spend.`; }
      else if (idx < 0.9 || quality < qBase - 0.08) { verdict = 'CHANGE'; reason = `${r1(v)} ${unit} per ₹1k (${r1(idx)}× blended); quality ${quality == null ? 'n/a' : Math.round(quality * 100) + '%'} vs ${Math.round((qBase || 0) * 100)}% overall — fix targeting/creative before adding budget.`; }
      else { verdict = 'KEEP'; reason = `${r1(v)} ${unit} per ₹1k (${r1(idx)}× blended) — near average.`; }
      out.push({ campaign_id: c.campaign_id, campaign: c.campaign_name, verdict, reason, value_per_1k: v == null ? null : r1(v), index_vs_blended: idx == null ? null : r1(idx), spend: c.spend });
    }
    const order = { 'SCALE': 0, 'KEEP': 1, 'CHANGE': 2, 'STOP / CUT': 3, 'NO DATA': 4 };
    out.sort((a, b) => order[a.verdict] - order[b.verdict] || (b.value_per_1k || 0) - (a.value_per_1k || 0));
    return { as_of: date, basis: S.event_started ? 'verified visitors per ₹1,000 spend' : 'confirmed registrants × show-rate assumption per ₹1,000 spend', blended_value_per_1k: r1(blended), items: out };
  }

  /* ---------- budget shift simulator (diminishing returns) ---------- */
  function simulateShift(P, mgmt, date, moves, elasticity) {
    const S = snapshot(P, mgmt, date);
    const e = elasticity == null ? 0.35 : elasticity; // ASSUMPTION: value ∝ spend^(1-e)
    const res = [];
    let total = 0;
    for (const mv of moves) {
      const c = S.campaigns.find(x => x.campaign_id === mv.campaign_id || x.campaign_name.toLowerCase() === String(mv.campaign_id || '').toLowerCase());
      if (!c) { res.push({ campaign: mv.campaign_id, error: 'unknown campaign' }); continue; }
      const val = S.event_started ? c.visitors : c.confirmed * (S.projection.show_rate_assumption || 0.75);
      if (c.spend <= 0) { res.push({ campaign: c.campaign_name, error: 'no historical spend to extrapolate from' }); continue; }
      const newSpend = Math.max(0, c.spend + mv.delta_inr);
      const newVal = val * Math.pow(newSpend / c.spend, 1 - e);
      res.push({ campaign: c.campaign_name, current_spend: c.spend, new_spend: Math.round(newSpend), current_value: Math.round(val), projected_value: Math.round(newVal), change: Math.round(newVal - val) });
      total += newVal - val;
    }
    return { as_of: date, unit: S.event_started ? 'verified visitors' : 'expected visitors', net_change: Math.round(total), assumption: `Value scales with spend^(1-${e}) (diminishing returns, elasticity ${e}); based on each campaign's observed results to date. This is a model, not evidence.`, moves: res };
  }

  /* ---------- generic, safe query engine (for unfamiliar questions) ---------- */
  const TABLES = {
    daily_marketing: { src: 'daily', date: 'activity_date', fields: ['activity_id', 'campaign_id', 'campaign_name', 'activity_date', 'impressions', 'clicks', 'reported_reach', 'landing_page_sessions', 'registration_starts', 'marketing_spend_inr', 'platform'] },
    people: { src: 'people', date: 'first_seen_at', fields: ['person_id', 'person_type', 'first_seen_at', 'first_touch_source', 'first_campaign_id', 'campaign_name'] },
    interactions: { src: 'interactions', date: 'occurred_at', fields: ['interaction_id', 'person_id', 'person_type', 'campaign_id', 'campaign_name', 'occurred_at', 'event_type'] },
    registrations: { src: 'registrations', date: 'registered_at', fields: ['registration_id', 'person_id', 'person_type', 'campaign_id', 'campaign_name', 'registered_at'] },
    registration_status_latest: { src: null, date: 'effective_at', fields: ['registration_id', 'person_id', 'person_type', 'campaign_id', 'campaign_name', 'effective_at', 'status'] },
    registration_history: { src: 'reg_history', date: 'effective_at', fields: ['history_id', 'registration_id', 'person_id', 'person_type', 'campaign_id', 'campaign_name', 'effective_at', 'status'] },
    checkins: { src: 'checkins', date: 'occurred_at', fields: ['event_id', 'person_id', 'person_type', 'registration_id', 'campaign_id', 'attributed_campaign_id', 'campaign_name', 'occurred_at', 'result', 'verification', 'source'] },
    tasks: { src: 'tasks', date: null, fields: ['id', 'title', 'campaign_id', 'owner', 'due_date', 'status', 'priority', 'source', 'created_at'] },
    campaigns: { src: 'campaigns', date: null, fields: ['campaign_id', 'campaign_name', 'channel', 'target_audience', 'objective', 'owner_name', 'planned_start_at', 'planned_end_at', 'status', 'planned_budget', 'registration_target', 'visitor_target'] }
  };
  function query(P, mgmt, date, spec) {
    const T = TABLES[spec.table];
    if (!T) return { error: 'Unknown table. Available: ' + Object.keys(TABLES).join(', ') };
    const end = END(date);
    let rows;
    if (spec.table === 'registration_status_latest') {
      const latest = new Map(); for (const h of P.dd.reg_history) { if (String(h.effective_at) > end) continue; const c = latest.get(h.registration_id); if (!c || String(h.effective_at) > String(c.effective_at) || (h.effective_at === c.effective_at && h.history_id > c.history_id)) latest.set(h.registration_id, h); }
      rows = [...latest.values()];
    } else if (spec.table === 'tasks') rows = (mgmt.tasks || []).slice();
    else if (spec.table === 'campaigns') rows = P.campaigns.map(c => Object.assign({}, c, (mgmt.campaignMeta || {})[c.campaign_id] || {}));
    else rows = P.dd[T.src].filter(r => !T.date || String(r[T.date]) <= (T.date === 'activity_date' ? date : end));
    const bad = [];
    const derive = (r, f) => {
      if (f === 'date' || f === 'day') return T.date ? String(r[T.date]).slice(0, 10) : null;
      if (f === 'week') return T.date ? weekStart(String(r[T.date])) : null;
      if (f === 'hour') return T.date && String(r[T.date]).length > 11 ? +String(r[T.date]).slice(11, 13) : null;
      if (f === 'weekday') return T.date ? ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(String(r[T.date]).slice(0, 10) + 'T00:00:00Z').getUTCDay()] : null;
      return r[f];
    };
    const allowed = new Set([...T.fields, 'date', 'day', 'week', 'hour', 'weekday']);
    // Tolerate LLM-style filters: "field op value" strings, "YYYY-MM-DD HH:MM:SS" timestamps, date-only bounds.
    const filters = (spec.filters || []).map(fl => {
      if (typeof fl === 'string') { const m = fl.trim().match(/^(\S+)\s+(eq|neq|in|gte|lte|gt|lt|contains|is_null|not_null|=|==|!=|>=|<=|>|<)\s*(.*)$/); if (!m) return { field: fl }; const opMap = { '=': 'eq', '==': 'eq', '!=': 'neq', '>=': 'gte', '<=': 'lte', '>': 'gt', '<': 'lt' }; return { field: m[1], op: opMap[m[2]] || m[2], value: m[3].replace(/^['"]|['"]$/g, '') }; }
      return Object.assign({}, fl);
    });
    for (const fl of filters) {
      if (!allowed.has(fl.field)) { bad.push(fl.field); continue; }
      let v = fl.value;
      const isTs = T.date && fl.field === T.date && T.date !== 'activity_date';
      if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(v)) v = v.replace(' ', 'T');
      if (isTs && typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) { if (fl.op === 'lte' || fl.op === 'gt') v += 'T23:59:59'; else if (fl.op === 'gte' || fl.op === 'lt') v += 'T00:00:00'; else if (!fl.op || fl.op === 'eq') { fl.field = 'date'; } }
      rows = rows.filter(r => {
        const x = derive(r, fl.field);
        switch (fl.op || 'eq') {
          case 'eq': return String(x) === String(v); case 'neq': return String(x) !== String(v);
          case 'in': return (Array.isArray(v) ? v : String(v).split(',')).map(s => String(s).trim()).includes(String(x));
          case 'gte': return isNaN(+v) ? String(x) >= String(v) : +x >= +v; case 'lte': return isNaN(+v) ? String(x) <= String(v) : +x <= +v;
          case 'gt': return isNaN(+v) ? String(x) > String(v) : +x > +v; case 'lt': return isNaN(+v) ? String(x) < String(v) : +x < +v;
          case 'contains': return String(x || '').toLowerCase().includes(String(v).toLowerCase());
          case 'is_null': return x == null || x === ''; case 'not_null': return !(x == null || x === '');
          default: return true;
        }
      });
    }
    const agg = spec.aggregate || 'count', fld = spec.field;
    if (agg !== 'count' && agg !== 'list' && !allowed.has(fld)) return { error: `Aggregate ${agg} needs a valid field. Fields for ${spec.table}: ${T.fields.join(', ')}` };
    const gb = (spec.group_by || []).filter(g => { if (!allowed.has(g)) { bad.push(g); return false; } return true; });
    if (bad.length) return { error: 'Unknown field(s): ' + bad.join(', ') + '. Fields for ' + spec.table + ': ' + T.fields.join(', ') + ' (+ derived date, week, hour, weekday)' };
    const groups = new Map();
    for (const r of rows) { const k = gb.map(g => derive(r, g)).join(' | '); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
    const calc = rs => {
      if (agg === 'count') return rs.length;
      if (agg === 'count_distinct') return new Set(rs.map(r => derive(r, fld))).size;
      if (agg === 'list') return rs.slice(0, 20).map(r => Object.fromEntries(T.fields.map(f => [f, r[f]])));
      const vals = rs.map(r => +derive(r, fld)).filter(x => !isNaN(x));
      if (agg === 'sum') return Math.round(vals.reduce((a, b) => a + b, 0) * 100) / 100;
      if (agg === 'avg') return vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length * 100) / 100 : null;
      if (agg === 'min') return vals.length ? Math.min(...vals) : null; if (agg === 'max') return vals.length ? Math.max(...vals) : null;
      return null;
    };
    let result = [...groups.entries()].map(([k, rs]) => ({ group: gb.length ? Object.fromEntries(gb.map((g, i) => [g, k.split(' | ')[i]])) : 'all', value: calc(rs), rows: rs.length }));
    if (agg !== 'list') result.sort((a, b) => (spec.sort === 'asc' ? 1 : -1) * ((+a.value || 0) - (+b.value || 0)) || 0);
    if (gb.some(g => ['date', 'day', 'week', 'hour'].includes(g)) && !spec.sort) result.sort((a, b) => String(Object.values(a.group)[0]).localeCompare(String(Object.values(b.group)[0])));
    const lim = Math.min(spec.limit || 60, 200);
    const out = { table: spec.table, as_of: date, dedup: 'stable-ID duplicates removed', note: T.date ? `Rows filtered to ${T.date} <= end of ${date}. Timestamps look like 2025-04-12T15:21:35; to filter one day use field "date" eq "YYYY-MM-DD". Only person_type 'external' counts toward attendee goals.` : undefined, filters_applied: filters, aggregate: agg, field: fld, matched_rows: rows.length, groups: result.length, truncated: result.length > lim, result: result.slice(0, lim) };
    if (agg === 'count_distinct' && gb.length) { out.overall_distinct = new Set(rows.map(r => derive(r, fld))).size; out.warning = 'Distinct counts per group are NOT additive (one person can appear in several groups). Use overall_distinct for the total.'; }
    if (!rows.length) out.warning = 'No rows matched — check filter values/format before concluding the answer is zero.';
    return out;
  }

  /* ---------- event-day attendance operations ---------- */
  function eventAttendance(P, date) {
    const end = END(date), ext = P.ext;
    if (end < P.eventStart) return { available: false, reason: 'Event has not started by ' + date + ' (starts ' + P.eventStart + ').' };
    const all = P.dd.checkins.filter(c => String(c.occurred_at) <= end);
    const ok = all.filter(c => c.result === 'admitted' && c.verification === 'verified' && ext.has(c.person_id));
    const days = [...new Set(ok.map(c => String(c.occurred_at).slice(0, 10)))].sort();
    const perDay = days.map(d => {
      const rows = ok.filter(c => String(c.occurred_at).slice(0, 10) === d);
      const first = new Map(); for (const c of rows) { const f = first.get(c.person_id); if (!f || c.occurred_at < f.occurred_at) first.set(c.person_id, c); }
      const byHour = {}; for (const c of first.values()) { const h = +String(c.occurred_at).slice(11, 13); byHour[h] = (byHour[h] || 0) + 1; }
      const peak = Object.entries(byHour).sort((a, b) => b[1] - a[1])[0];
      return { date: d, unique_visitors: first.size, admission_events: rows.length, walk_ins: [...first.values()].filter(c => !c.attributed_campaign_id).length, first_admissions_by_hour: byHour, peak_hour: peak ? { hour: +peak[0], label: peak[0] + ':00-' + (+peak[0] + 1) + ':00', first_admissions: peak[1] } : null };
    });
    const sets = perDay.map(d => new Set(ok.filter(c => String(c.occurred_at).slice(0, 10) === d.date).map(c => c.person_id)));
    const both = sets.length >= 2 ? [...sets[0]].filter(p => sets[1].has(p)).length : 0;
    const sc = new Set(ok.filter(c => c.source === 'scanner').map(c => c.person_id)), mn = new Set(ok.filter(c => c.source === 'manual').map(c => c.person_id));
    const uniq = new Set(ok.map(c => c.person_id)).size;
    return { available: true, as_of: date, unique_verified_external_visitors: uniq, visitor_days: perDay.reduce((a, d) => a + d.unique_visitors, 0), attended_both_days: both, per_day: perDay,
      by_source: { scanner_people: sc.size, manual_people: mn.size, manual_only_people: [...mn].filter(p => !sc.has(p)).length },
      excluded: { denied_events: all.filter(c => c.result === 'denied').length, pending_or_unverified_events: all.filter(c => c.result === 'pending' || c.verification !== 'verified').length, admitted_non_external_people: new Set(all.filter(c => c.result === 'admitted' && !ext.has(c.person_id)).map(c => c.person_id)).size },
      note: 'peak_hour counts each visitor at their first admission that day.' };
  }

  global.Engine = { eventAttendance, prepare, snapshot, series, engagementImpact, diagnose, recommend, simulateShift, query, targetAt, addDays, daysBetween, weekStart, SERIES, TABLES, STAGES };
})(typeof window !== 'undefined' ? window : globalThis);
