// Token Radar dashboard: a static page, no framework, no network.
// Reads window.RADAR from ../data.js, written by main.ts from the same board.
// Views are hash-routed so each one has a stable address:
//   #/board            the ranked board (filters live in the query part)
//   #/detail/<slug>    one protocol: model breakdown + farm plan
//   #/live             protocols whose token already trades, at market value
//   #/model            the value model, its multiples, a worked example

(function () {
  'use strict';
  var D = window.RADAR;
  if (!D) { document.getElementById('view').innerHTML = '<p class="empty">No radar data loaded.</p>'; return; }

  var view = document.getElementById('view');
  var controls = document.getElementById('controls');
  var qEl = document.getElementById('q');
  var catEl = document.getElementById('cat');
  var chainEl = document.getElementById('chain');
  var wlEl = document.getElementById('wl');
  var sortEl = document.getElementById('sort');
  var countEl = document.getElementById('count');

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmtUsd(n) {
    if (n == null) return '—';
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(0) + 'K';
    return '$' + n;
  }
  function fmtPct(n) {
    if (n == null) return '—';
    var cls = n >= 0 ? 'up' : 'down';
    return '<span class="' + cls + '">' + (n >= 0 ? '+' : '') + n.toFixed(1) + '%</span>';
  }
  function fmtAge(d) {
    if (d == null) return 'unknown';
    if (d < 30) return d + 'd';
    if (d < 365) return Math.round(d / 30) + 'mo';
    return (d / 365).toFixed(1) + 'y';
  }
  function chainsOf(r) { return (r.chains || []).join(', ') || '—'; }

  // ---- state from the hash -------------------------------------------------
  function parseHash() {
    var raw = (location.hash || '#/board').slice(1);
    var parts = raw.split('?');
    var path = parts[0].split('/').filter(Boolean);
    var q = {};
    (parts[1] || '').split('&').forEach(function (kv) {
      var p = kv.split('=');
      if (p[0]) q[decodeURIComponent(p[0])] = decodeURIComponent(p[1] || '');
    });
    return { tab: path[0] || 'board', slug: path[1] || null, q: q };
  }
  function writeHash(tab, f) {
    var s = '#/' + tab;
    var kv = [];
    ['cat', 'chain', 'q', 'sort'].forEach(function (k) { if (f[k]) kv.push(k + '=' + encodeURIComponent(f[k])); });
    if (f.wl) kv.push('wl=1');
    if (kv.length) s += '?' + kv.join('&');
    if (location.hash !== s) history.replaceState(null, '', s);
  }
  function readFilters(st) {
    return {
      q: (st.q.q || '').toLowerCase(),
      cat: st.q.cat || '',
      chain: st.q.chain || '',
      wl: st.q.wl === '1',
      sort: st.q.sort || 'rank',
    };
  }

  // ---- meta + filter options ----------------------------------------------
  var top = D.rows[0];
  document.getElementById('meta').innerHTML =
    '<b><i>Snapshot</i>' + esc(D.as_of) + '</b>' +
    '<b><i>Board rows</i>' + D.board_size + ' pre-token</b>' +
    '<b><i>Watchlist</i>' + D.watchlist_size + ' at $50M+</b>' +
    '<b><i>Top implied value</i>' + (top ? fmtUsd(top.implied_value_usd) : '—') + '</b>';

  var cats = {};
  var chains = {};
  D.rows.forEach(function (r) {
    if (r.category) cats[r.category] = 1;
    (r.chains || []).forEach(function (c) { chains[c] = 1; });
  });
  Object.keys(cats).sort().forEach(function (c) {
    catEl.insertAdjacentHTML('beforeend', '<option>' + esc(c) + '</option>');
  });
  Object.keys(chains).sort().forEach(function (c) {
    chainEl.insertAdjacentHTML('beforeend', '<option>' + esc(c) + '</option>');
  });

  // ---- board ---------------------------------------------------------------
  function filteredRows(f) {
    var rows = D.rows.filter(function (r) {
      if (f.wl && D.watchlist && !isWatch(r)) return false;
      if (f.cat && r.category !== f.cat) return false;
      if (f.chain && (r.chains || []).indexOf(f.chain) < 0) return false;
      if (f.q && (r.name + ' ' + r.slug).toLowerCase().indexOf(f.q) < 0) return false;
      return true;
    });
    var by = {
      rank: function (a, b) { return a.rank - b.rank; },
      tvl: function (a, b) { return b.tvl_usd - a.tvl_usd; },
      growth: function (a, b) { return (b.change_7d == null ? -1e9 : b.change_7d) - (a.change_7d == null ? -1e9 : a.change_7d); },
      age: function (a, b) { return (b.age_days == null ? -1 : b.age_days) - (a.age_days == null ? -1 : a.age_days); },
      value: function (a, b) { return b.implied_value_usd - a.implied_value_usd; },
    }[f.sort] || byRank;
    function byRank(a, b) { return a.rank - b.rank; }
    return rows.slice().sort(by[f.sort] ? f.sort === 'rank' ? byRank : by[f.sort] : byRank);
  }
  // The watchlist slugs are not in data.js rows; the board marks them by rank source:
  // rows built from the watchlist carry no flag, so watchlist-only uses the board's
  // own watchlist set, injected by main.ts as window.RADAR.watchlist.
  function isWatch(r) { return (D.watchlist || []).indexOf(r.slug) >= 0; }

  function boardHtml(rows, f) {
    var max = rows.length ? rows[0].implied_value_usd : 1;
    var h = '<table><thead><tr><th>#</th><th>Protocol</th><th class="num">TVL</th><th class="num">7-day</th><th class="num">Age</th><th class="num">Implied value</th></tr></thead><tbody>';
    rows.forEach(function (r) {
      var pct = Math.max(4, Math.round((r.implied_value_usd / max) * 100));
      h += '<tr data-slug="' + esc(r.slug) + '"' + (r.rank <= 3 ? ' class="top3"' : '') + '>' +
        '<td><span class="rank">' + r.rank + '</span></td>' +
        '<td><div class="name">' + esc(r.name) + (isWatch(r) ? ' <span class="pill">watchlist</span>' : '') + '</div>' +
        '<div class="sub">' + esc(r.slug) + ' · ' + esc(r.category || 'Uncategorised') + ' · ' + esc(chainsOf(r)) + '</div></td>' +
        '<td class="num">' + fmtUsd(r.tvl_usd) + '</td>' +
        '<td class="num">' + fmtPct(r.change_7d) + '</td>' +
        '<td class="num">' + fmtAge(r.age_days) + '</td>' +
        '<td class="num"><b>' + fmtUsd(r.implied_value_usd) + '</b><div class="vbar"><i style="width:' + pct + '%"></i></div></td></tr>';
    });
    h += '</tbody></table>';
    if (!rows.length) h = '<p class="empty">No protocols match these filters.</p>';
    return h;
  }

  function liveHtml() {
    var h = '<div class="callout"><b>Already trading.</b> These protocols record a token, so the radar shows the market\u2019s own value — market cap and the market-cap/TVL ratio the model learns its category multiples from — and never mixes them into the ranked board.</div>';
    h += '<table><thead><tr><th>Protocol</th><th class="num">TVL</th><th class="num">Market cap</th><th class="num">Mcap / TVL</th><th class="num">7-day</th></tr></thead><tbody>';
    D.live.forEach(function (r) {
      var ratio = r.tvl_usd > 0 && r.mcap_usd != null ? (r.mcap_usd / r.tvl_usd).toFixed(2) + '×' : '—';
      h += '<tr><td><div class="name">' + esc(r.name) + '</div><div class="sub">' + esc(r.slug) + ' · ' + esc(r.category || 'Uncategorised') + ' · ' + esc(chainsOf(r)) + '</div></td>' +
        '<td class="num">' + fmtUsd(r.tvl_usd) + '</td><td class="num">' + fmtUsd(r.mcap_usd) + '</td>' +
        '<td class="num">' + ratio + '</td><td class="num">' + fmtPct(r.change_7d) + '</td></tr>';
    });
    return h + '</tbody></table>';
  }

  function modelHtml() {
    var m = D.model;
    var mults = Object.keys(D.category_multiples || {}).sort(function (a, b) { return D.category_multiples[b] - D.category_multiples[a]; });
    var r1 = D.rows[0];
    var base = r1 ? Math.round(r1.tvl_usd * r1.category_multiple) : 0;
    var h = '<div class="modelbox"><h3>How the radar prices a token that does not exist yet</h3>' +
      '<p>Implied value = TVL × category multiple × growth × age × chains. Every factor comes from the snapshot itself; no protocol name is ever special-cased.</p>' +
      '<p><code>multiple</code> — median market-cap/TVL of live-token protocols in the same category, shrunk toward the global median ' + D.global_multiple.toFixed(2) + '× by n/(n+' + m.shrink_k + '), clamped ' + m.multiple_floor + '–' + m.multiple_cap + '×.</p>' +
      '<p><code>growth</code> — 7-day TVL change clamped ' + m.growth_floor + '% to +' + m.growth_cap + '%; rises count at ×' + m.growth_up_weight + ', falls at ×' + m.growth_down_weight + ', multiplier clamped ' + m.growth_mult_floor + '–' + m.growth_mult_cap + '.</p>' +
      '<p><code>age</code> — a launch-window hump: ' + m.age_new_factor + ' for a new listing, 1.00 at ' + m.age_peak_days + ' days, easing to ' + m.age_old_factor + ' past ' + (m.age_peak_days + m.age_decay_days) + ' days; unknown age scores ' + m.unknown_age_factor + '.</p>' +
      '<p><code>chains</code> — 1 + ' + m.chain_step + ' per chain, up to ' + m.chain_max + ' chains.</p></div>';
    if (r1) {
      h += '<div class="modelbox"><h3>Worked example — rank 1: ' + esc(r1.name) + '</h3>' +
        '<p>' + fmtUsd(r1.tvl_usd) + ' TVL × ' + r1.category_multiple.toFixed(2) + '× (' + esc(r1.category || 'Uncategorised') + ' multiple) = ' + fmtUsd(base) + ' base. ' +
        '× ' + r1.growth_multiplier.toFixed(2) + ' growth × ' + r1.age_multiplier.toFixed(2) + ' age × ' + r1.chain_multiplier.toFixed(2) + ' chains ≈ <b>' + fmtUsd(r1.implied_value_usd) + '</b> implied value.</p></div>';
    }
    h += '<div class="modelbox"><h3>Category multiples derived from this snapshot</h3><table><thead><tr><th>Category</th><th class="num">Multiple</th></tr></thead><tbody>';
    mults.forEach(function (c) {
      h += '<tr><td>' + esc(c) + '</td><td class="num">' + D.category_multiples[c].toFixed(3) + '×</td></tr>';
    });
    return h + '</tbody></table><p class="sub">Categories with no live-token protocol fall back to the global median ' + D.global_multiple.toFixed(2) + '×.</p></div>';
  }

  function detailHtml(slug) {
    var r = null;
    D.rows.forEach(function (x) { if (x.slug === slug) r = x; });
    if (!r) return '<p class="empty">No protocol on the board has that slug.</p><p><a href="#/board">Back to the board</a></p>';
    var base = Math.round(r.tvl_usd * r.category_multiple);
    var afterGrowth = Math.round(base * r.growth_multiplier);
    var afterAge = Math.round(afterGrowth * r.age_multiplier);
    function frow(label, mult, val, note) {
      var w = Math.max(2, Math.min(100, Math.round(mult * 100)));
      return '<div class="frow"><span>' + label + '</span><span class="fbar"><i style="width:' + w + '%"></i></span><b>' + val + '</b></div>' +
        (note ? '<div class="sub" style="margin:-4px 0 6px">' + note + '</div>' : '');
    }
    var steps = (r.farm_steps || []).map(function (s) {
      var m = s.match(/^(.*?) Cost: (.*?)\. Time: (.*?)\.?$/);
      if (!m) return '<li>' + esc(s) + '</li>';
      return '<li>' + esc(m[1]) + '<div class="ct"><b>Cost:</b> ' + esc(m[2]) + ' &nbsp;·&nbsp; <b>Time:</b> ' + esc(m[3]) + '</div></li>';
    }).join('');
    var prev = r.rank > 1 ? D.rows[r.rank - 2] : null;
    var next = r.rank < D.rows.length ? D.rows[r.rank] : null;
    return '<div class="detail"><h2>#' + r.rank + ' — ' + esc(r.name) + '</h2>' +
      '<div class="sub">' + esc(r.slug) + ' · ' + esc(r.category || 'Uncategorised') + ' · ' + esc(chainsOf(r)) + (isWatch(r) ? ' · <span class="pill">watchlist</span>' : '') + '</div>' +
      '<div class="grid">' +
      '<div class="stat"><i>Implied value</i><b>' + fmtUsd(r.implied_value_usd) + '</b></div>' +
      '<div class="stat"><i>TVL</i><b>' + fmtUsd(r.tvl_usd) + '</b></div>' +
      '<div class="stat"><i>7-day change</i><b>' + fmtPct(r.change_7d) + '</b></div>' +
      '<div class="stat"><i>Age, no token</i><b>' + fmtAge(r.age_days) + '</b></div></div>' +
      '<h3>Why this rank — the model, factor by factor</h3><div class="factors">' +
      frow('TVL × category multiple (' + r.category_multiple.toFixed(2) + '×)', r.category_multiple / 0.6, fmtUsd(base), 'Base value from ' + esc(r.category || 'Uncategorised') + ' live-token medians in this snapshot.') +
      frow('Growth ×' + r.growth_multiplier.toFixed(2), r.growth_multiplier / 1.3, fmtUsd(afterGrowth), '7-day TVL change ' + (r.change_7d == null ? 'unreported' : r.change_7d.toFixed(1) + '%') + '.') +
      frow('Age ×' + r.age_multiplier.toFixed(2), r.age_multiplier, fmtUsd(afterAge), 'Listed ' + (r.listed_at ? esc(r.listed_at) : 'date unknown') + '; the launch window peaks around 540 days.') +
      frow('Chains ×' + r.chain_multiplier.toFixed(2), r.chain_multiplier / 1.1, fmtUsd(r.implied_value_usd), (r.chains || []).length + ' chain' + ((r.chains || []).length === 1 ? '' : 's') + ' listed.') +
      '</div>' +
      '<h3>Farm plan — 8 steps</h3><ol class="steps">' + steps + '</ol>' +
      '<div class="navline"><span>' + (prev ? '<button data-go="#/detail/' + esc(prev.slug) + '">← #' + prev.rank + ' ' + esc(prev.name) + '</button>' : '') + '</span>' +
      '<span><button data-go="#/board">Back to board</button> ' + (next ? '<button data-go="#/detail/' + esc(next.slug) + '">#' + next.rank + ' ' + esc(next.name) + ' →</button>' : '') + '</span></div></div>';
  }

  // ---- render ---------------------------------------------------------------
  function render() {
    var st = parseHash();
    var tab = st.tab === 'live' || st.tab === 'model' || st.tab === 'detail' ? st.tab : 'board';
    document.querySelectorAll('#tabs button').forEach(function (b) {
      b.classList.toggle('on', (tab === 'detail' ? 'board' : tab) === b.getAttribute('data-tab'));
    });
    controls.style.display = tab === 'board' ? '' : 'none';
    var f = readFilters(st);
    qEl.value = f.q; catEl.value = f.cat; chainEl.value = f.chain; wlEl.checked = f.wl; sortEl.value = f.sort;
    if (tab === 'board') {
      var rows = filteredRows(f);
      countEl.textContent = 'Showing ' + rows.length + ' of ' + D.rows.length + ' ranked protocols';
      view.innerHTML = boardHtml(rows, f);
    } else if (tab === 'live') {
      countEl.textContent = '';
      view.innerHTML = liveHtml();
    } else if (tab === 'model') {
      countEl.textContent = '';
      view.innerHTML = modelHtml();
    } else {
      countEl.textContent = '';
      view.innerHTML = detailHtml(st.slug);
    }
  }

  // ---- events ---------------------------------------------------------------
  document.querySelectorAll('#tabs button').forEach(function (b) {
    b.addEventListener('click', function () { location.hash = '#/' + b.getAttribute('data-tab'); });
  });
  function sync() {
    var f = { q: qEl.value.trim(), cat: catEl.value, chain: chainEl.value, wl: wlEl.checked, sort: sortEl.value };
    writeHash('board', f);
    render();
  }
  [qEl, catEl, chainEl, wlEl, sortEl].forEach(function (el) {
    el.addEventListener(el.tagName === 'INPUT' ? 'input' : 'change', sync);
  });
  view.addEventListener('click', function (e) {
    var go = e.target.closest('[data-go]');
    if (go) { location.hash = go.getAttribute('data-go'); return; }
    var tr = e.target.closest('tr[data-slug]');
    if (tr) location.hash = '#/detail/' + tr.getAttribute('data-slug');
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && parseHash().tab === 'detail') location.hash = '#/board';
  });
  window.addEventListener('hashchange', render);
  render();
})();
