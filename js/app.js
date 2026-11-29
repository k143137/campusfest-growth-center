/* CampusFest Growth Center — UI controller. */
(function () {
  'use strict';
  const E = window.Engine, $ = s => document.querySelector(s);
  const st = { data: null, mgmt: null, P: null, date: '2025-04-20', tab: 'overview', charts: {}, contents: [], proposals: {}, busy: false, sort: { k: 'spend', d: -1 }, dataTable: 'daily', dataPage: 0, dataSearch: '', taskFilter: { status: '', owner: '', campaign: '' }, trend: { metric: 'registrations', campaign: '', gran: 'week' }, sim: {} };
  window.GC = st; // for debugging/tests

  /* ---------- formatting ---------- */
  const nf = new Intl.NumberFormat('en-IN');
  const fmt = n => (n == null || isNaN(n) ? '—' : nf.format(Math.round(n)));
  const inr = n => (n == null || isNaN(n) ? '—' : '₹' + nf.format(Math.round(n)));
  const pct = (x, d = 0) => (x == null || isNaN(x) ? '—' : (x * 100).toFixed(d) + '%');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const css = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
  const tone = r => (r == null ? '' : r >= 1 ? 'good' : r >= 0.9 ? 'warn' : 'bad');
  const nowIso = () => new Date().toISOString().slice(0, 19);

  /* ---------- persistence ---------- */
  async function saveMgmt() { await Store.set('mgmt', st.mgmt); }
  async function saveData(reason) {
    st.mgmt.dataEdited = true; audit('data', reason);
    st.P = E.prepare(st.data, st.mgmt);
    await Store.set('data', st.data); await saveMgmt();
    render();
  }
  function audit(kind, text) { st.mgmt.audit.unshift({ at: nowIso(), kind, text }); st.mgmt.audit = st.mgmt.audit.slice(0, 200); }
  function reprep() { st.P = E.prepare(st.data, st.mgmt); }

  async function init() {
    let data = await Store.get('data'), mgmt = await Store.get('mgmt');
    if (!data) { const r = await fetch('data/seed.json'); data = await r.json(); await Store.set('data', data); }
    if (!mgmt) { mgmt = Store.defaultMgmt(); await Store.set('mgmt', mgmt); }
    const def = Store.defaultMgmt(); for (const k of Object.keys(def)) if (mgmt[k] == null) mgmt[k] = def[k];
    if ((mgmt.settings.model_v || 1) < 2) { if (mgmt.settings.gemini_model === 'gemini-3.5-flash') mgmt.settings.gemini_model = 'gemini-3.5-flash-lite'; mgmt.settings.model_v = 2; }
    st.data = data; st.mgmt = mgmt; st.date = mgmt.settings.as_of || '2025-04-20';
    reprep(); setupHeader(); setupCopilot(); render();
  }

  /* ---------- header / date ---------- */
  function setupHeader() {
    const P = st.P, total = E.daysBetween(P.historyStart, P.historyEnd);
    const rng = $('#dateRange'), pick = $('#datePick');
    rng.max = total; pick.min = P.historyStart; pick.max = P.historyEnd;
    const sync = () => { rng.value = E.daysBetween(P.historyStart, st.date); pick.value = st.date; };
    sync();
    rng.oninput = () => { st.date = E.addDays(P.historyStart, +rng.value); pick.value = st.date; debounceRender(); };
    pick.onchange = () => { if (pick.value) { st.date = pick.value < P.historyStart ? P.historyStart : pick.value > P.historyEnd ? P.historyEnd : pick.value; sync(); render(); } };
    document.querySelectorAll('nav button').forEach(b => b.onclick = () => { st.tab = b.dataset.tab; document.querySelectorAll('nav button').forEach(x => x.classList.toggle('on', x === b)); render(); });
    $('#themeBtn').onclick = () => { const r = document.documentElement; const cur = r.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'); r.dataset.theme = cur === 'dark' ? 'light' : 'dark'; try { localStorage.setItem('gc-theme', r.dataset.theme); } catch (e) {} render(); };
    try { const t = localStorage.getItem('gc-theme'); if (t) document.documentElement.dataset.theme = t; } catch (e) {}
  }
  let rt = null; function debounceRender() { clearTimeout(rt); rt = setTimeout(() => { st.mgmt.settings.as_of = st.date; saveMgmt(); render(); }, 120); }

  /* ---------- charts ---------- */
  function chart(id, cfg) {
    if (st.charts[id]) st.charts[id].destroy();
    const el = document.getElementById(id); if (!el || !window.Chart) return;
    Chart.defaults.color = css('--muted'); Chart.defaults.borderColor = css('--line'); Chart.defaults.font.family = 'Inter,system-ui,sans-serif';
    cfg.options = Object.assign({ responsive: true, maintainAspectRatio: false, animation: false, plugins: { legend: { labels: { boxWidth: 10 } } } }, cfg.options || {});
    st.charts[id] = new Chart(el, cfg);
  }
  const PAL = ['#3b5bdb', '#12b886', '#f59f00', '#e64980', '#7950f2', '#15aabf', '#fa5252', '#82c91e', '#868e96'];

  /* ---------- render ---------- */
  function render() {
    const S = E.snapshot(st.P, st.mgmt, st.date); st.S = S;
    $('#targetPill').textContent = (S.target_version || 'No target') + ' (eff. ' + String(S.target_effective_at || '').slice(0, 10) + ')';
    const dp = $('#dataPill'); dp.textContent = st.mgmt.dataEdited ? '● Data edited' : '● Original data'; dp.className = 'pill ' + (st.mgmt.dataEdited ? 'warn' : 'good');
    Object.values(st.charts).forEach(c => c.destroy()); st.charts = {};
    const m = $('#main');
    const views = { overview: vOverview, campaigns: vCampaigns, diagnose: vDiagnose, decide: vDecide, execute: vExecute, data: vData, plan: vPlan };
    m.innerHTML = views[st.tab](S);
    (afterRender[st.tab] || (() => {}))(S);
  }
  const afterRender = {};

  /* ===== OVERVIEW ===== */
  function kpi(label, val, goal, meta, ratioOverride) {
    const r = ratioOverride != null ? ratioOverride : goal ? val / goal : null;
    return `<div class="card kpi"><div class="label">${label}</div><div class="val">${typeof val === 'string' ? val : fmt(val)}</div><div class="meta">${meta || ''}</div>${r != null ? `<div class="bar ${tone(r)}"><i style="width:${Math.min(100, r * 100)}%"></i></div>` : ''}</div>`;
  }
  function vOverview(S) {
    const f = S.funnel, g = S.goals, pj = S.projection, D = E.diagnose(st.P, st.mgmt, st.date, S);
    const visMeta = S.event_started ? `goal ${fmt(g.visitors)} · ${pct(S.pacing.visitors_vs_goal)} · walk-ins ${fmt(f.walk_in_visitors)}` : `goal ${fmt(g.visitors)} · projected <b>${fmt(pj.projected_visitors)}</b> (assumption)`;
    return `<h1>Overview <span class="small muted">as of ${st.date}${S.event_finished ? ' · event finished' : S.event_started ? ' · event live' : ' · ' + pj.days_left_to_event + ' days to event'}</span></h1>
    <p class="sub">Targets vs actuals for distinct <b>external</b> people. Visitors = admitted + verified check-ins. Source data deduplicated by stable IDs.</p>
    <div class="grid g5">
      ${kpi('Identified external people', f.identified, g.identified, `goal ${fmt(g.identified)} · ${pct(S.pacing.identified_vs_goal)}`)}
      ${kpi('Registrants', f.registrants, g.registrants, `goal ${fmt(g.registrants)} · ${pct(S.pacing.registrants_vs_goal)}${!S.event_started ? ' · proj. ' + fmt(pj.projected_registrants) : ''}`)}
      ${kpi('Confirmed registrations', f.confirmed, null, `${pct(S.conv.registrant_to_confirmed)} of registrants · ${fmt(S.status.cancelled)} cancelled · ${fmt(S.status.waitlisted)} waitlisted`)}
      ${kpi('Verified external visitors', f.visitors, g.visitors, visMeta, S.event_started ? f.visitors / g.visitors : pj.projected_visitors / g.visitors)}
      ${kpi('Marketing spend', inr(S.spend), null, `budget ${inr(S.budget)} · ${pct(S.pacing.spend_vs_budget)} used · ${S.event_started ? 'CPV ' + inr(S.blended.cpv) : 'CPR ' + inr(S.blended.cpr)}`, S.budget ? S.spend / S.budget : null)}
    </div>
    <div class="grid g2" style="margin-top:14px">
      <div class="card"><h2>Growth funnel</h2><div class="chart"><canvas id="cFunnel"></canvas></div>
        <div class="small muted">Impressions ${fmt(f.impressions)} → clicks ${fmt(f.clicks)} (CTR ${pct(S.conv.click_through_rate, 1)}) → landing sessions ${fmt(f.landing_page_sessions)} → anonymous form starts ${fmt(f.registration_starts_anonymous)}. Anonymous counts are events, not people.</div></div>
      <div class="card"><h2>Cumulative registrants & visitors vs goal</h2><div class="chart"><canvas id="cCum"></canvas></div></div>
    </div>
    <div class="grid g2" style="margin-top:14px">
      <div class="card"><h2>Top alerts</h2>${D.issues.slice(0, 5).map(i => `<div class="issue"><span class="pill ${i.severity === 'high' ? 'bad' : 'warn'}">${i.severity}</span><div>${esc(i.message)}</div></div>`).join('') || '<p class="muted">No issues detected.</p>'}
        ${D.bottleneck ? `<div class="note">Biggest leak: <b>${D.bottleneck.stage}</b> — ${fmt(D.bottleneck.lost)} people lost (${pct(D.bottleneck.rate)} pass-through).</div>` : ''}</div>
      <div class="card"><h2>Targets vs actuals</h2><table><tr><th class="l">Metric</th><th>Actual</th><th>Goal</th><th>Gap</th><th>%</th></tr>
        ${[['Identified people', f.identified, g.identified], ['Registrants', f.registrants, g.registrants], ['Verified visitors', f.visitors, g.visitors], ['Spend (₹)', S.spend, g.budget]].map(([n, a, b]) => `<tr><td>${n}</td><td>${fmt(a)}</td><td>${fmt(b)}</td><td class="${a - b >= 0 ? 'good' : 'bad'}">${a - b >= 0 ? '+' : ''}${fmt(a - b)}</td><td>${pct(b ? a / b : null)}</td></tr>`).join('')}
        </table><div class="note">${esc(pj.basis)}${!S.event_finished ? ` Run-rate ${pj.registration_run_rate_per_day_last14}/day · show-rate assumption ${pct(pj.show_rate_assumption)} · walk-ins ${pj.walkin_assumption}. Edit assumptions in ⛁ Data.` : ''}</div></div>
    </div>`;
  }
  afterRender.overview = S => {
    const f = S.funnel;
    const labels = ['Identified', 'Started form', 'Registered', 'Confirmed', 'Visited'];
    const vals = [f.identified, f.identified_starters, f.registrants, f.confirmed, f.visitors_registered];
    chart('cFunnel', { type: 'bar', data: { labels, datasets: [{ data: vals, backgroundColor: PAL[0], borderRadius: 6 }] }, options: { indexAxis: 'y', plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => fmt(c.raw) + (c.dataIndex ? ' · ' + pct(c.raw / vals[c.dataIndex - 1]) + ' of previous' : '') } } } } });
    const reg = E.series(st.P, st.date, 'registrations', null, 'day'), vis = E.series(st.P, st.date, 'visitors', null, 'day');
    let a = 0, b = 0; const cumR = reg.map(p => (a += p.value)), cumV = vis.map(p => (b += p.value));
    const goalR = reg.map(p => +E.targetAt(st.P, p.period).registration_goal), goalV = reg.map(p => +E.targetAt(st.P, p.period).unique_external_visitors_goal);
    chart('cCum', { type: 'line', data: { labels: reg.map(p => p.period.slice(5)), datasets: [{ label: 'Registrants', data: cumR, borderColor: PAL[0], pointRadius: 0, tension: .2 }, { label: 'Registration goal', data: goalR, borderColor: PAL[0], borderDash: [5, 4], pointRadius: 0 }, { label: 'Visitors', data: cumV, borderColor: PAL[1], pointRadius: 0 }, { label: 'Visitor goal', data: goalV, borderColor: PAL[1], borderDash: [5, 4], pointRadius: 0 }] }, options: { scales: { x: { ticks: { maxTicksLimit: 10 } } } } });
  };

  /* ===== CAMPAIGNS ===== */
  const CCOLS = [['campaign_name', 'Campaign', 'l'], ['status', 'Status', 'l'], ['spend', 'Spend', 'inr'], ['planned_budget', 'Plan ₹', 'inr'], ['budget_used', 'Used', 'pct'], ['impressions', 'Impr.'], ['ctr', 'CTR', 'pct1'], ['leads', 'Leads'], ['registrants', 'Regs'], ['registration_target', 'Reg tgt'], ['lead_to_registrant', 'Lead→Reg', 'pct'], ['confirmed', 'Conf.'], ['cancel_rate', 'Cancel', 'pct'], ['visitors', 'Visitors'], ['visitor_target', 'Vis tgt'], ['show_rate', 'Show', 'pct'], ['cpl', 'CPL', 'inr'], ['cpr', 'CPR', 'inr'], ['cpv', 'CPV', 'inr'], ['opt_out_rate', 'Opt-out', 'pct']];
  const cell = (v, t) => (t === 'inr' ? inr(v) : t === 'pct' ? pct(v) : t === 'pct1' ? pct(v, 1) : t === 'l' ? esc(v) : fmt(v));
  function vCampaigns(S) {
    const rows = S.campaigns.slice().sort((a, b) => { const x = a[st.sort.k], y = b[st.sort.k]; return st.sort.d * ((typeof x === 'string' ? x.localeCompare(y) : (x ?? -1e9) - (y ?? -1e9))); });
    const R = E.recommend(st.P, st.mgmt, st.date, S); const vmap = Object.fromEntries(R.items.map(i => [i.campaign_id, i.verdict]));
    const tot = { spend: S.spend, leads: S.campaigns.reduce((a, c) => a + c.leads, 0), registrants: S.funnel.registrants, visitors: S.funnel.visitors };
    return `<h1>Campaign performance</h1><p class="sub">Leads = people by first-touch campaign · Registrants = recorded acquisition source · Visitors = via the visitor's registration · Click a header to sort.</p>
    <div class="card"><div class="tablewrap"><table id="ctable"><tr>${CCOLS.map(([k, n, t]) => `<th data-k="${k}" class="${t === 'l' ? 'l' : ''}">${n}${st.sort.k === k ? (st.sort.d > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('')}<th class="l">Verdict</th></tr>
    ${rows.map(c => `<tr>${CCOLS.map(([k, , t]) => `<td class="${t === 'l' ? 'l' : ''}">${k === 'status' ? `<span class="pill ${c.status === 'active' ? 'good' : c.status === 'stopped' ? 'bad' : 'warn'}">${c.status}</span>` : cell(c[k], t)}</td>`).join('')}<td class="l">${verdictPill(vmap[c.campaign_id])}</td></tr>`).join('')}
    <tr style="font-weight:700"><td>Total</td><td></td><td>${inr(tot.spend)}</td><td>${inr(S.campaigns.reduce((a, c) => a + (c.planned_budget || 0), 0))}</td><td></td><td>${fmt(S.funnel.impressions)}</td><td>${pct(S.conv.click_through_rate, 1)}</td><td>${fmt(tot.leads)}</td><td>${fmt(tot.registrants)}</td><td></td><td>${pct(S.conv.identified_to_registrant)}</td><td>${fmt(S.funnel.confirmed)}</td><td></td><td>${fmt(tot.visitors)}${S.funnel.walk_in_visitors ? `<span class="small muted"> (${S.funnel.walk_in_visitors} walk-in)</span>` : ''}</td><td></td><td>${pct(S.conv.registrant_to_visitor)}</td><td>${inr(S.blended.cpl)}</td><td>${inr(S.blended.cpr)}</td><td>${inr(S.blended.cpv)}</td><td></td><td></td></tr></table></div></div>
    <div class="grid g2" style="margin-top:14px"><div class="card"><h2>Share of spend vs share of ${S.event_started ? 'visitors' : 'registrants'}</h2><div class="chart"><canvas id="cShare"></canvas></div></div>
    <div class="card"><h2>${S.event_started ? 'Cost per verified visitor' : 'Cost per registrant'} by campaign</h2><div class="chart"><canvas id="cCost"></canvas></div></div></div>`;
  }
  const verdictPill = v => v ? `<span class="pill ${v === 'SCALE' ? 'good' : v === 'KEEP' ? 'info' : v === 'CHANGE' ? 'warn' : 'bad'}">${v}</span>` : '';
  afterRender.campaigns = S => {
    document.querySelectorAll('#ctable th[data-k]').forEach(th => th.onclick = () => { const k = th.dataset.k; st.sort = { k, d: st.sort.k === k ? -st.sort.d : -1 }; render(); });
    const cs = S.campaigns.filter(c => c.spend || c.leads);
    chart('cShare', { type: 'bar', data: { labels: cs.map(c => c.campaign_name), datasets: [{ label: 'Spend share', data: cs.map(c => c.spend_share * 100), backgroundColor: PAL[2] }, { label: S.event_started ? 'Visitor share' : 'Registrant share', data: cs.map(c => (S.event_started ? c.visitor_share : c.registrant_share) * 100), backgroundColor: PAL[1] }] }, options: { scales: { y: { ticks: { callback: v => v + '%' } } } } });
    chart('cCost', { type: 'bar', data: { labels: cs.map(c => c.campaign_name), datasets: [{ label: S.event_started ? 'CPV ₹' : 'CPR ₹', data: cs.map(c => S.event_started ? c.cpv : c.cpr), backgroundColor: PAL[0], borderRadius: 5 }] }, options: { plugins: { legend: { display: false } } } });
  };

  /* ===== DIAGNOSE ===== */
  function vDiagnose(S) {
    const D = E.diagnose(st.P, st.mgmt, st.date, S), EI = E.engagementImpact(st.P, st.date);
    return `<h1>Diagnose performance</h1><p class="sub">Where people leak, which campaigns under-perform, and what is changing over time. Evidence is shown with every finding.</p>
    <div class="grid g2"><div class="card"><h2>People lost per funnel stage</h2><div class="chart sm"><canvas id="cLoss"></canvas></div>${D.bottleneck ? `<div class="note">Bottleneck: <b>${D.bottleneck.stage}</b> (${fmt(D.bottleneck.lost)} people). ${S.event_started ? '' : 'Attendance stage appears once the event starts.'}</div>` : ''}</div>
    <div class="card"><h2>Issues (${D.issues.length})</h2><div style="max-height:250px;overflow:auto">${D.issues.map(i => `<div class="issue"><span class="pill ${i.severity === 'high' ? 'bad' : 'warn'}">${i.type}</span><div style="flex:1">${esc(i.message)}</div><button class="btn sm" data-task="${esc(i.message)}" data-camp="${esc(i.campaign || '')}">+ Task</button></div>`).join('') || '<p class="muted">None</p>'}</div>
    <h3 style="margin-top:10px">What's working</h3>${D.wins.map(w => `<div class="small">✓ ${esc(w.message)}</div>`).join('') || '<p class="muted small">—</p>'}</div></div>
    <div class="card" style="margin-top:14px"><div class="row" style="margin-bottom:8px"><h2 style="margin:0;flex:1">Trend explorer</h2>
      <select class="in" id="trMetric">${E.SERIES.map(s => `<option ${s === st.trend.metric ? 'selected' : ''}>${s}</option>`).join('')}</select>
      <select class="in" id="trCamp"><option value="">All campaigns (stacked)</option>${st.P.campaigns.map(c => `<option value="${c.campaign_id}" ${c.campaign_id === st.trend.campaign ? 'selected' : ''}>${esc(c.campaign_name)}</option>`).join('')}</select>
      <select class="in" id="trGran"><option value="week" ${st.trend.gran === 'week' ? 'selected' : ''}>Weekly</option><option value="day" ${st.trend.gran === 'day' ? 'selected' : ''}>Daily</option></select></div>
      <div class="chart lg"><canvas id="cTrend"></canvas></div></div>
    <div class="card" style="margin-top:14px"><h2>Does engagement predict attendance?</h2>${EI.available ? `<table><tr><th class="l">Engagement (among registrants)</th><th>With</th><th>Attend % with</th><th>Without</th><th>Attend % without</th><th>Lift (pts)</th></tr>${EI.rows.map(r => `<tr><td>${r.engagement}</td><td>${fmt(r.registrants_with)}</td><td>${pct(r.attendance_rate_with, 1)}</td><td>${fmt(r.registrants_without)}</td><td>${pct(r.attendance_rate_without, 1)}</td><td class="${r.lift_points > 2 ? 'good' : r.lift_points < -2 ? 'bad' : ''}">${r.lift_points == null ? '—' : (r.lift_points > 0 ? '+' : '') + r.lift_points}</td></tr>`).join('')}</table><div class="note">${EI.note}</div>` : `<p class="muted">${EI.reason}</p>`}</div>`;
  }
  afterRender.diagnose = S => {
    const D = E.diagnose(st.P, st.mgmt, st.date, S);
    chart('cLoss', { type: 'bar', data: { labels: D.stage_losses.map(s => s.stage), datasets: [{ data: D.stage_losses.map(s => s.lost), backgroundColor: D.stage_losses.map(s => s === D.bottleneck ? css('--bad') : PAL[0]), borderRadius: 6 }] }, options: { plugins: { legend: { display: false } } } });
    const tr = st.trend;
    let datasets, labels;
    if (tr.campaign) { const s = E.series(st.P, st.date, tr.metric, tr.campaign, tr.gran); labels = s.map(p => p.period.slice(5)); datasets = [{ label: tr.metric, data: s.map(p => p.value), backgroundColor: PAL[0] }]; }
    else { const cs = st.P.campaigns; const base = E.series(st.P, st.date, tr.metric, null, tr.gran); labels = base.map(p => p.period.slice(5)); datasets = cs.map((c, i) => ({ label: c.campaign_name, data: E.series(st.P, st.date, tr.metric, c.campaign_id, tr.gran).map(p => p.value), backgroundColor: PAL[i % PAL.length], stack: 's' })); }
    chart('cTrend', { type: 'bar', data: { labels, datasets }, options: { scales: { x: { stacked: true }, y: { stacked: true } } } });
    $('#trMetric').onchange = e => { st.trend.metric = e.target.value; render(); };
    $('#trCamp').onchange = e => { st.trend.campaign = e.target.value; render(); };
    $('#trGran').onchange = e => { st.trend.gran = e.target.value; render(); };
    document.querySelectorAll('[data-task]').forEach(b => b.onclick = () => { const c = st.P.campaigns.find(x => x.campaign_name === b.dataset.camp); taskModal({ title: 'Investigate: ' + b.dataset.task.slice(0, 90), campaign_id: c ? c.campaign_id : '', source: 'insight', notes: b.dataset.task }); });
  };

  /* ===== DECIDE ===== */
  function vDecide(S) {
    const R = E.recommend(st.P, st.mgmt, st.date, S);
    const groups = ['SCALE', 'KEEP', 'CHANGE', 'STOP / CUT'];
    const remaining = S.budget - S.spend;
    return `<h1>Decide: scale, change or stop</h1><p class="sub">Basis: ${R.basis}. Blended ${R.blended_value_per_1k} per ₹1k. Thresholds: SCALE ≥ 1.25× blended with above-average quality · STOP ≤ 0.6× · CHANGE < 0.9× or weak quality.</p>
    <div class="cols4">${groups.map(g => `<div><h3>${verdictPill(g)}</h3>${R.items.filter(i => i.verdict === g).map(i => `<div class="verdict"><b>${esc(i.campaign)}</b> <span class="small muted">${i.value_per_1k ?? '—'}/₹1k</span><div class="small">${esc(i.reason)}</div><div class="row" style="margin-top:6px"><button class="btn sm" data-act="${g}" data-cid="${i.campaign_id}">+ Action task</button>${g === 'STOP / CUT' ? `<button class="btn sm danger" data-pause="${i.campaign_id}">Pause campaign</button>` : ''}</div></div>`).join('') || '<p class="muted small">—</p>'}</div>`).join('')}</div>
    <div class="card" style="margin-top:14px"><div class="row"><h2 style="flex:1;margin:0">Budget reallocation simulator</h2><span class="small muted">Remaining approved budget: <b>${inr(remaining)}</b></span><button class="btn sm" id="simReset">Reset</button></div>
      <p class="small muted">Move spend between campaigns (₹ change vs spend to date). Model: value ∝ spend^(1−0.35) per campaign — diminishing returns, an <b>assumption</b>, not evidence.</p>
      <table><tr><th class="l">Campaign</th><th>Spend to date</th><th class="l" style="width:40%">Change</th><th>Δ ₹</th><th>Projected Δ ${S.event_started ? 'visitors' : 'exp. visitors'}</th></tr>
      ${S.campaigns.filter(c => c.spend > 0).map(c => `<tr><td>${esc(c.campaign_name)}</td><td>${inr(c.spend)}</td><td class="l"><input type="range" min="${-c.spend}" max="${c.spend}" step="500" value="${st.sim[c.campaign_id] || 0}" data-sim="${c.campaign_id}" style="width:100%"></td><td id="simd-${c.campaign_id}">${inr(st.sim[c.campaign_id] || 0)}</td><td id="simv-${c.campaign_id}">—</td></tr>`).join('')}
      <tr style="font-weight:700"><td>Net</td><td></td><td></td><td id="simNetD">—</td><td id="simNetV">—</td></tr></table>
      <div class="row" style="margin-top:8px"><span id="simMsg" class="small"></span><div style="flex:1"></div><button class="btn primary sm" id="simApply">Save as plan budgets</button></div></div>`;
  }
  afterRender.decide = S => {
    const upd = () => {
      const moves = Object.entries(st.sim).filter(([, v]) => v).map(([campaign_id, delta_inr]) => ({ campaign_id, delta_inr }));
      const r = E.simulateShift(st.P, st.mgmt, st.date, moves);
      let net = 0; for (const [k, v] of Object.entries(st.sim)) { net += v; const d = document.getElementById('simd-' + k); if (d) d.textContent = (v > 0 ? '+' : '') + inr(v); }
      document.querySelectorAll('[id^=simv-]').forEach(e => e.textContent = '—');
      for (const m of r.moves) { const c = S.campaigns.find(x => x.campaign_name === m.campaign); if (c && m.change != null) { const e = document.getElementById('simv-' + c.campaign_id); e.textContent = (m.change > 0 ? '+' : '') + m.change; e.className = m.change >= 0 ? 'good' : 'bad'; } }
      $('#simNetD').textContent = (net > 0 ? '+' : '') + inr(net); $('#simNetV').textContent = (r.net_change > 0 ? '+' : '') + r.net_change;
      const rem = S.budget - S.spend;
      $('#simMsg').innerHTML = net > rem ? `<span class="bad">Net increase ${inr(net)} exceeds remaining budget ${inr(rem)}.</span>` : net === 0 && moves.length ? '<span class="good">Budget-neutral reallocation.</span>' : '';
    };
    document.querySelectorAll('[data-sim]').forEach(i => i.oninput = () => { st.sim[i.dataset.sim] = +i.value; upd(); });
    upd();
    $('#simReset').onclick = () => { st.sim = {}; render(); };
    $('#simApply').onclick = async () => {
      const ch = Object.entries(st.sim).filter(([, v]) => v); if (!ch.length) return;
      for (const [cid, v] of ch) { const c = S.campaigns.find(x => x.campaign_id === cid); const m = st.mgmt.campaignMeta[cid] = st.mgmt.campaignMeta[cid] || {}; m.planned_budget = Math.max(0, Math.round((m.planned_budget || c.spend) + v)); audit('campaign', `Plan budget for ${c.campaign_name} changed by ${inr(v)} via simulator → ${inr(m.planned_budget)}`); }
      st.sim = {}; await saveMgmt(); render();
    };
    document.querySelectorAll('[data-act]').forEach(b => b.onclick = () => { const R = E.recommend(st.P, st.mgmt, st.date, S); const it = R.items.find(i => i.campaign_id === b.dataset.cid); const verb = { 'SCALE': 'Scale', 'KEEP': 'Maintain', 'CHANGE': 'Fix', 'STOP / CUT': 'Cut' }[b.dataset.act]; taskModal({ title: `${verb} ${it.campaign}: ${b.dataset.act === 'SCALE' ? 'add budget in a gated tranche' : b.dataset.act === 'CHANGE' ? 'test new targeting/creative' : b.dataset.act === 'STOP / CUT' ? 'pause & move budget to top performers' : 'keep and monitor weekly'}`, campaign_id: it.campaign_id, priority: b.dataset.act === 'KEEP' ? 'low' : 'high', source: 'recommendation', notes: it.reason }); });
    document.querySelectorAll('[data-pause]').forEach(b => b.onclick = async () => { const cid = b.dataset.pause; const m = st.mgmt.campaignMeta[cid] = st.mgmt.campaignMeta[cid] || {}; m.status = 'paused'; audit('campaign', `${st.P.cmap[cid].campaign_name} paused from Decide board`); await saveMgmt(); render(); });
  };

  /* ===== EXECUTE: campaigns & tasks ===== */
  function vExecute(S) {
    const tf = st.taskFilter; const owners = [...new Set([...st.P.campaigns.map(c => c.owner_name), ...st.mgmt.tasks.map(t => t.owner)].filter(Boolean))];
    let tasks = st.mgmt.tasks.slice();
    if (tf.status) tasks = tasks.filter(t => t.status === tf.status); if (tf.owner) tasks = tasks.filter(t => t.owner === tf.owner); if (tf.campaign) tasks = tasks.filter(t => (t.campaign_id || '') === tf.campaign);
    tasks.sort((a, b) => (a.status === 'done') - (b.status === 'done') || String(a.due_date).localeCompare(String(b.due_date)));
    const cnt = s => st.mgmt.tasks.filter(t => t.status === s).length, overdue = st.mgmt.tasks.filter(t => t.status !== 'done' && t.due_date && t.due_date < st.date).length;
    return `<h1>Manage execution</h1><p class="sub">Campaign plans and tasks are saved instantly (IndexedDB) and feed the analytics: budgets → budget-used & over-budget alerts, targets → target vs actual, status → decide board.</p>
    <div class="card"><div class="row"><h2 style="flex:1;margin:0">Campaigns</h2><button class="btn sm primary" id="addCamp">+ New campaign</button></div>
    <div class="tablewrap"><table><tr><th class="l">Campaign</th><th class="l">Channel</th><th class="l">Owner</th><th class="l">Status</th><th>Plan budget ₹</th><th>Spent</th><th>Reg target</th><th>Regs</th><th>Visitor target</th><th>Visitors</th><th class="l">Planned end</th></tr>
    ${S.campaigns.map(c => { const m = st.mgmt.campaignMeta[c.campaign_id] || {}; const pc = st.P.cmap[c.campaign_id] || {}; return `<tr><td>${esc(c.campaign_name)} <span class="tag">${c.campaign_id}</span></td><td class="l">${esc(c.channel)}</td>
      <td class="l"><input class="in" data-cm="${c.campaign_id}" data-f="owner_name" value="${esc(m.owner_name || c.owner_name)}" style="min-width:120px"></td>
      <td class="l"><select class="in" data-cm="${c.campaign_id}" data-f="status" style="min-width:95px">${['active', 'paused', 'stopped', 'planned'].map(s => `<option ${s === (m.status || 'active') ? 'selected' : ''}>${s}</option>`).join('')}</select></td>
      <td><input class="in" type="number" data-cm="${c.campaign_id}" data-f="planned_budget" value="${m.planned_budget || 0}" style="width:90px"></td><td class="${m.planned_budget && c.spend > m.planned_budget ? 'bad' : ''}">${inr(c.spend)}</td>
      <td><input class="in" type="number" data-cm="${c.campaign_id}" data-f="registration_target" value="${m.registration_target || 0}" style="width:70px"></td><td class="${tone(m.registration_target ? c.registrants / m.registration_target : null)}">${fmt(c.registrants)}</td>
      <td><input class="in" type="number" data-cm="${c.campaign_id}" data-f="visitor_target" value="${m.visitor_target || 0}" style="width:70px"></td><td class="${S.event_started ? tone(m.visitor_target ? c.visitors / m.visitor_target : null) : ''}">${fmt(c.visitors)}</td>
      <td class="l"><input class="in" type="date" data-cm="${c.campaign_id}" data-f="planned_end" value="${esc(m.planned_end || String(pc.planned_end_at || '').slice(0, 10))}"></td></tr>`; }).join('')}</table></div></div>
    <div class="card" style="margin-top:14px"><div class="row" style="margin-bottom:8px"><h2 style="flex:1;margin:0">Tasks & action items</h2>
      <span class="pill">${cnt('todo')} to do</span><span class="pill info">${cnt('in_progress')} in progress</span><span class="pill warn">${cnt('blocked')} blocked</span><span class="pill good">${cnt('done')} done</span><span class="pill bad">${overdue} overdue (vs ${st.date})</span>
      <select class="in" id="tfS"><option value="">All statuses</option>${['todo', 'in_progress', 'blocked', 'done'].map(s => `<option ${s === tf.status ? 'selected' : ''}>${s}</option>`).join('')}</select>
      <select class="in" id="tfO"><option value="">All owners</option>${owners.map(o => `<option ${o === tf.owner ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>
      <select class="in" id="tfC"><option value="">All campaigns</option>${st.P.campaigns.map(c => `<option value="${c.campaign_id}" ${c.campaign_id === tf.campaign ? 'selected' : ''}>${esc(c.campaign_name)}</option>`).join('')}</select>
      <button class="btn sm primary" id="addTask">+ Task</button></div>
    <div class="tablewrap"><table><tr><th class="l">ID</th><th class="l">Task</th><th class="l">Campaign</th><th class="l">Owner</th><th class="l">Due</th><th class="l">Priority</th><th class="l">Status</th><th class="l">Source</th><th></th></tr>
    ${tasks.map(t => { const od = t.status !== 'done' && t.due_date && t.due_date < st.date; return `<tr><td class="l">${t.id}</td><td class="l" style="white-space:normal;min-width:260px">${esc(t.title)}${t.notes ? `<div class="small muted">${esc(t.notes).slice(0, 160)}</div>` : ''}</td><td class="l">${esc((st.P.cmap[t.campaign_id] || {}).campaign_name || '—')}</td><td class="l">${esc(t.owner)}</td><td class="l ${od ? 'bad' : ''}">${esc(t.due_date)}${od ? ' ⚠' : ''}</td><td class="l"><span class="pill ${t.priority === 'high' ? 'bad' : t.priority === 'medium' ? 'warn' : ''}">${t.priority}</span></td>
      <td class="l"><select class="in" data-ts="${t.id}" style="min-width:110px">${['todo', 'in_progress', 'blocked', 'done'].map(s => `<option ${s === t.status ? 'selected' : ''}>${s}</option>`).join('')}</select></td><td class="l"><span class="tag">${t.source}</span></td><td><button class="btn sm" data-te="${t.id}">Edit</button> <button class="btn sm danger" data-td="${t.id}">✕</button></td></tr>`; }).join('') || '<tr><td colspan="9" class="l muted">No tasks</td></tr>'}</table></div></div>
    <div class="card" style="margin-top:14px"><h2>Activity log</h2><div style="max-height:200px;overflow:auto">${st.mgmt.audit.slice(0, 60).map(a => `<div class="small"><span class="muted">${a.at.replace('T', ' ')}</span> <span class="tag">${a.kind}</span> ${esc(a.text)}</div>`).join('') || '<p class="muted small">No changes yet.</p>'}</div></div>`;
  }
  afterRender.execute = () => {
    document.querySelectorAll('[data-cm]').forEach(i => i.onchange = async () => {
      const cid = i.dataset.cm, f = i.dataset.f; const m = st.mgmt.campaignMeta[cid] = st.mgmt.campaignMeta[cid] || {};
      const v = i.type === 'number' ? +i.value : i.value; const old = m[f]; m[f] = v;
      audit('campaign', `${st.P.cmap[cid].campaign_name}: ${f} ${old ?? '—'} → ${v}`); await saveMgmt(); render();
    });
    document.querySelectorAll('[data-ts]').forEach(s => s.onchange = async () => { const t = st.mgmt.tasks.find(x => x.id === s.dataset.ts); audit('task', `${t.id} status ${t.status} → ${s.value}`); t.status = s.value; await saveMgmt(); render(); });
    document.querySelectorAll('[data-te]').forEach(b => b.onclick = () => taskModal(st.mgmt.tasks.find(x => x.id === b.dataset.te)));
    document.querySelectorAll('[data-td]').forEach(b => b.onclick = async () => { if (!confirm('Delete task ' + b.dataset.td + '?')) return; st.mgmt.tasks = st.mgmt.tasks.filter(x => x.id !== b.dataset.td); audit('task', 'Deleted ' + b.dataset.td); await saveMgmt(); render(); });
    $('#addTask').onclick = () => taskModal({ source: 'manual' });
    $('#addCamp').onclick = campaignModal;
    $('#tfS').onchange = e => { st.taskFilter.status = e.target.value; render(); };
    $('#tfO').onchange = e => { st.taskFilter.owner = e.target.value; render(); };
    $('#tfC').onchange = e => { st.taskFilter.campaign = e.target.value; render(); };
  };

  function modal(html, onSave) {
    const bg = document.createElement('div'); bg.className = 'modal-bg'; bg.innerHTML = `<div class="modal">${html}<div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn" data-x>Cancel</button><button class="btn primary" data-ok>Save</button></div></div>`;
    document.body.appendChild(bg);
    bg.querySelector('[data-x]').onclick = () => bg.remove(); bg.onclick = e => { if (e.target === bg) bg.remove(); };
    bg.querySelector('[data-ok]').onclick = async () => { const vals = {}; bg.querySelectorAll('[name]').forEach(i => vals[i.name] = i.value); const ok = await onSave(vals); if (ok !== false) bg.remove(); };
  }
  function taskModal(t) {
    const isNew = !t.id; t = Object.assign({ title: '', campaign_id: '', owner: '', due_date: E.addDays(st.date, 3), priority: 'medium', status: 'todo', notes: '', source: 'manual' }, t);
    const owners = [...new Set(st.P.campaigns.map(c => c.owner_name))];
    modal(`<h2>${isNew ? 'New task' : 'Edit ' + t.id}</h2>
      <div class="f"><label>Title</label><input class="in" name="title" value="${esc(t.title)}"></div>
      <div class="f"><label>Campaign</label><select class="in" name="campaign_id"><option value="">— none —</option>${st.P.campaigns.map(c => `<option value="${c.campaign_id}" ${c.campaign_id === t.campaign_id ? 'selected' : ''}>${esc(c.campaign_name)}</option>`).join('')}</select></div>
      <div class="f"><label>Owner</label><input class="in" name="owner" list="ownerList" value="${esc(t.owner)}"><datalist id="ownerList">${owners.map(o => `<option>${esc(o)}</option>`).join('')}</datalist></div>
      <div class="f"><label>Due date</label><input class="in" type="date" name="due_date" value="${esc(t.due_date)}"></div>
      <div class="f"><label>Priority</label><select class="in" name="priority">${['high', 'medium', 'low'].map(p => `<option ${p === t.priority ? 'selected' : ''}>${p}</option>`).join('')}</select></div>
      <div class="f"><label>Status</label><select class="in" name="status">${['todo', 'in_progress', 'blocked', 'done'].map(p => `<option ${p === t.status ? 'selected' : ''}>${p}</option>`).join('')}</select></div>
      <div class="f"><label>Notes / rationale</label><textarea class="in" name="notes" rows="3">${esc(t.notes)}</textarea></div>`, async v => {
      if (!v.title.trim()) { alert('Title required'); return false; }
      if (isNew) { const id = 'T-' + String(st.mgmt.nextTaskNo++).padStart(3, '0'); st.mgmt.tasks.push(Object.assign({ id, created_at: nowIso(), source: t.source }, v, { campaign_id: v.campaign_id || null })); audit('task', `Created ${id}: ${v.title}`); }
      else { Object.assign(st.mgmt.tasks.find(x => x.id === t.id), v, { campaign_id: v.campaign_id || null }); audit('task', `Edited ${t.id}`); }
      await saveMgmt(); render();
    });
  }
  function campaignModal() {
    const n = st.P.campaigns.length + 1; const id = 'C' + String(n).padStart(2, '0');
    modal(`<h2>New campaign ${id}</h2><p class="small muted">New campaigns appear in all analytics. Log their daily marketing in ⛁ Data → daily marketing; registrations attach via campaign_id.</p>
      <div class="f"><label>Name</label><input class="in" name="campaign_name"></div><div class="f"><label>Channel</label><input class="in" name="channel" value="new_channel"></div>
      <div class="f"><label>Target audience</label><input class="in" name="target_audience"></div><div class="f"><label>Objective</label><input class="in" name="objective"></div>
      <div class="f"><label>Owner</label><input class="in" name="owner_name"></div><div class="f"><label>Planned budget ₹</label><input class="in" type="number" name="planned_budget" value="10000"></div>
      <div class="f"><label>Registration target</label><input class="in" type="number" name="registration_target" value="100"></div><div class="f"><label>Visitor target</label><input class="in" type="number" name="visitor_target" value="70"></div>
      <div class="f"><label>Planned start</label><input class="in" type="date" name="ps" value="${st.date}"></div><div class="f"><label>Planned end</label><input class="in" type="date" name="pe" value="2025-04-13"></div>`, async v => {
      if (!v.campaign_name.trim()) { alert('Name required'); return false; }
      st.mgmt.newCampaigns.push({ campaign_id: id, campaign_name: v.campaign_name, channel: v.channel, target_audience: v.target_audience, objective: v.objective, owner_name: v.owner_name, created_at: nowIso(), planned_start_at: v.ps + 'T09:00:00', planned_end_at: v.pe + 'T20:00:00', owner_id: '' });
      st.mgmt.campaignMeta[id] = { status: 'planned', planned_budget: +v.planned_budget, registration_target: +v.registration_target, visitor_target: +v.visitor_target, owner_name: v.owner_name };
      audit('campaign', `Created campaign ${id} ${v.campaign_name}`); await saveMgmt(); reprep(); render();
    });
  }

  /* ===== DATA ===== */
  const DT = { daily: ['activity_id', 'campaign_id', 'activity_date', 'impressions', 'clicks', 'reported_reach', 'landing_page_sessions', 'registration_starts', 'marketing_spend_inr', 'platform'], targets: ['effective_at', 'identified_external_people_goal', 'registration_goal', 'unique_external_visitors_goal', 'marketing_budget_inr', 'target_version'], people: ['person_id', 'person_type', 'first_seen_at', 'first_touch_source', 'first_campaign_id'], registrations: ['registration_id', 'person_id', 'campaign_id', 'registered_at'], reg_history: ['history_id', 'registration_id', 'person_id', 'campaign_id', 'effective_at', 'status'], checkins: ['event_id', 'person_id', 'registration_id', 'campaign_id', 'occurred_at', 'result', 'verification', 'source'], interactions: ['interaction_id', 'person_id', 'campaign_id', 'occurred_at', 'event_type'], campaigns: ['campaign_id', 'campaign_name', 'channel', 'target_audience', 'objective', 'owner_name', 'planned_start_at', 'planned_end_at'] };
  const IDF = { daily: 'activity_id', people: 'person_id', registrations: 'registration_id', reg_history: 'history_id', checkins: 'event_id', interactions: 'interaction_id', targets: 'target_version', campaigns: 'campaign_id' };
  function vData(S) {
    const t = st.dataTable, cols = DT[t], all = st.data[t] || [];
    const q = st.dataSearch.toLowerCase();
    const rows = q ? all.filter(r => cols.some(c => String(r[c] ?? '').toLowerCase().includes(q))) : all;
    const per = 25, pages = Math.max(1, Math.ceil(rows.length / per)); st.dataPage = Math.min(st.dataPage, pages - 1);
    const view = rows.slice(st.dataPage * per, st.dataPage * per + per);
    const Q = st.P.quality, s = st.mgmt.settings;
    return `<h1>Data</h1><p class="sub">Edit any source row, upload a changed workbook, or reset. Every change re-runs the engine, so dashboard and copilot update immediately. Edits persist in this browser.</p>
    <div class="grid g3"><div class="card"><h2>Source & quality</h2><div class="small">${esc((st.data.meta || {}).source || 'Uploaded workbook')}</div>
      <table style="margin-top:8px"><tr><th class="l">Table</th><th>Raw</th><th>Dup IDs removed</th><th>Kept</th></tr>${['daily', 'people', 'interactions', 'registrations', 'reg_history', 'checkins'].map(k => `<tr><td>${k}</td><td>${fmt(Q[k].raw)}</td><td class="${Q[k].duplicates_removed ? 'warn' : ''}">${Q[k].duplicates_removed}</td><td>${fmt(Q[k].kept)}</td></tr>`).join('')}</table>
      <div class="note">Excluded from goals: ${Q.excluded_non_external_people} internal/staff/test people. ${Q.negative_spend_rows} negative spend rows = vendor credits (netted).</div></div>
    <div class="card"><h2>Upload / reset</h2><p class="small muted">Upload an .xlsx with the same sheet names as the original (Event, Targets, Campaigns, Daily Marketing, People, Interest and Engagement, Registrations, Registration History, Check-ins).</p>
      <input type="file" id="upl" accept=".xlsx,.xls"><div id="uplMsg" class="small" style="margin-top:6px"></div>
      <div class="row" style="margin-top:10px"><button class="btn" id="exportBtn">Export JSON (data + plans + tasks)</button><button class="btn danger" id="resetData">Reset to original data</button><button class="btn danger" id="resetAll">Reset everything</button></div></div>
    <div class="card"><h2>Projection assumptions</h2><p class="small muted">Used only for pre-event projections and labelled as assumptions everywhere.</p>
      <div class="f row"><label style="width:170px">Show-rate of confirmed</label><input class="in" type="number" step="0.01" min="0" max="1" id="asShow" value="${s.show_rate_assumption}"></div>
      <div class="f row" style="margin-top:6px"><label style="width:170px">Walk-in visitors</label><input class="in" type="number" id="asWalk" value="${s.walkin_assumption}"></div>
      <div class="note">2025 evidence: 77% of confirmed registrants attended (1,925 / 2,500); 125 walk-ins.</div></div></div>
    <div class="card" style="margin-top:14px"><div class="row" style="margin-bottom:8px"><h2 style="margin:0">Table editor</h2>
      <select class="in" id="dtSel">${Object.keys(DT).map(k => `<option ${k === t ? 'selected' : ''}>${k}</option>`).join('')}</select>
      <input class="in" id="dtSearch" placeholder="Search…" value="${esc(st.dataSearch)}"><span class="small muted">${fmt(rows.length)} rows</span><div style="flex:1"></div>
      <button class="btn sm" id="pgPrev">‹</button><span class="small">${st.dataPage + 1} / ${pages}</span><button class="btn sm" id="pgNext">›</button><button class="btn sm primary" id="addRow">+ Add row</button></div>
      <div class="tablewrap"><table><tr>${cols.map(c => `<th class="l">${c}</th>`).join('')}<th></th></tr>${view.map(r => `<tr>${cols.map(c => `<td class="l">${esc(r[c])}</td>`).join('')}<td><button class="btn sm" data-er="${all.indexOf(r)}">Edit</button> <button class="btn sm danger" data-dr="${all.indexOf(r)}">✕</button></td></tr>`).join('')}</table></div></div>`;
  }
  afterRender.data = () => {
    $('#dtSel').onchange = e => { st.dataTable = e.target.value; st.dataPage = 0; st.dataSearch = ''; render(); };
    let sq; $('#dtSearch').oninput = e => { clearTimeout(sq); sq = setTimeout(() => { st.dataSearch = e.target.value; st.dataPage = 0; render(); const el = $('#dtSearch'); el.focus(); el.setSelectionRange(el.value.length, el.value.length); }, 300); };
    $('#pgPrev').onclick = () => { st.dataPage = Math.max(0, st.dataPage - 1); render(); };
    $('#pgNext').onclick = () => { st.dataPage++; render(); };
    $('#addRow').onclick = () => rowModal(st.dataTable, -1);
    document.querySelectorAll('[data-er]').forEach(b => b.onclick = () => rowModal(st.dataTable, +b.dataset.er));
    document.querySelectorAll('[data-dr]').forEach(b => b.onclick = async () => { const t = st.dataTable, r = st.data[t][+b.dataset.dr]; if (!confirm('Delete row ' + r[IDF[t]] + '?')) return; st.data[t].splice(+b.dataset.dr, 1); await saveData(`Deleted ${t} row ${r[IDF[t]]}`); });
    $('#asShow').onchange = async e => { st.mgmt.settings.show_rate_assumption = +e.target.value; audit('settings', 'Show-rate assumption → ' + e.target.value); await saveMgmt(); render(); };
    $('#asWalk').onchange = async e => { st.mgmt.settings.walkin_assumption = +e.target.value; audit('settings', 'Walk-in assumption → ' + e.target.value); await saveMgmt(); render(); };
    $('#resetData').onclick = async () => { if (!confirm('Replace data with the original dataset? Plans and tasks are kept.')) return; const r = await fetch('data/seed.json'); st.data = await r.json(); st.mgmt.dataEdited = false; audit('data', 'Reset to original dataset'); await Store.set('data', st.data); await saveMgmt(); reprep(); render(); };
    $('#resetAll').onclick = async () => { if (!confirm('Reset data, plans, tasks and chat to defaults?')) return; await Store.del('data'); await Store.del('mgmt'); location.reload(); };
    $('#exportBtn').onclick = () => { const blob = new Blob([JSON.stringify({ data: st.data, mgmt: Object.assign({}, st.mgmt, { settings: Object.assign({}, st.mgmt.settings, { api_key: '' }) }) })], { type: 'application/json' }); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'growth-center-export.json'; a.click(); };
    $('#upl').onchange = e => uploadXlsx(e.target.files[0]);
  };
  function rowModal(t, idx) {
    const cols = DT[t], r = idx >= 0 ? st.data[t][idx] : {};
    const defaults = { daily: { activity_id: 'ACT-U' + Date.now().toString(36), activity_date: st.date, platform: 'manual entry', impressions: 0, clicks: 0, reported_reach: 0, landing_page_sessions: 0, registration_starts: 0, marketing_spend_inr: 0 }, people: { person_id: 'U' + Date.now().toString(36), person_type: 'external', first_seen_at: st.date + 'T12:00:00', first_touch_source: 'campaign' }, registrations: { registration_id: 'RU' + Date.now().toString(36), registered_at: st.date + 'T12:00:00' }, reg_history: { history_id: 'HU' + Date.now().toString(36), effective_at: st.date + 'T12:00:00', status: 'confirmed' }, checkins: { event_id: 'CHKU' + Date.now().toString(36), occurred_at: '2025-04-12T12:00:00', result: 'admitted', verification: 'verified', source: 'manual' }, interactions: { interaction_id: 'IU' + Date.now().toString(36), occurred_at: st.date + 'T12:00:00' }, targets: { effective_at: st.date + 'T09:00:00', target_version: 'Revised ' + st.date } }[t] || {};
    const v0 = idx >= 0 ? r : defaults;
    modal(`<h2>${idx >= 0 ? 'Edit' : 'Add'} ${t} row</h2>${cols.map(c => `<div class="f"><label>${c}</label><input class="in" name="${c}" value="${esc(v0[c] ?? '')}"></div>`).join('')}<p class="small muted">Dates: YYYY-MM-DD or YYYY-MM-DDTHH:MM:SS (IST). Numbers are parsed automatically.</p>`, async v => {
      const out = {}; for (const c of cols) { const x = v[c]; out[c] = x === '' ? null : (/^-?\d+(\.\d+)?$/.test(x) && !/(_id|^person_id|^registration_id|^campaign_id)$/.test(c) ? +x : x); }
      if (idx >= 0) Object.assign(st.data[t][idx], out); else (st.data[t] = st.data[t] || []).push(out);
      await saveData(`${idx >= 0 ? 'Edited' : 'Added'} ${t} row ${out[IDF[t]]}`);
    });
  }
  async function uploadXlsx(file) {
    const msg = $('#uplMsg'); if (!file) return; if (!window.XLSX) { msg.textContent = 'Spreadsheet parser not loaded (offline?).'; return; }
    try {
      const wb = XLSX.read(await file.arrayBuffer(), { cellDates: true });
      const map = { 'Event': 'event', 'Targets': 'targets', 'Campaigns': 'campaigns', 'Daily Marketing': 'daily', 'People': 'people', 'Interest and Engagement': 'interactions', 'Registrations': 'registrations', 'Registration History': 'reg_history', 'Check-ins': 'checkins' };
      const pad = n => String(n).padStart(2, '0');
      const iso = (d, dateOnly) => dateOnly ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
      const nd = {}; const missing = [];
      for (const [sh, k] of Object.entries(map)) {
        const ws = wb.Sheets[sh]; if (!ws) { missing.push(sh); nd[k] = st.data[k]; continue; }
        nd[k] = XLSX.utils.sheet_to_json(ws, { defval: null }).map(r => { const o = {}; for (const [c, v] of Object.entries(r)) o[c] = v instanceof Date ? iso(new Date(Math.round(v.getTime() / 1000) * 1000), c === 'activity_date' || c === 'history_start' || c === 'history_end') : (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(v) ? v.replace(' ', 'T').slice(0, 19) : v); return o; });
      }
      nd.meta = { source: 'Uploaded: ' + file.name + ' (' + new Date().toLocaleString() + ')' };
      st.data = nd; msg.innerHTML = `<span class="good">Loaded ${file.name}.</span> ${missing.length ? 'Kept current data for missing sheets: ' + missing.join(', ') : ''}`;
      await saveData('Uploaded workbook ' + file.name);
    } catch (e) { msg.innerHTML = '<span class="bad">Could not read file: ' + esc(e.message) + '</span>'; }
  }

  /* ===== 2026 PLAN ===== */
  function vPlan() {
    const p = window.PLAN_2026; if (!p) return '<p>Plan missing</p>';
    const pl = st.mgmt.plan2026 || (st.mgmt.plan2026 = { leads: Object.fromEntries(p.base_channels.map(c => [c.channel, c.leads])), elasticity: p.assumptions.elasticity, walkins: 125 });
    const A = { 'College Partnerships': [500, 450, 385, 31000], 'Campus Ambassadors': [600, 520, 390, 42000], 'Student Referrals': [410, 350, 275, 19000], 'Organic Search': [290, 250, 195, 14000], 'Community Groups': [250, 200, 165, 16000], 'Paid Social': [960, 680, 340, 93000], 'Creator Partners': [490, 350, 175, 59000] };
    let tS = 0, tL = 0, tR = 0, tV = 0;
    const rows = Object.entries(A).map(([n, [l, r, v, s]]) => { const L = +pl.leads[n] || 0; const cpl = s / l * Math.pow(Math.max(L, 1) / l, pl.elasticity); const sp = L * cpl, R = L * r / l, V = R * v / r; tS += sp; tL += L; tR += R; tV += V; return { n, L, cpl, sp, R, V, cpv: V ? sp / V : null }; });
    tV += +pl.walkins;
    return `<h1>2026 plan — ${p.city}</h1><p class="sub">2025 rates are <b>sourced</b> from the dataset; 2026 volumes, elasticity and bet uplifts are <b>assumptions</b>. Edit the channel leads to re-run the base-case model live.</p>
    <div class="grid g4">${kpi('2025 actual visitors', p.actual_2025.visitors, null, 'CPV ' + inr(p.actual_2025.cpv) + ' · spend ' + inr(p.actual_2025.spend))}${kpi('2026 base case', p.base.visitors, null, inr(p.base.spend) + ' · CPV ' + inr(p.base.cpv) + ' · reallocation only')}${kpi('2026 stretch', p.stretch.visitors, null, inr(p.stretch.spend) + ' · CPV ' + inr(p.stretch.cpv) + ' · base + 5 bets')}${kpi('Capacity ceiling', p.capacity.max_uniques_at_cap, null, p.capacity.cap_per_day + '/day venue cap · ' + p.capacity.scanner_lanes_needed + ' scanner lanes at stretch')}</div>
    <div class="card" style="margin-top:14px"><div class="row"><h2 style="flex:1;margin:0">Base-case channel model (live)</h2><label class="small">Elasticity <input class="in" type="number" step="0.05" id="plE" value="${pl.elasticity}" style="width:70px"></label><label class="small">Walk-ins <input class="in" type="number" id="plW" value="${pl.walkins}" style="width:70px"></label></div>
      <table><tr><th class="l">Channel</th><th>2025 leads</th><th>2026 leads</th><th>CPL</th><th>Spend</th><th>Lead→Reg (2025)</th><th>Registrants</th><th>Show (2025)</th><th>Visitors</th><th>CPV</th></tr>
      ${rows.map(r => `<tr><td>${r.n}</td><td>${A[r.n][0]}</td><td><input class="in" type="number" data-pl="${r.n}" value="${r.L}" style="width:80px"></td><td>${inr(r.cpl)}</td><td>${inr(r.sp)}</td><td>${pct(A[r.n][1] / A[r.n][0])}</td><td>${fmt(r.R)}</td><td>${pct(A[r.n][2] / A[r.n][1])}</td><td>${fmt(r.V)}</td><td>${inr(r.cpv)}</td></tr>`).join('')}
      <tr style="font-weight:700"><td>Total (+ ${pl.walkins} walk-ins)</td><td>3,500</td><td>${fmt(tL)}</td><td></td><td>${inr(tS)}</td><td></td><td>${fmt(tR)}</td><td></td><td>${fmt(tV)}</td><td>${inr(tS / tV)}</td></tr></table>
      <div class="note">CPL₂₀₂₆ = CPL₂₀₂₅ × (leads₂₀₂₆ / leads₂₀₂₅)^elasticity (diminishing returns). Registrants = leads × 2025 lead→registrant rate; visitors = registrants × 2025 registrant show rate.</div></div>
    <div class="card" style="margin-top:14px"><h2>Five ranked bets</h2><p class="small muted">${esc(p.framework)}</p><div class="tablewrap"><table><tr><th class="l">#</th><th class="l">Bet</th><th class="l">Decision</th><th>Budget</th><th>+Visitors</th><th>Confidence</th><th>CAV/₹1k</th><th>Score</th><th class="l">Scale if</th><th class="l">Stop if</th></tr>
      ${p.bets.map(b => `<tr><td class="l">${b.rank}</td><td class="l" style="white-space:normal;min-width:220px"><b>${esc(b.name)}</b><div class="small muted">${esc(b.concept)}</div></td><td class="l">${verdictPill(b.decision.startsWith('DOUBLE') ? 'SCALE' : b.decision.startsWith('TEST') ? 'CHANGE' : 'KEEP').replace(/>[^<]+</, '>' + b.decision + '<')}</td><td>${inr(b.budget)}</td><td>+${b.visitors}</td><td>${pct(b.confidence)}</td><td>${b.cav_per_1k}</td><td><b>${b.score}</b></td><td class="l small" style="white-space:normal">${esc(b.scale)}</td><td class="l small" style="white-space:normal">${esc(b.stop)}</td></tr>`).join('')}</table></div>
      <h3 style="margin-top:12px">Deprioritised</h3>${p.deprioritised.map(d => `<div class="small">✕ <b>${esc(d.name)}</b> — ${esc(d.why)}</div>`).join('')}
      <div class="row" style="margin-top:10px"><button class="btn primary sm" id="planTasks">Create launch tasks for the 5 bets</button></div></div>`;
  }
  afterRender.plan = () => {
    document.querySelectorAll('[data-pl]').forEach(i => i.onchange = async () => { st.mgmt.plan2026.leads[i.dataset.pl] = +i.value; await saveMgmt(); render(); });
    $('#plE').onchange = async e => { st.mgmt.plan2026.elasticity = +e.target.value; await saveMgmt(); render(); };
    $('#plW').onchange = async e => { st.mgmt.plan2026.walkins = +e.target.value; await saveMgmt(); render(); };
    $('#planTasks').onclick = async () => {
      const ownerFor = { S1: 'Meera Iyer', S2: 'Dev Malhotra', S3: 'Dev Malhotra', S4: 'Arjun Verma', S5: 'Nisha Rao' }, campFor = { S1: 'C04', S3: 'C05', S4: 'C06', S5: null, S2: null };
      for (const b of window.PLAN_2026.bets) { const id = 'T-' + String(st.mgmt.nextTaskNo++).padStart(3, '0'); st.mgmt.tasks.push({ id, title: `[2026 bet #${b.rank}] Launch ${b.name}`, campaign_id: campFor[b.id], owner: ownerFor[b.id], due_date: E.addDays(st.date, 7 * b.rank), status: 'todo', priority: b.rank <= 3 ? 'high' : 'medium', source: 'plan', notes: `Budget ${inr(b.budget)} · KPI: ${b.kpis.join(', ')} · Scale: ${b.scale} · Stop: ${b.stop}`, created_at: nowIso() }); }
      audit('task', 'Created 5 launch tasks from 2026 plan'); await saveMgmt(); st.tab = 'execute'; document.querySelectorAll('nav button').forEach(x => x.classList.toggle('on', x.dataset.tab === 'execute')); render();
    };
  };

  /* ===== COPILOT UI ===== */
  const CHIPS = ['Which campaigns should we scale or cut, and why?', 'Where is the biggest bottleneck in the funnel?', 'Compare Paid Social vs College Partnerships on cost and show-up', 'What changed between 2025-03-14 and 2025-04-11?', 'If we move ₹20,000 from Paid Social to Student Referrals, what happens?', 'What is the attendance rate by age group?', 'Which tasks are overdue?'];
  function setupCopilot() {
    const cp = $('#copilot');
    if (window.innerWidth < 900) cp.classList.add('closed');
    $('#cpToggle').onclick = () => cp.classList.toggle('closed');
    $('#cpClose').onclick = () => cp.classList.add('closed');
    $('#cpClear').onclick = async () => { st.mgmt.chat = []; st.contents = []; st.proposals = {}; await saveMgmt(); drawChat(); };
    $('#cpSettings').onclick = settingsModal;
    $('#cpChips').innerHTML = CHIPS.map(c => `<span class="chip">${esc(c)}</span>`).join('');
    $('#cpChips').onclick = e => { if (e.target.classList.contains('chip')) { $('#cpText').value = e.target.textContent; send(); } };
    $('#cpSend').onclick = send;
    $('#cpText').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } };
    // rebuild model context from persisted visible chat (text only) so follow-ups survive reloads
    st.contents = []; for (const m of st.mgmt.chat) if (m.role === 'user' || m.role === 'bot') st.contents.push({ role: m.role === 'user' ? 'user' : 'model', parts: [{ text: m.text }] });
    drawChat();
  }
  function md(s) {
    let h = esc(s);
    h = h.replace(/(^|\n)((?:\|[^\n]+\|\n?)+)/g, (m, pre, tbl) => { const lines = tbl.trim().split('\n').filter(l => !/^\|\s*:?-{2,}/.test(l)); return pre + '<table>' + lines.map((l, i) => '<tr>' + l.replace(/^\||\|$/g, '').split('|').map(c => (i ? '<td class="l">' : '<th class="l">') + c.trim() + (i ? '</td>' : '</th>')).join('') + '</tr>').join('') + '</table>'; });
    h = h.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>').replace(/^#{1,4} (.+)$/gm, '<b>$1</b>');
    h = h.replace(/(^|\n)((?:\s*[-*] .+(?:\n|$))+)/g, (m, pre, list) => pre + '<ul>' + list.trim().split('\n').map(l => '<li>' + l.replace(/^\s*[-*] /, '') + '</li>').join('') + '</ul>');
    h = h.replace(/(^|\n)((?:\s*\d+\. .+(?:\n|$))+)/g, (m, pre, list) => pre + '<ol>' + list.trim().split('\n').map(l => '<li>' + l.replace(/^\s*\d+\. /, '') + '</li>').join('') + '</ol>');
    return h.split(/\n{2,}/).map(p => /^<(table|ul|ol)/.test(p.trim()) ? p : '<p>' + p.replace(/\n/g, '<br>') + '</p>').join('');
  }
  function drawChat() {
    const box = $('#cpMsgs');
    if (!st.mgmt.chat.length) box.innerHTML = `<div class="msg bot"><p><b>Hi — I'm your growth analyst.</b> I answer from the live campaign data (as of the date selected above), run calculations, diagnose bottlenecks, simulate budget moves and can draft tasks or campaign changes for you to confirm.</p><p class="small muted">I'll tell you when the data can't support an answer.</p></div>`;
    else box.innerHTML = st.mgmt.chat.map((m, i) => {
      if (m.role === 'user') return `<div class="msg user">${esc(m.text)}</div>`;
      if (m.role === 'sys') return `<div class="msg sys">${esc(m.text)}</div>`;
      if (m.role === 'proposal') return proposalCard(m, i);
      return `<div class="msg bot">${md(m.text)}${m.trace && m.trace.length ? `<div class="trace">Data used: ${m.trace.map(t => `<code title="${esc(JSON.stringify(t.args))}">${t.name}${t.ok ? '' : ' ⚠'}</code>`).join(' ')}</div>` : ''}</div>`;
    }).join('');
    if (st.busy) box.innerHTML += `<div class="msg bot"><span class="typing"></span> <span class="small muted" id="cpTrace">thinking…</span></div>`;
    box.scrollTop = box.scrollHeight;
    box.querySelectorAll('[data-pc]').forEach(b => b.onclick = () => resolveProposal(+b.dataset.pc, b.dataset.v === '1'));
  }
  function proposalCard(m, i) {
    const p = m.proposal;
    const body = p.kind === 'task' ? `<div><b>New task:</b> ${esc(p.title)}</div><div><span class="k">Campaign:</span> ${esc((st.P.cmap[p.campaign_id] || {}).campaign_name || '—')} · <span class="k">Owner:</span> ${esc(p.owner || '—')} · <span class="k">Due:</span> ${esc(p.due_date)} · <span class="k">Priority:</span> ${esc(p.priority)}</div>`
      : `<div><b>Change campaign:</b> ${esc(p.campaign_name)}</div>${Object.entries(p.changes).map(([k, v]) => `<div><span class="k">${k}:</span> ${esc(p.before[k] ?? '—')} → <b>${esc(v)}</b></div>`).join('')}`;
    return `<div class="proposal">${body}<div class="small muted" style="margin-top:4px">Why: ${esc(p.rationale)}</div>${m.state === 'pending' ? `<div class="row" style="margin-top:8px"><button class="btn primary sm" data-pc="${i}" data-v="1">Confirm</button><button class="btn sm" data-pc="${i}" data-v="0">Dismiss</button></div>` : `<div class="small" style="margin-top:6px">${m.state === 'confirmed' ? '✓ Confirmed — ' + esc(m.result || '') : '✕ Dismissed'}</div>`}</div>`;
  }
  async function resolveProposal(i, ok) {
    const m = st.mgmt.chat[i]; if (!m || m.state !== 'pending') return; const p = m.proposal;
    if (ok) {
      if (p.kind === 'task') { const id = 'T-' + String(st.mgmt.nextTaskNo++).padStart(3, '0'); st.mgmt.tasks.push({ id, title: p.title, campaign_id: p.campaign_id, owner: p.owner, due_date: p.due_date, status: 'todo', priority: p.priority, source: 'ai-copilot', notes: p.rationale, created_at: nowIso() }); m.result = 'task ' + id + ' created'; audit('task', `AI-proposed task ${id} confirmed by user: ${p.title}`); }
      else { const mm = st.mgmt.campaignMeta[p.campaign_id] = st.mgmt.campaignMeta[p.campaign_id] || {}; Object.assign(mm, p.changes); m.result = 'campaign updated'; audit('campaign', `AI-proposed change to ${p.campaign_name} confirmed: ${JSON.stringify(p.changes)}`); }
      m.state = 'confirmed';
    } else m.state = 'dismissed';
    const note = `[User ${ok ? 'CONFIRMED' : 'DISMISSED'} proposal ${p.id}${ok ? ': ' + m.result : ''}]`;
    st.contents.push({ role: 'user', parts: [{ text: note }] }, { role: 'model', parts: [{ text: 'Noted.' }] });
    st.mgmt.chat.push({ role: 'sys', text: ok ? '✓ ' + m.result + ' — saved to Campaigns & Tasks' : 'Proposal dismissed' });
    await saveMgmt(); drawChat(); render();
  }
  async function send() {
    const ta = $('#cpText'); const text = ta.value.trim(); if (!text || st.busy) return;
    ta.value = ''; st.mgmt.chat.push({ role: 'user', text }); st.busy = true; drawChat();
    const ctx = { P: st.P, mgmt: st.mgmt, date: st.date, onProposal: p => { st.mgmt.chat.push({ role: 'proposal', proposal: p, state: 'pending' }); } };
    try {
      const r = await Copilot.ask(ctx, st.contents, text, tr => { const el = $('#cpTrace'); if (el) el.textContent = 'querying: ' + tr.map(t => t.name).join(' → '); });
      // keep proposals after the answer text for reading order
      const props = []; while (st.mgmt.chat.length && st.mgmt.chat[st.mgmt.chat.length - 1].role === 'proposal') props.unshift(st.mgmt.chat.pop());
      st.mgmt.chat.push({ role: 'bot', text: r.text, trace: r.trace }, ...props);
    } catch (e) {
      st.contents.pop();
      st.mgmt.chat.push({ role: 'sys', text: '⚠ ' + e.message });
    }
    st.busy = false; if (st.contents.length > 80) st.contents = st.contents.slice(-80);
    await saveMgmt(); drawChat();
  }
  function settingsModal() {
    const s = st.mgmt.settings;
    modal(`<h2>Copilot settings</h2><p class="small muted">If this app is deployed with a server-side <code>GEMINI_API_KEY</code>, leave the key empty. Otherwise paste a free Gemini API key from <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">Google AI Studio</a>; it is stored only in this browser and sent only to Google.</p>
      <div class="f"><label>Gemini API key</label><input class="in" type="password" name="api_key" value="${esc(s.api_key || '')}" placeholder="optional"></div>
      <div class="f"><label>Model</label><input class="in" name="gemini_model" list="mdl" value="${esc(s.gemini_model)}"><datalist id="mdl"><option>gemini-3.5-flash-lite</option><option>gemini-3.1-flash-lite</option><option>gemini-3.5-flash</option><option>gemini-3.6-flash</option></datalist></div>`, async v => { s.api_key = v.api_key.trim(); s.gemini_model = v.gemini_model.trim() || 'gemini-3.5-flash-lite'; await saveMgmt(); });
  }

  init().catch(e => { $('#main').innerHTML = '<p class="bad">Failed to start: ' + esc(e.message) + '</p>'; console.error(e); });
})();
