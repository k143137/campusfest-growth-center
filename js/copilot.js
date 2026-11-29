/* AI Growth Analyst & Copilot.
   Gemini function-calling agent. The model never sees a static summary: it must call tools that run
   the same Engine functions the dashboard uses on the CURRENT (possibly edited) data. Write actions are
   only *proposed*; the user confirms them in the chat card before anything is saved. */
(function (global) {
  'use strict';
  const S = { type: 'STRING' }, N = { type: 'NUMBER' }, B = { type: 'BOOLEAN' };
  const dateP = { type: 'STRING', description: 'Snapshot date YYYY-MM-DD (end of day IST). Omit to use the date currently selected in the dashboard.' };
  const campP = { type: 'STRING', description: 'Campaign id (e.g. C02) or name (e.g. "Paid Social"). Optional.' };
  // Gemini rejects OBJECT schemas with empty properties, so parameterless tools omit `parameters`.
  const obj = (props, req) => { const o = { type: 'OBJECT', properties: props }; if (req && req.length) o.required = req; return o; };

  const TOOLS = [
    { name: 'get_overview', description: 'Top-line funnel as of a date: identified external people, registrants, confirmed, verified external visitors, walk-ins, goals (active target version), spend vs approved budget, conversion rates, blended CPL/CPR/CPV, pacing and the projection (with its assumptions).', parameters: obj({ as_of_date: dateP }) },
    { name: 'get_campaign_metrics', description: 'Per-campaign KPIs as of a date: spend, impressions, clicks, CTR, sessions, leads, registrants, confirmed/cancelled/waitlisted, visitors (attributed via registration source), show rate, CPL/CPR/CPV, opt-out rate, planned budget & targets & status from the management tool. Omit campaign for all campaigns.', parameters: obj({ as_of_date: dateP, campaign: campP }) },
    { name: 'get_time_series', description: 'Daily or weekly series of one metric, optionally for one campaign. Use for trends, peaks, week-over-week changes.', parameters: obj({ metric: { type: 'STRING', enum: global.Engine.SERIES }, granularity: { type: 'STRING', enum: ['day', 'week'] }, campaign: campP, start_date: S, as_of_date: dateP }, ['metric']) },
    { name: 'compare_snapshots', description: 'Compare key funnel metrics and per-campaign registrants/visitors/spend between two dates (what changed and who drove it).', parameters: obj({ date_a: S, date_b: S }, ['date_a', 'date_b']) },
    { name: 'get_diagnosis', description: 'Rule-based diagnosis: biggest funnel bottleneck (people lost per stage), under-performing campaigns (cost, show-up, conversion, opt-out, over budget), efficient campaigns, goal/pacing gaps — each with evidence numbers.', parameters: obj({ as_of_date: dateP }) },
    { name: 'get_recommendations', description: 'Scale / Keep / Change / Stop verdict per campaign based on value per ₹1,000 spend versus blended, plus quality (show rate or confirm rate).', parameters: obj({ as_of_date: dateP }) },
    { name: 'get_engagement_impact', description: 'Attendance rate of registrants WITH vs WITHOUT each engagement action (brochure, question, nurture email sent/opened/clicked, opt-out). Observational only.', parameters: obj({ as_of_date: dateP }) },
    { name: 'get_event_attendance', description: 'Event-day operations: unique verified external visitors per day, attended both days, visitor-days, walk-ins per day, first admissions by hour and peak hour per day, scanner vs manual, excluded denied/pending/internal records. Use this for any per-day / per-hour / gate question.', parameters: obj({ as_of_date: dateP }) },
    { name: 'simulate_budget_shift', description: 'What-if: move budget between campaigns. Uses each campaign\'s observed results with a diminishing-returns model. Returns projected change in visitors (or expected visitors before the event). Output is a model estimate, not evidence.', parameters: obj({ moves: { type: 'ARRAY', items: obj({ campaign: S, delta_inr: N }, ['campaign', 'delta_inr']) }, elasticity: { type: 'NUMBER', description: 'Diminishing returns 0-0.9, default 0.35' }, as_of_date: dateP }, ['moves']) },
    { name: 'query_data', description: 'Flexible aggregation over raw (deduplicated) tables for questions the other tools do not cover. Tables: daily_marketing, people, interactions, registrations, registration_status_latest, registration_history, checkins, tasks, campaigns. Aggregates: count, count_distinct, sum, avg, min, max, list. Derived group/filter fields: date, week, hour, weekday. Rows are auto-filtered to the as-of date. Filter person_type=external for goal-relevant people. Filters must be objects {field, op, value}; timestamps look like 2025-04-12T15:21:35, so to filter a day use field "date" op "eq" value "2025-04-12". Distinct counts per group are not additive — use overall_distinct.', parameters: obj({ table: S, filters: { type: 'ARRAY', items: obj({ field: S, op: { type: 'STRING', enum: ['eq', 'neq', 'in', 'gt', 'gte', 'lt', 'lte', 'contains', 'is_null', 'not_null'] }, value: S }, ['field', 'op']) }, group_by: { type: 'ARRAY', items: S }, aggregate: { type: 'STRING', enum: ['count', 'count_distinct', 'sum', 'avg', 'min', 'max', 'list'] }, field: S, sort: { type: 'STRING', enum: ['asc', 'desc'] }, limit: N, as_of_date: dateP }, ['table']) },
    { name: 'list_tasks', description: 'Tasks/action items from the management tool with owner, due date, status, priority, linked campaign. overdue_only uses the selected as-of date as "today".', parameters: obj({ status: S, campaign: campP, owner: S, overdue_only: B }) },
    { name: 'get_data_catalog', description: 'What data exists (tables, fields, coverage dates, data-quality notes) and what is NOT in the data. Call this when unsure whether a question can be answered.', },
    { name: 'get_plan_2026', description: 'The 2026 Bengaluru growth plan: base and stretch targets, channel model, the five ranked bets, and their thresholds. These are plan assumptions, not observed results.', },
    { name: 'calculate', description: 'Exact arithmetic for derived numbers (ratios, percentages, differences). Input an expression using numbers and + - * / ( ). Always use this instead of mental math for any computed figure you report.', parameters: obj({ expression: S }, ['expression']) },
    { name: 'propose_task', description: 'Propose a new trackable task in the management tool. It is NOT created until the user clicks Confirm in the chat. Use after a recommendation the user wants to act on.', parameters: obj({ title: S, campaign: campP, owner: S, due_date: { type: 'STRING', description: 'YYYY-MM-DD' }, priority: { type: 'STRING', enum: ['high', 'medium', 'low'] }, rationale: { type: 'STRING', description: 'Data-backed reason, cite numbers' } }, ['title', 'rationale']) },
    { name: 'propose_campaign_change', description: 'Propose changing a campaign plan (status active/paused/stopped, planned_budget INR, registration_target, visitor_target, owner). NOT applied until the user confirms.', parameters: obj({ campaign: S, status: { type: 'STRING', enum: ['active', 'paused', 'stopped', 'planned'] }, planned_budget: N, registration_target: N, visitor_target: N, owner: S, rationale: S }, ['campaign', 'rationale']) }
  ];

  function resolveCampaign(P, q) {
    if (!q) return null; const s = String(q).trim().toLowerCase();
    return P.campaigns.find(c => c.campaign_id.toLowerCase() === s) || P.campaigns.find(c => c.campaign_name.toLowerCase() === s) || P.campaigns.find(c => c.campaign_name.toLowerCase().includes(s) || s.includes(c.campaign_name.toLowerCase())) || null;
  }
  function safeCalc(expr) {
    const e = String(expr).replace(/,/g, '').replace(/×/g, '*').replace(/÷/g, '/');
    if (!/^[\d\s+\-*/().%e]+$/i.test(e)) return { error: 'Only numbers and + - * / ( ) are allowed.' };
    try { const v = Function('"use strict";return (' + e.replace(/(\d+(?:\.\d+)?)%/g, '($1/100)') + ')')(); return { expression: expr, result: Math.round(v * 10000) / 10000 }; } catch (err) { return { error: 'Could not evaluate: ' + err.message }; }
  }

  function catalog(ctx) {
    const P = ctx.P;
    return {
      dataset: 'CampusFest 2025 attendee acquisition (synthetic, provided by RISA). Event ' + P.eventStart + ' → ' + P.eventEnd + ' IST. History ' + P.historyStart + ' → ' + P.historyEnd + '.',
      data_state: ctx.mgmt.dataEdited ? 'EDITED by users after load (see audit log) — numbers may differ from the original file.' : 'Original source data.',
      tables: Object.fromEntries(Object.entries(global.Engine.TABLES).map(([k, v]) => [k, v.fields])),
      data_quality: P.quality,
      definitions: {
        identified_people: 'distinct external person_id first seen on/before the date',
        registrants: 'distinct external people with a registration on/before the date',
        confirmed: 'registrations whose latest status version on/before the date is confirmed',
        visitors: 'distinct external people with an admitted + verified check-in (scanner or manual) on/before the date',
        walk_ins: 'visitors with no registration/campaign (unattributed)',
        campaign_attribution: 'leads by people.first_campaign_id; registrants by registration campaign_id (recorded acquisition source); visitors via their registration\'s campaign',
        spend: 'net posted ledger INR (debits − credits, negative rows are vendor credits)'
      },
      not_available: ['ticket price / revenue', 'demographics (age, gender, college name, city area)', 'sponsor data (other track)', 'unique reach across days (reach is per-day and cannot be summed into people)', 'causal/incremental lift of any campaign (no holdout groups)', 'creative-level or ad-set level performance', 'competitor events, weather, costs other than marketing spend', 'feedback / NPS / satisfaction', 'actual 2026 results (2026 plan is assumptions only)'],
      simulated_by_app: 'Campaign planned budgets, per-campaign targets, statuses and tasks are management data entered in this tool (seeded with simulated values), not part of the source dataset.'
    };
  }

  function exec(name, a, ctx) {
    const E = global.Engine, P = ctx.P, M = ctx.mgmt;
    const date = (a && a.as_of_date && /^\d{4}-\d{2}-\d{2}$/.test(a.as_of_date)) ? a.as_of_date : ctx.date;
    const outOfRange = d => (d < P.historyStart || d > P.historyEnd) ? { warning: `Date ${d} is outside data coverage ${P.historyStart}..${P.historyEnd}; values reflect the nearest available state and cannot show anything beyond the data.` } : {};
    switch (name) {
      case 'get_overview': { const s = E.snapshot(P, M, date); delete s.campaigns; return Object.assign(outOfRange(date), s); }
      case 'get_campaign_metrics': {
        const s = E.snapshot(P, M, date);
        if (a.campaign) { const c = resolveCampaign(P, a.campaign); if (!c) return { error: 'No campaign matches "' + a.campaign + '". Known: ' + P.campaigns.map(x => x.campaign_id + ' ' + x.campaign_name).join('; ') }; return Object.assign(outOfRange(date), { as_of: date, event_started: s.event_started, campaign: s.campaigns.find(x => x.campaign_id === c.campaign_id), overall: { conv: s.conv, blended: s.blended } }); }
        return Object.assign(outOfRange(date), { as_of: date, event_started: s.event_started, campaigns: s.campaigns, overall: { conv: s.conv, blended: s.blended, walk_in_visitors: s.funnel.walk_in_visitors } });
      }
      case 'get_time_series': {
        if (!E.SERIES.includes(a.metric)) return { error: 'metric must be one of ' + E.SERIES.join(', ') };
        let cid = null; if (a.campaign) { const c = resolveCampaign(P, a.campaign); if (!c) return { error: 'Unknown campaign ' + a.campaign }; cid = c.campaign_id; }
        const sr = E.series(P, date, a.metric, cid, a.granularity || 'week', a.start_date);
        const total = sr.reduce((x, y) => x + y.value, 0); const peak = sr.reduce((m, x) => (x.value > m.value ? x : m), { value: -Infinity });
        return { metric: a.metric, campaign: cid, granularity: a.granularity || 'week', as_of: date, total: Math.round(total * 100) / 100, peak, points: sr.length > 120 ? sr.slice(-120) : sr };
      }
      case 'compare_snapshots': {
        const A = E.snapshot(P, M, a.date_a), Bs = E.snapshot(P, M, a.date_b);
        const keys = ['identified', 'registrants', 'confirmed', 'visitors', 'walk_in_visitors'];
        return { date_a: a.date_a, date_b: a.date_b, target_a: A.target_version, target_b: Bs.target_version, funnel: Object.fromEntries(keys.map(k => [k, { a: A.funnel[k], b: Bs.funnel[k], change: Bs.funnel[k] - A.funnel[k] }])), spend: { a: A.spend, b: Bs.spend, change: Bs.spend - A.spend }, budget: { a: A.budget, b: Bs.budget }, campaigns: Bs.campaigns.map(c => { const o = A.campaigns.find(x => x.campaign_id === c.campaign_id) || {}; return { campaign: c.campaign_name, registrants_change: c.registrants - (o.registrants || 0), visitors_change: c.visitors - (o.visitors || 0), spend_change: c.spend - (o.spend || 0) }; }) };
      }
      case 'get_diagnosis': return Object.assign(outOfRange(date), E.diagnose(P, M, date));
      case 'get_recommendations': return Object.assign(outOfRange(date), E.recommend(P, M, date));
      case 'get_engagement_impact': return E.engagementImpact(P, date);
      case 'get_event_attendance': return E.eventAttendance(P, date);
      case 'simulate_budget_shift': {
        const moves = (a.moves || []).map(m => { const c = resolveCampaign(P, m.campaign); return { campaign_id: c ? c.campaign_id : m.campaign, delta_inr: +m.delta_inr || 0 }; });
        return E.simulateShift(P, M, date, moves, a.elasticity);
      }
      case 'query_data': return E.query(P, M, date, a);
      case 'list_tasks': {
        let t = (M.tasks || []).slice();
        if (a.status) t = t.filter(x => x.status === a.status);
        if (a.campaign) { const c = resolveCampaign(P, a.campaign); t = t.filter(x => c && x.campaign_id === c.campaign_id); }
        if (a.owner) t = t.filter(x => String(x.owner || '').toLowerCase().includes(String(a.owner).toLowerCase()));
        if (a.overdue_only) t = t.filter(x => x.status !== 'done' && x.due_date && x.due_date < ctx.date);
        return { today_used_for_overdue: ctx.date, count: t.length, tasks: t.map(x => ({ ...x, campaign_name: (P.cmap[x.campaign_id] || {}).campaign_name || null, overdue: x.status !== 'done' && x.due_date && x.due_date < ctx.date })) };
      }
      case 'get_data_catalog': return catalog(ctx);
      case 'get_plan_2026': return global.PLAN_2026 || { error: 'Plan not loaded' };
      case 'calculate': return safeCalc(a.expression);
      case 'propose_task': {
        const c = a.campaign ? resolveCampaign(P, a.campaign) : null;
        if (a.campaign && !c) return { error: 'Unknown campaign ' + a.campaign + '; ask the user or omit campaign.' };
        const p = { kind: 'task', id: 'P' + Date.now().toString(36), title: a.title, campaign_id: c ? c.campaign_id : null, owner: a.owner || (c ? (M.campaignMeta[c.campaign_id] || {}).owner_name || c.owner_name : ''), due_date: a.due_date || E.addDays(ctx.date, 3), priority: a.priority || 'medium', rationale: a.rationale };
        ctx.onProposal(p);
        return { status: 'awaiting_user_confirmation', proposal: p, instruction: 'Tell the user the task is drafted and they must click Confirm in the card to save it. Do not claim it is created.' };
      }
      case 'propose_campaign_change': {
        const c = resolveCampaign(P, a.campaign); if (!c) return { error: 'Unknown campaign ' + a.campaign };
        const changes = {}; for (const k of ['status', 'planned_budget', 'registration_target', 'visitor_target', 'owner']) if (a[k] != null && a[k] !== '') changes[k === 'owner' ? 'owner_name' : k] = a[k];
        if (!Object.keys(changes).length) return { error: 'No change specified.' };
        const before = Object.fromEntries(Object.keys(changes).map(k => [k, (M.campaignMeta[c.campaign_id] || {})[k] ?? (k === 'owner_name' ? c.owner_name : null)]));
        const p = { kind: 'campaign', id: 'P' + Date.now().toString(36), campaign_id: c.campaign_id, campaign_name: c.campaign_name, changes, before, rationale: a.rationale };
        ctx.onProposal(p);
        return { status: 'awaiting_user_confirmation', proposal: p, instruction: 'Tell the user the change is drafted and needs their Confirm click.' };
      }
      default: return { error: 'Unknown tool ' + name };
    }
  }

  function systemPrompt(ctx) {
    const P = ctx.P;
    return `You are the embedded Growth Analyst & Copilot inside "CampusFest Growth Center", the command center for Challenge A — Attendee Growth (maximise verified external attendees).
Dashboard as-of date currently selected: ${ctx.date} (treat as "today"; data covers ${P.historyStart} to ${P.historyEnd}; event ${P.eventStart} → ${P.eventEnd} IST).
Campaigns: ${P.campaigns.map(c => c.campaign_id + '=' + c.campaign_name).join(', ')}.
${ctx.mgmt.dataEdited ? 'NOTE: users have edited the data in this session; always rely on fresh tool results, never on earlier answers.' : ''}

RULES
1. Ground every number in a tool result from THIS conversation turn or an earlier one in the same chat (re-call tools if the user says data changed). Never use outside/generic knowledge for metrics. If you did not get a number from a tool, do not state it.
Prefer the specific tools (get_overview, get_campaign_metrics, get_event_attendance, get_time_series...) and use query_data only when they do not cover the question. Visitors must always be admitted + verified + external.
2. Use the calculate tool for any derived figure (percentages, differences, ratios, per-₹ metrics) you report that is not already in a tool output.
3. Distinguish clearly: **Evidence** (observed in data), **Inference** (your interpretation) and **Assumption** (model inputs such as show-rate or elasticity). Attribution is observational; never claim causal lift.
4. If the data cannot answer (e.g. demographics, revenue, ticket price, creative-level results, reasons people did not attend, anything after ${P.historyEnd}), say so plainly, name what is missing, and offer the closest answerable proxy. Call get_data_catalog when unsure.
5. Goals count DISTINCT EXTERNAL people; visitors = admitted + verified only. Internal/staff/test people, denied/pending scans and duplicate import rows are excluded.
6. When recommending, be decisive: what to scale / change / stop, why (cite numbers), expected effect (labelled as estimate) and the KPI + threshold to watch.
7. To act, use propose_task or propose_campaign_change. Nothing is saved until the user clicks Confirm on the card — say that. Never say a task was created unless you received a confirmation message.
8. Be concise: short paragraphs or bullets, a small markdown table when comparing campaigns, ₹ in Indian format. Answer follow-ups using the conversation context.`;
  }

  async function callGemini(ctx, contents) {
    const st = ctx.mgmt.settings || {};
    const model = st.gemini_model || 'gemini-3.5-flash-lite';
    const payload = { systemInstruction: { parts: [{ text: systemPrompt(ctx) }] }, contents, tools: [{ functionDeclarations: TOOLS }], generationConfig: { temperature: 0.2 } };
    let resp;
    if (st.api_key) {
      resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': st.api_key }, body: JSON.stringify(payload) });
    } else {
      resp = await fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model, payload }) });
    }
    const txt = await resp.text();
    let j; try { j = JSON.parse(txt); } catch (e) { throw new Error(resp.status === 404 ? 'No AI backend found. Add a Gemini API key in ⚙ Copilot settings (free at aistudio.google.com) or deploy with GEMINI_API_KEY.' : 'AI backend error ' + resp.status + ': ' + txt.slice(0, 200)); }
    if (!resp.ok || j.error) throw new Error((j.error && (j.error.message || j.error)) || ('HTTP ' + resp.status));
    const cand = (j.candidates || [])[0];
    if (!cand || !cand.content) throw new Error('Empty response from model' + (cand && cand.finishReason ? ' (' + cand.finishReason + ')' : ''));
    return cand.content;
  }

  /* Run one user turn through the tool loop. contents = Gemini-format history (kept in memory). */
  async function ask(ctx, contents, userText, onStep) {
    contents.push({ role: 'user', parts: [{ text: userText }] });
    const trace = [];
    for (let i = 0; i < 10; i++) {
      const content = await callGemini(ctx, contents);
      content.role = 'model';
      contents.push(content);
      const calls = (content.parts || []).filter(p => p.functionCall);
      if (!calls.length) {
        const text = (content.parts || []).filter(p => p.text && !p.thought).map(p => p.text).join('\n').trim();
        return { text: text || '(no answer)', trace };
      }
      const responses = [];
      for (const p of calls) {
        const { name, args } = p.functionCall;
        let result; try { result = exec(name, args || {}, ctx); } catch (e) { result = { error: String(e.message || e) }; }
        trace.push({ name, args: args || {}, ok: !result.error });
        onStep && onStep(trace);
        const fr = { name, response: { result } }; if (p.functionCall.id) fr.id = p.functionCall.id;
        responses.push({ functionResponse: fr });
      }
      contents.push({ role: 'user', parts: responses });
    }
    return { text: 'I stopped after 10 tool steps without a final answer — please narrow the question.', trace };
  }

  global.Copilot = { TOOLS, exec, ask, systemPrompt, safeCalc, resolveCampaign, catalog };
})(window);
