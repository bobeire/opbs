/**
 * Fleet dashboard: a single self-contained HTML page served by the fleet
 * server at /. Vanilla JS, no build step, no external assets - it fetches
 * /api/fleet, renders one row per machine, and provides client-side search plus
 * status/group filters and per-group summaries. Written without template
 * literals inside so the page stays a plain string constant.
 */
export const FLEET_DASHBOARD_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>OPBS Fleet</title>
<style>
  :root {
    --bg: #10141a; --panel: #171d26; --border: #273040; --text: #dbe2ee;
    --muted: #8593a8; --ok: #3fb950; --warning: #d29922; --critical: #f85149;
    --stale: #8b949e; --accent: #58a6ff;
  }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--text);
         font: 14px/1.45 "Segoe UI", system-ui, sans-serif; }
  header { display: flex; align-items: baseline; gap: 16px; flex-wrap: wrap;
           padding: 18px 24px 10px; }
  h1 { font-size: 18px; margin: 0; font-weight: 600; }
  .chips { display: flex; gap: 8px; flex-wrap: wrap; }
  .chip { padding: 2px 10px; border-radius: 999px; font-size: 12px;
          background: var(--panel); border: 1px solid var(--border); }
  .chip b { font-weight: 600; }
  .chip.ok b { color: var(--ok); } .chip.warning b { color: var(--warning); }
  .chip.critical b { color: var(--critical); } .chip.stale b { color: var(--stale); }
  #meta { margin-left: auto; color: var(--muted); font-size: 12px; }
  .toolbar { display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
             padding: 0 24px 8px; }
  .toolbar input, .toolbar select {
    background: var(--panel); color: var(--text); border: 1px solid var(--border);
    border-radius: 6px; padding: 6px 10px; font: inherit; min-height: 32px;
  }
  .toolbar input { min-width: 260px; flex: 1 1 260px; max-width: 420px; }
  .toolbar select { flex: 0 0 auto; }
  #shown { color: var(--muted); font-size: 12px; }
  .group-summary { padding: 0 24px 10px; }
  .group-summary:empty { display: none; }
  .group-summary .chip { font-size: 11px; }
  main { padding: 8px 24px 32px; }
  table { width: 100%; border-collapse: collapse; background: var(--panel);
          border: 1px solid var(--border); border-radius: 8px; overflow: hidden; }
  th, td { text-align: left; padding: 10px 12px; border-bottom: 1px solid var(--border);
           vertical-align: top; }
  th { font-size: 11px; text-transform: uppercase; letter-spacing: .06em;
       color: var(--muted); font-weight: 600; background: #1b2330; }
  tr:last-child td { border-bottom: none; }
  .dot { display: inline-block; width: 10px; height: 10px; border-radius: 50%;
         margin-right: 8px; vertical-align: baseline; }
  .dot.ok { background: var(--ok); } .dot.warning { background: var(--warning); }
  .dot.critical { background: var(--critical); }
  .dot.stale { background: var(--stale); }
  .host { font-weight: 600; }
  .sub { color: var(--muted); font-size: 12px; }
  .reasons { color: var(--warning); font-size: 12px; margin-top: 3px; }
  .reasons.critical { color: var(--critical); }
  .bad { color: var(--critical); font-weight: 600; }
  .warn { color: var(--warning); }
  .good { color: var(--ok); }
  .empty { padding: 28px; text-align: center; color: var(--muted);
           background: var(--panel); border: 1px solid var(--border);
           border-radius: 8px; }
  footer { padding: 0 24px 24px; color: var(--muted); font-size: 12px; }
</style>
</head>
<body>
<header>
  <h1>OPBS Fleet</h1>
  <div class="chips" id="chips"></div>
  <div id="meta"></div>
</header>
<div class="toolbar">
  <input id="search" type="search" placeholder="Search hostname, machine ID or group" aria-label="Search machines">
  <select id="status" aria-label="Filter by status">
    <option value="">All statuses</option>
    <option value="critical">Critical</option>
    <option value="stale">Stale</option>
    <option value="warning">Warning</option>
    <option value="ok">OK</option>
  </select>
  <select id="group" aria-label="Filter by group">
    <option value="">All groups</option>
  </select>
  <span id="shown"></span>
</div>
<div class="chips group-summary" id="groupSummary" aria-label="Group summaries"></div>
<main id="main"><div class="empty">Loading&hellip;</div></main>
<footer id="foot"></footer>
<script>
(function () {
  var ORDER = { critical: 0, stale: 1, warning: 2, ok: 3 };
  var state = { data: null, search: '', status: '', group: '' };
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function age(ms) {
    if (ms == null) return '<span class="sub">never</span>';
    var s = Math.max(0, Math.round((Date.now() - ms) / 1000));
    if (s < 90) return s + 's ago';
    var m = Math.round(s / 60);
    if (m < 90) return m + 'm ago';
    var h = Math.round(m / 60);
    if (h < 48) return h + 'h ago';
    return Math.round(h / 24) + 'd ago';
  }
  function backupAge(checkin) {
    var newest = null;
    checkin.destinations.forEach(function (d) {
      if (d.lastBackupAt != null && (newest === null || d.lastBackupAt > newest)) {
        newest = d.lastBackupAt;
      }
    });
    return age(newest);
  }
  function consistency(checkin) {
    var newestAt = null, newestDest = null;
    checkin.destinations.forEach(function (d) {
      if (d.lastBackupAt != null && (newestAt === null || d.lastBackupAt > newestAt)) {
        newestAt = d.lastBackupAt;
        newestDest = d;
      }
    });
    var newest = newestDest && newestDest.lastBackupConsistency ? newestDest.lastBackupConsistency : null;
    var footprints = newestDest && Array.isArray(newestDest.lastBackupFootprints) ? newestDest.lastBackupFootprints : [];
    if ((!newest || !newest.mode) && footprints.length === 0) return '<span class="sub">unknown</span>';
    var label = 'consistency unknown';
    var title = '';
    if (newest && newest.mode) {
      label = newest.mode === 'snapshot-adapter'
        ? 'snapshot-adapter:' + (newest.adapter || 'unknown')
        : newest.mode;
      if (newest.livePartitions > 0) label += ' (' + newest.livePartitions + ' live)';
      title = newest.snapshottedPartitions + ' snapshot partition(s), ' +
        newest.livePartitions + ' live partition(s)';
    }
    if (footprints.length > 0) {
      var kinds = [];
      footprints.forEach(function (f) {
        var k = f && f.kind ? f.kind : '?';
        if (kinds.indexOf(k) === -1) kinds.push(k);
      });
      label += ' &middot; DB: ' + kinds.join('/');
      var evidence = footprints.slice(0, 3).map(function (f) {
        return f && f.evidence ? (f.source ? f.source + ':' : '') + f.evidence : '?';
      }).join(', ');
      title += (title ? '; ' : '') + 'database footprints without hook/adapter: ' + evidence +
        (footprints.length > 3 ? ' (+' + (footprints.length - 3) + ' more)' : '');
    }
    var cls = 'warn';
    if (footprints.length === 0) {
      if (newest && (newest.mode === 'local-hooks' || newest.mode === 'snapshot-adapter')) cls = 'good';
      else if (newest && newest.mode === 'vss-writers') cls = 'sub';
    }
    return '<span class="' + cls + '" title="' + esc(title) + '">' + esc(label) + '</span>';
  }
  function chains(checkin) {
    var total = 0, broken = 0;
    checkin.destinations.forEach(function (d) { total += d.chainCount; broken += d.brokenChains; });
    if (total === 0) return '<span class="sub">no chains</span>';
    return broken > 0
      ? '<span class="bad">' + (total - broken) + '/' + total + '</span>'
      : (total - broken) + '/' + total;
  }
  function anomalies(checkin) {
    var crit = 0, warn = 0;
    checkin.destinations.forEach(function (d) { crit += d.criticalAnomalies; warn += d.warningAnomalies; });
    if (crit + warn === 0) return '<span class="good">none</span>';
    var out = [];
    if (crit > 0) out.push('<span class="bad">' + crit + ' critical</span>');
    if (warn > 0) out.push('<span class="warn">' + warn + ' warning</span>');
    return out.join(', ');
  }
  function drills(checkin) {
    var total = 0, failed = 0, lastOk = null, lastAt = null;
    checkin.destinations.forEach(function (d) {
      total += d.drillTotal; failed += d.drillFailed;
      if (d.drillLastAt != null && (lastAt === null || d.drillLastAt > lastAt)) {
        lastAt = d.drillLastAt; lastOk = d.drillLastOk;
      }
    });
    if (total === 0) return '<span class="sub">never drilled</span>';
    if (lastOk === false) return '<span class="bad">last drill failed</span>';
    return '<span class="good">' + (total - failed) + '/' + total + ' passed</span>';
  }
  function media(checkin) {
    if (!checkin.media || checkin.media.length === 0) return '<span class="sub">n/a</span>';
    var bad = 0;
    checkin.media.forEach(function (m) { if (m.healthy === false && m.measured) bad++; });
    if (bad > 0) return '<span class="bad">' + bad + ' of ' + checkin.media.length + ' disks</span>';
    return checkin.media.length + ' disk(s) ok';
  }
  function policies(checkin) {
    if (!checkin.policies || checkin.policies.length === 0) return '&mdash;';
    var ok = 0, failed = 0;
    checkin.policies.forEach(function (p) {
      if (p.status === 'applied' || p.status === 'unchanged') ok++;
      else if (p.status === 'invalid' || p.status === 'failed') failed++;
    });
    if (failed > 0) return '<span class="bad">' + failed + ' failed</span> ' + ok + '/' + checkin.policies.length;
    return ok + '/' + checkin.policies.length + ' ok';
  }
  function groupsOf(machine) {
    if (machine.groups && machine.groups.length) return machine.groups;
    if (machine.checkin && machine.checkin.groups) return machine.checkin.groups;
    return [];
  }
  function matchesFilters(machine) {
    if (state.status && machine.status !== state.status) return false;
    var groups = groupsOf(machine);
    if (state.group) {
      var wanted = state.group.toLowerCase();
      var found = false;
      for (var i = 0; i < groups.length; i++) {
        if (String(groups[i]).toLowerCase() === wanted) { found = true; break; }
      }
      if (!found) return false;
    }
    if (state.search) {
      var needle = state.search.toLowerCase();
      var hay = [machine.hostname, machine.machineId, groups.join(' ')].join(' ').toLowerCase();
      if (hay.indexOf(needle) === -1) return false;
    }
    return true;
  }
  function renderGroupOptions(data) {
    var select = document.getElementById('group');
    var groups = data.groupSummary ? Object.keys(data.groupSummary).sort(function (a, b) {
      return a.localeCompare(b);
    }) : [];
    if (state.group && groups.indexOf(state.group) === -1) {
      var lower = state.group.toLowerCase();
      var match = null;
      for (var i = 0; i < groups.length; i++) {
        if (groups[i].toLowerCase() === lower) { match = groups[i]; break; }
      }
      state.group = match || '';
    }
    select.innerHTML = '<option value="">All groups</option>' + groups.map(function (g) {
      return '<option value="' + esc(g) + '">' + esc(g) + '</option>';
    }).join('');
    select.value = state.group;
    var summary = document.getElementById('groupSummary');
    summary.innerHTML = groups.map(function (g) {
      var c = data.groupSummary[g] || { ok: 0, warning: 0, critical: 0, stale: 0 };
      return '<span class="chip" title="ok / warning / critical / stale"><b>' + esc(g) + '</b> ' +
        c.ok + ' / ' + c.warning + ' / ' + c.critical + ' / ' + c.stale + '</span>';
    }).join('');
  }
  function render() {
    var data = state.data;
    if (!data) return;
    var chips = { ok: 0, warning: 0, critical: 0, stale: 0 };
    data.machines.forEach(function (m) { chips[m.status]++; });
    document.getElementById('chips').innerHTML =
      '<span class="chip ok"><b>' + chips.ok + '</b> ok</span>' +
      '<span class="chip warning"><b>' + chips.warning + '</b> warning</span>' +
      '<span class="chip critical"><b>' + chips.critical + '</b> critical</span>' +
      '<span class="chip stale"><b>' + chips.stale + '</b> stale</span>';
    document.getElementById('meta').textContent =
      data.machineCount + ' machine(s), refreshed ' + new Date(data.generatedAt).toLocaleTimeString();

    var main = document.getElementById('main');
    if (data.machines.length === 0) {
      main.innerHTML = '<div class="empty">No check-ins yet. Run <code>fleet checkin</code> on a ' +
        'machine and point it at this server.</div>';
      document.getElementById('shown').textContent = '';
      document.getElementById('foot').textContent = '';
      return;
    }
    var visible = data.machines.filter(matchesFilters).sort(function (a, b) {
      var d = ORDER[a.status] - ORDER[b.status];
      return d !== 0 ? d : a.hostname.localeCompare(b.hostname);
    });
    document.getElementById('shown').textContent =
      'Showing ' + visible.length + ' of ' + data.machines.length + ' machine(s)';
    if (visible.length === 0) {
      main.innerHTML = '<div class="empty">No machines match the current filters.</div>';
    } else {
      var rows = visible.map(function (m) {
        var c = m.checkin;
        var machineGroups = groupsOf(m);
        var reasons = m.reasons.length
          ? '<div class="reasons' + (m.status === 'critical' ? ' critical' : '') + '">' +
            m.reasons.map(esc).join('<br>') + '</div>'
          : '';
        return '<tr>' +
          '<td><span class="dot ' + m.status + '"></span>' + esc(m.status) + '</td>' +
          '<td><div class="host">' + esc(m.hostname) + '</div>' +
          '<div class="sub">' + esc(m.machineId) + ' &middot; v' + esc(c.appVersion) + '</div>' + reasons + '</td>' +
          '<td>' + (machineGroups.length ? machineGroups.map(esc).join(', ') : '<span class="sub">&mdash;</span>') + '</td>' +
          '<td>' + age(m.receivedAt) + '</td>' +
          '<td>' + backupAge(c) + '</td>' +
          '<td>' + consistency(c) + '</td>' +
          '<td>' + chains(c) + '</td>' +
          '<td>' + anomalies(c) + '</td>' +
          '<td>' + drills(c) + '</td>' +
          '<td>' + media(c) + '</td>' +
          '<td>' + policies(c) + '</td>' +
          '</tr>';
      }).join('');
      main.innerHTML = '<table><thead><tr>' +
        '<th>Status</th><th>Machine</th><th>Groups</th><th>Last check-in</th><th>Last backup</th>' +
        '<th>Consistency</th><th>Chains</th><th>Anomalies</th><th>Drills</th><th>Media</th><th>Policies</th>' +
        '</tr></thead><tbody>' + rows + '</tbody></table>';
    }
    document.getElementById('foot').textContent =
      'Stale: no check-in for ' + data.staleDays + ' day(s)' +
      (data.backupStaleDays ? ' or no backup for ' + data.backupStaleDays + ' day(s)' : '') +
      '. Auto-refreshes every 60 s.';
  }
  function load() {
    fetch('/api/fleet')
      .then(function (r) { return r.json(); })
      .then(function (data) {
        state.data = data;
        renderGroupOptions(data);
        render();
      })
      .catch(function () {
        document.getElementById('main').innerHTML =
          '<div class="empty">Cannot reach /api/fleet &mdash; the server may be restarting.</div>';
      });
  }
  document.getElementById('search').addEventListener('input', function (e) {
    state.search = e.target.value || '';
    render();
  });
  document.getElementById('status').addEventListener('change', function (e) {
    state.status = e.target.value || '';
    render();
  });
  document.getElementById('group').addEventListener('change', function (e) {
    state.group = e.target.value || '';
    render();
  });
  load();
  setInterval(load, 60000);
})();
</script>
</body>
</html>
`;
