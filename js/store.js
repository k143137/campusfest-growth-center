/* Persistence layer: IndexedDB (survives reloads, handles the ~4 MB dataset), with an in-memory
   fallback when storage is blocked. Two records: 'data' (source tables) and 'mgmt' (campaign plans,
   tasks, settings, audit log, chat). Every write bumps a version so analytics recompute. */
(function (global) {
  'use strict';
  const DB = 'campusfest-growth-center', STORE = 'kv', VERSION = 1;
  let dbp = null, memory = {};
  function open() {
    if (dbp) return dbp;
    dbp = new Promise((res) => {
      try {
        const rq = indexedDB.open(DB, VERSION);
        rq.onupgradeneeded = () => rq.result.createObjectStore(STORE);
        rq.onsuccess = () => res(rq.result);
        rq.onerror = () => res(null);
      } catch (e) { res(null); }
    });
    return dbp;
  }
  async function get(k) {
    const db = await open(); if (!db) return memory[k];
    return new Promise(res => { try { const t = db.transaction(STORE).objectStore(STORE).get(k); t.onsuccess = () => res(t.result); t.onerror = () => res(memory[k]); } catch (e) { res(memory[k]); } });
  }
  async function set(k, v) {
    memory[k] = v; const db = await open(); if (!db) return false;
    return new Promise(res => { try { const tx = db.transaction(STORE, 'readwrite'); tx.objectStore(STORE).put(v, k); tx.oncomplete = () => res(true); tx.onerror = () => res(false); } catch (e) { res(false); } });
  }
  async function del(k) { delete memory[k]; const db = await open(); if (!db) return; return new Promise(res => { const tx = db.transaction(STORE, 'readwrite'); tx.objectStore(STORE).delete(k); tx.oncomplete = () => res(true); tx.onerror = () => res(false); }); }

  /* Simulated management data (clearly labelled as simulated in the UI/README):
     campaign budget split of the ₹3,00,000 revised plan, per-campaign targets and a starter task list. */
  function defaultMgmt() {
    const meta = {
      C01: { status: 'active', planned_budget: 45000, registration_target: 560, visitor_target: 400 },
      C02: { status: 'active', planned_budget: 90000, registration_target: 760, visitor_target: 450 },
      C03: { status: 'active', planned_budget: 60000, registration_target: 420, visitor_target: 250 },
      C04: { status: 'active', planned_budget: 35000, registration_target: 480, visitor_target: 380 },
      C05: { status: 'active', planned_budget: 22000, registration_target: 380, visitor_target: 280 },
      C06: { status: 'active', planned_budget: 15000, registration_target: 330, visitor_target: 230 },
      C07: { status: 'active', planned_budget: 18000, registration_target: 270, visitor_target: 210 }
    };
    const t = (id, title, campaign_id, owner, due_date, status, priority, notes) => ({ id, title, campaign_id, owner, due_date, status, priority, source: 'seed', notes: notes || '', created_at: '2025-03-15T10:00:00' });
    const tasks = [
      t('T-001', 'Weekly paid-social creative refresh (3 new variants)', 'C02', 'Arjun Verma', '2025-03-21', 'done', 'medium'),
      t('T-002', 'Sign 10 more college clubs for group registrations', 'C04', 'Meera Iyer', '2025-03-28', 'in_progress', 'high'),
      t('T-003', 'Ambassador leaderboard + weekly payout', 'C01', 'Meera Iyer', '2025-03-25', 'done', 'high'),
      t('T-004', 'Referral reward: fast-lane entry for 3 friends registered', 'C05', 'Dev Malhotra', '2025-04-02', 'in_progress', 'high'),
      t('T-005', 'SEO: event FAQ + schedule page for "college fest this weekend"', 'C06', 'Arjun Verma', '2025-03-30', 'todo', 'medium'),
      t('T-006', 'Creator brief v2 — focus on lineup reveal, track UTM by creator', 'C03', 'Nisha Rao', '2025-03-27', 'blocked', 'medium', 'Waiting on lineup confirmation'),
      t('T-007', 'WhatsApp reminder sequence D-7 / D-1 / day-of with QR ticket', null, 'Dev Malhotra', '2025-04-05', 'todo', 'high'),
      t('T-008', 'Reduce message frequency for community leads (opt-out watch)', 'C07', 'Nisha Rao', '2025-03-24', 'todo', 'low')
    ];
    return {
      campaignMeta: meta, newCampaigns: [], tasks, nextTaskNo: 9, audit: [], chat: [],
      settings: { as_of: '2025-04-20', show_rate_assumption: 0.75, walkin_assumption: 125, gemini_model: 'gemini-3.5-flash-lite', model_v: 2, api_key: '' },
      plan2026: null
    };
  }

  global.Store = { get, set, del, defaultMgmt };
})(window);
