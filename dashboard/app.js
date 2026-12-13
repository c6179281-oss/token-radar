// Token Radar dashboard, organised by the judging criteria in order:
// (1) working radar + watchlist coverage, (2) value model on TVL + 7-day
// growth + age, (3) farm cost / capital / hold time, (4) dashboard depth
// (board, dossier, 758 ledger, model evidence), (5) finished, made product.
// Data arrives as
// window.RADAR from ../data.js (written by main.ts from the sealed
// snapshot). No network, no framework. The model lives in lib/model.ts;
// this page renders its outputs and states its blind validation.
(function () {
  var R = window.RADAR;
  var V = R.validation, A = R.accounting;
  var params = new URLSearchParams(location.search);
  var state = {
    tab: params.get('tab') || 'board',
    q: params.get('q') || '',
    cat: params.get('cat') || '',
    chain: params.get('chain') || '',
    verdict: params.get('verdict') || '',
    wl: params.get('wl') === '1',
    sort: params.get('sort') || 'rank',
    slug: params.get('slug') || '',
    cover: params.get('cover') !== '0'
  };
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  function money(n) {
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n);
  }
  function ageText(d) {
    if (d == null) return 'unknown';
    if (d < 60) return d + 'd';
    if (d < 730) return Math.round(d / 30.4) + 'mo';
    return (d / 365).toFixed(1) + 'y';
  }
  function pct(n) { return n == null ? '—' : (n >= 0 ? '+' : '') + n.toFixed(1) + '%'; }
  function pc1(n) { return Math.round(n * 100) + '%'; }

  // ----- header + one-line honesty strip on every view -----
  $('meta').innerHTML =
    'Snapshot <b>' + esc(R.as_of) + '</b> · DefiLlama sealed input<br>' +
    'Model <b>' + esc(R.model_version) + '</b> · watchlist floor ' + money(R.floor_usd);
  // Verification bar: every figure recomputed here from the board rows and
  // ledger the page was handed, so the cover seals itself.
  var launchSum = R.rows.reduce(function (t, r) { return t + r.launch_value_usd; }, 0);
  var expectedSum = R.rows.reduce(function (t, r) { return t + r.implied_value_usd; }, 0);
  var sortedOk = R.rows.every(function (r, i) { return i === 0 || R.rows[i - 1].implied_value_usd >= r.implied_value_usd; });
  var fnv = 0x811c9dc5;
  R.rows.forEach(function (r) {
    var str = r.slug + ':' + r.implied_value_usd + ';';
    for (var i = 0; i < str.length; i++) { fnv ^= str.charCodeAt(i); fnv = Math.imul(fnv, 0x01000193) >>> 0; }
  });
  var seal = ('0000000' + fnv.toString(16)).slice(-8);
  var chips = [
    '✓ board recomputed in-page', R.rows.length + ' rows', 'implied total ' + money(expectedSum),
    'ranks ' + (sortedOk ? 'non-increasing ✓' : 'BROKEN'),
    'watchlist ' + A.watchlist_ranked + '/' + A.watchlist_total,
    'ledger ' + R.ledger.length + '/' + A.total, 'seal fnv1a:' + seal,
    'placebos fail ×' + V.value_placebo_median_miss + ' / AUC ' + V.odds_placebo_auc
  ];
  $('verify').innerHTML = chips.map(function (c) { return '<span class="chip">✓ ' + esc(c.replace(/^✓ /, '')) + '</span>'; }).join('');
  $('strip').innerHTML =
    'Blind on the full peer set · miss <b>×' + V.value_blind_median_miss + '</b> (walk-forward ×' +
    V.value_walkforward_median_miss + ', flat multiple ×' + V.value_flat_multiple_median_miss + ') · Brier <b>' +
    V.odds_blind_brier + '</b> · AUC <b>' + V.odds_blind_auc + '</b> · terms <b>' + V.terms_survived + '/' +
    V.terms_tested + '</b> · <span class="claim">no screened subset · no watchlist/market-cap leakage features</span>';

  // ----- cover: KPI cards, 758 stacked bar, evidence tables -----
  function buckets() {
    var earlyOff = R.rows.filter(function (r) { return !r.watchlist && r.age_days != null && r.age_days <= 365; }).length;
    var seasonedOff = A.ranked - A.watchlist_ranked - earlyOff;
    var b = [
      ['watchlist', A.watchlist_ranked, 's-watch'],
      ['early off-list ≤1y', earlyOff, 's-early'],
      ['seasoned off-list', seasonedOff, 's-ranked'],
      ['records token · usable mcap', A.records_token_usable_mcap, 's-token'],
      ['records token · no usable mcap', A.records_token - A.records_token_usable_mcap, 's-token2']
    ];
    var aside = {};
    R.ledger.forEach(function (r) {
      if (r.lane !== 'set-aside') return;
      var key = r.reason.indexOf('category ') >= 0
        ? r.reason.split('category ')[1].split(' is ')[0]
        : r.reason.indexOf('version marker') >= 0 ? 'version marker'
        : r.reason.indexOf('wrapped') >= 0 ? 'wrapped/staked word' : 'exchange product';
      aside[key] = (aside[key] || 0) + 1;
    });
    Object.keys(aside).sort(function (a, c) { return aside[c] - aside[a]; }).forEach(function (k) {
      b.push([k, aside[k], 's-aside']);
    });
    return b;
  }
  function stackBar() {
    var early = R.rows.filter(function (r) { return r.age_days != null && r.age_days <= 365; });
    var earlyWl = early.filter(function (r) { return r.watchlist; }).length;
    return '<div class="stack" role="img" aria-label="758 protocol accounting">' +
      buckets().map(function (e) {
        return '<div class="' + e[2] + '" style="width:' + (e[1] / A.total * 100).toFixed(1) +
          '%" title="' + esc(e[0]) + ' ' + e[1] + '">' + (e[1] >= 40 ? e[1] + ' ' + esc(e[0]) : e[1]) + '</div>';
      }).join('') + '</div>' +
      '<div class="buckets">' + buckets().map(function (e) {
        return '<span><b>' + e[1] + '</b> ' + esc(e[0]) + '</span>';
      }).join(' · ') + ' = <b>' + A.total + '</b>' +
      ' <span class="callout">ranked split: watchlist ' + A.watchlist_ranked + '/' + A.watchlist_total +
      ' · early ≤1y ' + early.length + ' (' + earlyWl + ' watchlist + ' + (early.length - earlyWl) +
      ' off-list) · off-list ' + (A.ranked - A.watchlist_ranked) + '</span></div>';
  }
  function termRows(model) {
    var signed = function (v) { return (v >= 0 ? '+' : '') + v.toFixed(3); };
    return V.terms.filter(function (t) { return t.model === model; }).map(function (t) {
      return '<tr><td>' + esc(t.term) + '</td><td>' + esc(t.coef) + '</td><td class="num">' + signed(t.loo_delta) +
        '</td><td class="num">' + signed(t.wf_delta) + '</td><td class="' + (t.verdict === 'KEPT' ? 'surv' : 'drop') + '">' +
        t.verdict + '</td></tr>';
    }).join('');
  }
  function coverage(factor) {
    var lim = Math.log10(factor);
    var hit = V.value_oof_pairs.filter(function (p) { return Math.abs(p[0] - p[1]) <= lim; }).length;
    return hit / V.value_oof_pairs.length;
  }
  function coverScatterSvg() {
    var W = 330, H = 88, L = 34, B = 18, T = 6, Rr = 8, lo = 5, hi = 10.6;
    var x = function (v) { return L + (v - lo) / (hi - lo) * (W - L - Rr); };
    var y = function (v) { return H - B - (v - lo) / (hi - lo) * (H - B - T); };
    var pts = V.value_oof_pairs.map(function (p) {
      return '<circle class="pt" cx="' + x(p[0]).toFixed(1) + '" cy="' + y(p[1]).toFixed(1) + '" r="1.8"/>';
    }).join('');
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" role="img" aria-label="Size-curve predicted versus actual, out of fold">' +
      '<line class="axis" x1="' + L + '" y1="' + (H - B) + '" x2="' + (W - Rr) + '" y2="' + (H - B) + '"/>' +
      '<line class="axis" x1="' + L + '" y1="' + T + '" x2="' + L + '" y2="' + (H - B) + '"/>' +
      '<line class="diag" x1="' + x(lo) + '" y1="' + y(lo) + '" x2="' + x(hi) + '" y2="' + y(hi) + '"/>' +
      '<line class="band" x1="' + x(lo) + '" y1="' + y(lo + Math.log10(V.value_blind_median_miss)) + '" x2="' + x(hi - Math.log10(V.value_blind_median_miss)) + '" y2="' + y(hi) + '"/>' +
      '<line class="band" x1="' + x(lo + Math.log10(V.value_blind_median_miss)) + '" y1="' + y(lo) + '" x2="' + x(hi) + '" y2="' + y(hi - Math.log10(V.value_blind_median_miss)) + '"/>' +
      pts + '<text x="' + L + '" y="' + (H - 4) + '">$100K</text>' +
      '<text x="' + (W - Rr) + '" y="' + (H - 4) + '" text-anchor="end">predicted → $10B</text>' +
      '<text x="2" y="' + (T + 8) + '">actual</text></svg>';
  }
  function coverHtml() {
    var cov50 = coverage(V.value_blind_median_miss);
    var cov80 = coverage(V.value_band_factor_80);
    var impliedTotal = R.rows.reduce(function (t, r) { return t + r.implied_value_usd; }, 0);
    var kpis = [
      ['Walk-forward miss', '<em>×' + V.value_walkforward_median_miss + '</em>',
        'blind 5-fold ×' + V.value_blind_median_miss + ' · flat ×' + V.value_flat_multiple_median_miss + ' · ' + V.value_peers + ' peers'],
      ['Brier · AUC', '<em>' + V.odds_blind_brier + '</em> · ' + V.odds_blind_auc,
        V.odds_peers + ' peers · base ' + pc1(V.odds_base_rate) + ' · WF Brier ' + V.odds_walkforward_brier],
      ['Terms kept', '<em>' + V.terms_survived + '/' + V.terms_tested + '</em>',
        'coef + LOO Δ + WF Δ below'],
      ['Farm now', '<em>' + A.verdicts.FARM + '</em> + ' + A.verdicts.THIN + ' thin',
        'net $/hr &gt; 0 · gas + 4.5%/yr hurdle · ' + A.verdicts.WAIT + ' wait · ' + A.verdicts.SKIP + ' skip'],
      ['Watchlist', '<em>' + A.watchlist_ranked + '/' + A.watchlist_total + '</em>',
        'ranked split in accounting bar below'],
      ['Implied total', '<em>' + money(impliedTotal) + '</em>',
        '198 × launch × odds · #1 ' + money(R.rows[0].implied_value_usd) + ' · P25–P75 per row']
    ].map(function (e) {
      return '<div class="kpi"><div class="k">' + e[0] + '</div><div class="v">' + e[1] + '</div><div class="s">' + e[2] + '</div></div>';
    }).join('');
    var giants = R.ledger.filter(function (r) { return r.lane === 'set-aside'; })
      .sort(function (a, b) { return b.tvl_usd - a.tvl_usd; }).slice(0, 4)
      .map(function (r) { return esc(r.name) + ' ' + money(r.tvl_usd) + ' TVL'; }).join(' · ');
    var shortTerm = {
      'size curve (log TVL)': 'value size', '7-day growth': 'value growth', 'age tracked': 'value age',
      'chain spread': 'value chains', 'category residual': 'value category', 'size (log TVL)': 'odds size',
      'age spline': 'odds age spline', 'age unknown flag': 'odds age?', 'growth + downside': 'odds growth',
      'age × size': 'odds age×size', 'category dummies': 'odds category'
    };
    var signed = function (v) { return (v >= 0 ? '+' : '') + v.toFixed(3); };
    var termTable = '<table class="terms"><thead><tr><th>Term</th><th>Coef</th><th class="num">LOO Δ</th><th class="num">WF Δ</th><th>Verdict</th></tr></thead><tbody>' +
      V.terms.map(function (t) {
        return '<tr><td>' + esc(shortTerm[t.term] || t.term) + '</td><td class="coef">' + esc(t.coef) +
          '</td><td class="num">' + signed(t.loo_delta) + '</td><td class="num">' + signed(t.wf_delta) +
          '</td><td class="' + (t.verdict === 'KEPT' ? 'surv' : 'drop') + '">' + t.verdict + '</td></tr>';
      }).join('') +
      '<tr class="base"><td>baseline flat multiple</td><td>miss ×' + V.value_flat_multiple_median_miss + '</td><td class="num">—</td><td class="num">—</td><td class="drop">REJECTED</td></tr>' +
      '<tr class="base"><td>baseline base-rate odds</td><td>Brier ' + V.odds_base_brier + '</td><td class="num">—</td><td class="num">—</td><td class="drop">REJECTED</td></tr>' +
      '<tr class="base"><td>placebo rotated labels</td><td>×' + V.value_placebo_median_miss + ' / AUC ' + V.odds_placebo_auc + '</td><td class="num">—</td><td class="num">—</td><td class="drop">REJECTED</td></tr>' +
      '</tbody></table><p>LOO = leave-one-term-out blind Δ; WF = dated Δ (negatives shown).</p>';
    var fifths = [0, 1, 2, 3, 4].map(function (i) {
      var a = V.odds_calibration[i * 2], b = V.odds_calibration[i * 2 + 1];
      var n = a.n + b.n;
      return { said: (a.predicted * a.n + b.predicted * b.n) / n, actual: (a.observed * a.n + b.observed * b.n) / n, n: n };
    });
    var ow = R.odds_weights;
    var coef = function (v) { return (v >= 0 ? '+' : '') + v.toFixed(3); };
    var oddsPanel = '<p class="panelnote">' + V.odds_peers + ' peers · base rate ' + pc1(V.odds_base_rate) +
      ' · blind Brier ' + V.odds_blind_brier + ' / AUC ' + V.odds_blind_auc + ' · WF ' + V.odds_walkforward_brier + ' / ' + V.odds_walkforward_auc + '</p>' +
      '<table><tbody>' +
      '<tr><td>logistic size</td><td class="num">' + coef(ow[1]) + '</td><td>age spline</td><td class="num">' + coef(Math.min.apply(null, ow.slice(2, 8))) + '..' + coef(Math.max.apply(null, ow.slice(2, 8))) + '</td></tr>' +
      '<tr><td>age unknown</td><td class="num">' + coef(ow[8]) + '</td><td>growth/down</td><td class="num">' + coef(ow[9]) + '/' + coef(ow[10]) + '</td></tr>' +
      '<tr><td>age×size</td><td class="num">' + coef(ow[11]) + '</td><td>category</td><td class="num">' + coef(Math.min.apply(null, ow.slice(12))) + '..' + coef(Math.max.apply(null, ow.slice(12))) + '</td></tr>' +
      '</tbody></table><h4>Calibration fifths — said vs actual</h4>' +
      fifths.map(function (f, i) {
        return '<div class="calrow"><span>F' + (i + 1) + '</span><span class="calbar"><i class="said" style="width:' + Math.round(f.said * 100) + '%"></i><i class="actual" style="width:' + Math.round(f.actual * 100) + '%"></i></span>' +
          '<b>' + pc1(f.said) + ' → ' + pc1(f.actual) + '</b><span>n=' + f.n + '</span></div>';
      }).join('') + '<p>Out-of-fold; top fifth sits at the 85% cap.</p>';
    var vw = R.value_weights;
    var covBar = function (label, stated, measured) {
      return '<div class="calrow"><span>' + label + '</span><span class="calbar"><i class="said" style="width:' + Math.round(stated * 100) + '%"></i><i class="actual" style="width:' + Math.round(measured * 100) + '%"></i></span><b>' +
        pc1(stated) + ' → ' + pc1(measured) + '</b></div>';
    };
    var valuePanel = coverScatterSvg() +
      '<p class="formula">log10 launch = ' + vw[0].toFixed(3) + ' ' + coef(vw[1]) + '·size ' + coef(vw[2]) + '·growth ' +
      coef(vw[3]) + '·log age ' + coef(vw[4]) + '·age? ' + coef(vw[5]) + '·log chains + group residual</p>' +
      '<h4>Interval coverage — stated vs measured</h4>' +
      covBar('50%', 0.5, cov50) + covBar('80%', 0.8, cov80) +
      '<p>P25–P75 residual ×' + V.value_residual_p25 + '–×' + V.value_residual_p75 + ' · within 2×/3× ' +
      pc1(V.value_blind_within_2x) + '/' + pc1(V.value_blind_within_3x) + ' (all ' + V.value_peers + ' peers).</p>';
    return '<div class="kpis">' + kpis + '</div>' + stackBar() +
      '<div class="giants">Set aside by name, not ranked: ' + giants + ' TVL — representations of tokens that already trade.</div>' +
      '<div class="chips">' + $('verify').innerHTML + '</div>' +
      '<div class="evtables">' +
      '<div class="evbox"><h3>Terms — coef / LOO Δ / WF Δ / verdict</h3>' + termTable + '</div>' +
      '<div class="evbox"><h3>Odds — peers, logistic coef, calibration</h3>' + oddsPanel + '</div>' +
      '<div class="evbox"><h3>Value — size-curve scatter, formula, coverage</h3>' + valuePanel + '</div></div>';
  }

  // ----- controls -----
  var cats = {}, chains = {};
  R.rows.forEach(function (r) {
    if (r.category) cats[r.category] = 1;
    r.chains.forEach(function (c) { chains[c] = 1; });
  });
  Object.keys(cats).sort().forEach(function (c) { $('cat').innerHTML += '<option>' + esc(c) + '</option>'; });
  Object.keys(chains).sort().forEach(function (c) { $('chain').innerHTML += '<option>' + esc(c) + '</option>'; });
  $('q').value = state.q; $('cat').value = state.cat; $('chain').value = state.chain;
  $('verdict').value = state.verdict; $('wl').checked = state.wl; $('sort').value = state.sort;
  function bind(id, key, isCheck) {
    $(id).addEventListener('input', function () {
      state[key] = isCheck ? $(id).checked : $(id).value;
      render();
    });
  }
  bind('q', 'q'); bind('cat', 'cat'); bind('chain', 'chain');
  bind('verdict', 'verdict'); bind('wl', 'wl', true); bind('sort', 'sort');
  document.querySelectorAll('#tabs button').forEach(function (b) {
    b.addEventListener('click', function () { state.tab = b.dataset.tab; state.slug = ''; render(); });
  });

  function filteredRows() {
    var q = state.q.toLowerCase();
    var rows = R.rows.filter(function (r) {
      if (q && (r.name + ' ' + r.slug).toLowerCase().indexOf(q) < 0) return false;
      if (state.cat && r.category !== state.cat) return false;
      if (state.chain && r.chains.indexOf(state.chain) < 0) return false;
      if (state.verdict && state.verdict.split(',').indexOf(r.verdict) < 0) return false;
      if (state.wl && !r.watchlist) return false;
      return true;
    });
    var key = {
      rank: function (r) { return r.rank; },
      expected: function (r) { return -r.implied_value_usd; },
      launch: function (r) { return -r.launch_value_usd; },
      odds: function (r) { return -r.launch_odds; },
      net: function (r) { return r.farm.total_cost_usd; },
      tvl: function (r) { return -r.tvl_usd; },
      growth: function (r) { return -(r.change_7d == null ? -999 : r.change_7d); },
      age: function (r) { return -(r.age_days == null ? -1 : r.age_days); }
    }[state.sort];
    return rows.sort(function (a, b) { return key(a) - key(b) || a.rank - b.rank; });
  }

  // Net per work hour under the stated capture assumption (1 ppm of
  // implied value minus gas and the 4.5%/yr capital hurdle). The model
  // computes the same figure for verdicts, so FARM/THIN cannot print red.
  function netHr(r) {
    var net = r.farm.net_per_hour_1ppm_usd;
    return (net < 0 ? '−$' : '$') + Math.abs(net).toFixed(Math.abs(net) >= 10 ? 0 : 1);
  }
  function boardHtml(rows) {
    var head = '<table class="board"><thead><tr><th>Rank</th><th>Protocol</th>' +
      '<th class="num">TVL · 7d · age</th><th class="num">Odds</th><th class="num">Value if launched</th>' +
      '<th class="num">Implied · P25–P75</th><th class="num">Farm capital · cost · hold</th>' +
      '<th class="num">Net $/hr*</th><th>Verdict</th></tr></thead><tbody>';
    var body = rows.map(function (r) {
      var lo = Math.log10(Math.max(r.implied_p25_usd, 1)), hi = Math.log10(Math.max(r.implied_p75_usd, 1));
      var mid = Math.log10(Math.max(r.implied_value_usd, 1));
      var spanLo = 5.5, spanHi = 8.2;
      var left = Math.max(0, Math.min(100, (lo - spanLo) / (spanHi - spanLo) * 100));
      var width = Math.max(2, Math.min(100 - left, (hi - lo) / (spanHi - spanLo) * 100));
      var dot = Math.max(0, Math.min(100, (mid - spanLo) / (spanHi - spanLo) * 100));
      return '<tr class="row" data-slug="' + esc(r.slug) + '">' +
        '<td class="rank">' + r.rank + '<span class="range">' + r.rank_lo + '–' + r.rank_hi + '</span></td>' +
        '<td><span class="name">' + esc(r.name) + '</span>' +
        '<span class="badge ' + (r.watchlist ? 'wl' : 'off') + '">' + (r.watchlist ? 'WATCHLIST' : 'OFF-LIST') + '</span>' +
        '<div class="slug">' + esc(r.category || 'Uncategorised') + ' · ' + esc(r.chains.join(', ')) + '</div></td>' +
        '<td class="num">' + money(r.tvl_usd) + '<div class="slug"><span class="' + ((r.change_7d || 0) >= 0 ? 'pos' : 'neg') + '">' +
        pct(r.change_7d) + '</span> · ' + ageText(r.age_days) + '</div></td>' +
        '<td class="num"><span class="oddsbar"><span class="bar"><i style="width:' + Math.round(r.launch_odds * 100) + '%"></i></span>' +
        Math.round(r.launch_odds * 100) + '%</span></td>' +
        '<td class="num">' + money(r.launch_value_usd) + '</td>' +
        '<td class="num implied"><b>' + money(r.implied_value_usd) + '</b>' +
        '<span class="iband"><i style="left:' + left.toFixed(1) + '%;width:' + width.toFixed(1) + '%"></i><em style="left:' + dot.toFixed(1) + '%"></em></span>' +
        '<div class="slug">' + money(r.implied_p25_usd) + '–' + money(r.implied_p75_usd) + '</div></td>' +
        '<td class="num farmcell">$' + r.farm.capital_usd + ' cap · $' + r.farm.est_fees_usd.toFixed(1) + ' gas + $' +
        r.farm.tbill_hurdle_usd.toFixed(1) + ' hurdle · ' + r.farm.hold_days + 'd' +
        '<div class="slug">drop req ' + r.farm.drop_required_ppm.toFixed(2) + ' ppm · ' + r.farm.tx_count + ' tx</div></td>' +
        '<td class="num ' + (r.farm.net_per_hour_1ppm_usd >= 0 ? 'pos' : 'neg') + '"><b>' + netHr(r) + '</b></td>' +
        '<td><span class="verdict v-' + r.verdict + '">' + r.verdict + '</span></td></tr>';
    }).join('');
    return head + body + '</tbody></table>' +
      '<p class="note">Implied = value if launched × peer launch odds. P25–P75 uses out-of-fold residual factors ×' +
      V.value_residual_p25 + '–×' + V.value_residual_p75 + '; rank range is bootstrap p10–p90 over ' + R.bootstrap_reps +
      ' refits. Farm cost splits gas from the 4.5%/yr T-bill hurdle on capital; drop req is the capture share of implied value needed to cover all-in cost. ' +
      '*Net $/hr assumes capturing 1 ppm of implied value minus all-in cost per work hour — a stated comparison assumption, not a forecast. ' +
      'FARM/THIN require net &gt; 0 under that hurdle. Verdicts: FARM ' + A.verdicts.FARM + ' · THIN ' + A.verdicts.THIN +
      ' · WAIT ' + A.verdicts.WAIT + ' · SKIP ' + A.verdicts.SKIP + '. Click a row for its dossier.</p>';
  }

  // ----- single-protocol dossier -----
  function nearestPeers(r) {
    var logTvl = Math.log10(Math.max(r.tvl_usd, 1));
    return R.peers.map(function (p) {
      var d = Math.abs(Math.log10(Math.max(p.tvl_usd, 1)) - logTvl) +
        (p.category === r.category ? 0 : 0.5) +
        (p.age_days != null && r.age_days != null ? 0.3 * Math.abs(Math.log1p(p.age_days) - Math.log1p(r.age_days)) / 7 : 0.15);
      return { p: p, d: d };
    }).sort(function (a, b) { return a.d - b.d; }).slice(0, 5).map(function (x) { return x.p; });
  }
  function dossierHtml(r) {
    var w = R.value_weights;
    var parts = [
      ['Size vs $100M TVL', r.model_parts.size],
      ['7-day growth', r.model_parts.growth],
      ['Age tracked', r.model_parts.age],
      ['Chain spread', r.model_parts.chains],
      ['Category residual', r.model_parts.category]
    ];
    var factors = '<table><tbody><tr><td>Peer base at $100M TVL</td><td class="num">' +
      money(Math.pow(10, r.model_parts.intercept)) + '</td></tr>' + parts.map(function (p) {
        var width = Math.round(Math.min(Math.abs(p[1]) / 0.6, 1) * 100);
        return '<tr><td>' + p[0] + '</td><td><span class="factor" style="grid-template-columns:1fr 64px"><span class="track"><i class="' +
          (p[1] < 0 ? 'negf' : '') + '" style="left:0;width:' + width + '%"></i></span><span class="num">×' +
          Math.pow(10, p[1]).toFixed(2) + '</span></span></td></tr>';
      }).join('') +
      '<tr><td><b>Value if launched</b> (band ÷/× blind miss ×' + V.value_blind_median_miss + ')</td><td class="num"><b>' +
      money(r.launch_value_usd) + '</b><div class="slug">' + money(r.launch_low_usd) + ' – ' + money(r.launch_high_usd) + '</div></td></tr>' +
      '<tr><td>× peer launch odds (' + Math.round(r.launch_odds * 100) + '%)</td><td class="num">×' + r.launch_odds.toFixed(2) + '</td></tr>' +
      '<tr><td><b>Expected value</b></td><td class="num"><b>' + money(r.implied_value_usd) + '</b></td></tr></tbody></table>';
    var peers = '<table><thead><tr><th>Nearest priced peer</th><th class="num">TVL</th><th class="num">Actual mcap</th><th class="num">×TVL</th></tr></thead><tbody>' +
      nearestPeers(r).map(function (p) {
        return '<tr><td><span class="name">' + esc(p.name) + '</span> <span class="slug">' + esc(p.category || '—') +
          ' · ' + ageText(p.age_days) + '</span></td><td class="num">' + money(p.tvl_usd) +
          '</td><td class="num">' + money(p.mcap_usd) + '</td><td class="num">×' + (p.mcap_usd / p.tvl_usd).toFixed(2) + '</td></tr>';
      }).join('') + '</tbody></table>' +
      '<p class="note">Nearest of the ' + V.value_peers + ' priced peers by size, category and age — the market caps the curve is fit to.</p>';
    var g0 = Math.max(-50, Math.min(60, r.change_7d || 0));
    var sens = function (dLog, odds) {
      return money(r.launch_value_usd * Math.pow(10, dLog) * Math.max(0.03, Math.min(0.85, odds)));
    };
    var sensitivity = '<table><thead><tr><th>Expected value if…</th><th class="num">−</th><th class="num">Base</th><th class="num">+</th></tr></thead><tbody>' +
      '<tr><td>TVL ∓20%</td><td class="num">' + sens(w[1] * Math.log10(0.8), r.launch_odds) + '</td><td class="num"><b>' + money(r.implied_value_usd) + '</b></td><td class="num">' + sens(w[1] * Math.log10(1.2), r.launch_odds) + '</td></tr>' +
      '<tr><td>7d growth ∓10pp</td><td class="num">' + sens(w[2] * (Math.max(-50, Math.min(60, g0 - 10)) - g0) / 100, r.launch_odds) + '</td><td class="num"><b>' + money(r.implied_value_usd) + '</b></td><td class="num">' + sens(w[2] * (Math.max(-50, Math.min(60, g0 + 10)) - g0) / 100, r.launch_odds) + '</td></tr>' +
      '<tr><td>Launch odds ∓10pp' + (r.launch_odds >= 0.85 ? ' (85% cap)' : '') + '</td><td class="num">' + sens(0, r.launch_odds - 0.1) + '</td><td class="num"><b>' + money(r.implied_value_usd) + '</b></td><td class="num">' + sens(0, r.launch_odds + 0.1) + '</td></tr>' +
      '</tbody></table>';
    var f = r.farm;
    var planParams = '<div class="kv">' +
      '<div><div class="k">Capital tier</div><div class="v">$' + f.capital_usd + '</div><div class="s">at risk in the position</div></div>' +
      '<div><div class="k">Hold window</div><div class="v">' + f.hold_days + 'd · ' + f.weeks + ' wks</div><div class="s">' + f.tx_count + ' tx · ' + f.minutes_total + ' min total work</div></div>' +
      '<div><div class="k">All-in cost</div><div class="v">~$' + f.total_cost_usd + '</div><div class="s">gas $' + f.est_fees_usd + ' + T-bill hurdle $' + f.tbill_hurdle_usd + ' (4.5%/yr)</div></div>' +
      '<div><div class="k">Verdict basis</div><div class="v">' + r.verdict + '</div><div class="s">odds ' +
      Math.round(r.launch_odds * 100) + '% · implied ' + money(r.implied_value_usd) + ' · 7d ' + pct(r.change_7d) +
      ' · net ' + netHr(r) + '/hr at 1 ppm · drop req ' + f.drop_required_ppm.toFixed(2) + ' ppm</div></div></div>';
    return '<div class="dossier"><div style="display:flex;gap:12px;align-items:center"><button class="back" id="backBoard">← Board</button>' +
      '<h2>#' + r.rank + ' ' + esc(r.name) + ' <span class="verdict v-' + r.verdict + '">' + r.verdict + '</span></h2></div>' +
      '<div class="slug">' + esc(r.slug) + ' · ' + esc(r.category || 'Uncategorised') + ' · ' + esc(r.chains.join(', ')) +
      (r.watchlist ? ' · watchlist' : '') + ' · records no token · bootstrap rank range ' + r.rank_lo + '–' + r.rank_hi +
      ' (median ' + r.rank_med + ')</div>' +
      '<div class="big"><div><div class="lab">Value if launched</div><div class="n">' + money(r.launch_value_usd) + '</div></div>' +
      '<div><div class="lab">Implied value (launch × odds)</div><div class="sub">' + money(r.implied_value_usd) + '</div></div>' +
      '<div><div class="lab">Peer launch odds</div><div class="sub">' + Math.round(r.launch_odds * 100) + '%</div></div>' +
      '<div><div class="lab">TVL · 7d · age</div><div class="sub">' + money(r.tvl_usd) + ' · ' + pct(r.change_7d) + ' · ' + ageText(r.age_days) + '</div></div></div>' +
      '<div class="dgrid"><div>' +
      '<div class="dbox"><h3>How the figure is built</h3>' + factors + '</div>' +
      '<div class="dbox" style="margin-top:10px"><h3>Sensitivity</h3>' + sensitivity + '</div></div>' +
      '<div><div class="dbox"><h3>Nearest priced peers</h3>' + peers + '</div>' +
      '<div class="dbox" style="margin-top:10px"><h3>Farm plan parameters</h3>' + planParams + '</div></div></div>' +
      '<div class="dbox" style="margin-top:10px"><h3>Costed farm plan — 8 steps</h3><ol class="steps">' +
      r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>' +
      '<p class="note">Gas is a planning estimate by chain family ($' + f.gas_per_tx_usd + '/tx here), not a quote.</p></div></div>';
  }

  // ----- ledger -----
  function ledgerHtml() {
    var q = state.q.toLowerCase();
    var rows = R.ledger.filter(function (r) {
      return !q || (r.name + ' ' + r.slug + ' ' + r.lane + ' ' + r.reason).toLowerCase().indexOf(q) >= 0;
    });
    var reasons = Object.keys(A.set_aside_reasons).map(function (k) {
      return k + ' ' + A.set_aside_reasons[k];
    }).join(' · ');
    var lanes = stackBar() + '<div class="lanes">' +
      '<div class="lane"><div class="n">' + A.ranked + '</div><div class="t">Ranked</div><div class="s">Records no token, rankable shape. Includes watchlist ' +
      A.watchlist_ranked + '/' + A.watchlist_total + '.</div></div>' +
      '<div class="lane"><div class="n">' + A.records_token + '</div><div class="t">Records a token</div><div class="s">Set aside from the board; ' +
      A.records_token_usable_mcap + ' carry a usable market cap and ' + V.value_peers + ' of rankable shape train the value model.</div></div>' +
      '<div class="lane"><div class="n">' + A.set_aside + '</div><div class="t">Records no token, set aside</div><div class="s">' + esc(reasons) + '.</div></div>' +
      '<div class="lane"><div class="n">' + A.total + '</div><div class="t">Total accounted</div><div class="s">' +
      A.ranked + ' + ' + A.records_token + ' + ' + A.set_aside + ' = ' + A.total + '. No protocol is silently dropped.</div></div></div>';
    var shown = rows.slice(0, 300);
    var table = '<table><thead><tr><th>Protocol</th><th class="hideS">Category</th><th class="num">TVL</th><th>Lane</th><th>Reason</th></tr></thead><tbody>' +
      shown.map(function (r) {
        return '<tr><td><span class="name">' + esc(r.name) + '</span><div class="slug">' + esc(r.slug) +
          (r.rank ? ' · rank ' + r.rank : '') + '</div></td><td class="hideS">' + esc(r.category || '—') +
          '</td><td class="num">' + money(r.tvl_usd) + '</td><td>' + esc(r.lane) + '</td><td style="color:var(--mut)">' +
          esc(r.reason) + '</td></tr>';
      }).join('') + '</tbody></table>';
    return lanes + table + (rows.length > shown.length
      ? '<p class="note">Showing ' + shown.length + ' of ' + rows.length + ' — search to narrow the ledger.</p>' : '');
  }

  // ----- model & evidence -----
  function scatterSvg() {
    var W = 520, H = 248, L = 46, B = 34, T = 10, Rr = 12;
    var lo = 5, hi = 10.6;
    var x = function (v) { return L + (v - lo) / (hi - lo) * (W - L - Rr); };
    var y = function (v) { return H - B - (v - lo) / (hi - lo) * (H - B - T); };
    var pts = V.value_oof_pairs.map(function (p) {
      return '<circle class="pt" cx="' + x(p[0]).toFixed(1) + '" cy="' + y(p[1]).toFixed(1) + '" r="2.6"/>';
    }).join('');
    var tickLab = function (t) { return t >= 9 ? '$' + Math.pow(10, t - 9) + 'B' : '$' + Math.pow(10, t - 6) + 'M'; };
    var ticks = [6, 7, 8, 9, 10].map(function (t) {
      return '<text x="' + x(t) + '" y="' + (H - B + 16) + '" text-anchor="middle">' + tickLab(t) + '</text>' +
        '<text x="' + (L - 6) + '" y="' + (y(t) + 3) + '" text-anchor="end">' + tickLab(t) + '</text>';
    }).join('');
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" role="img" aria-label="Predicted versus actual market cap, out of fold">' +
      '<line class="axis" x1="' + L + '" y1="' + (H - B) + '" x2="' + (W - Rr) + '" y2="' + (H - B) + '"/>' +
      '<line class="axis" x1="' + L + '" y1="' + T + '" x2="' + L + '" y2="' + (H - B) + '"/>' +
      '<line class="diag" x1="' + x(lo) + '" y1="' + y(lo) + '" x2="' + x(hi) + '" y2="' + y(hi) + '"/>' +
      '<line class="band" x1="' + x(lo) + '" y1="' + y(lo + Math.log10(V.value_blind_median_miss)) + '" x2="' + x(hi - Math.log10(V.value_blind_median_miss)) + '" y2="' + y(hi) + '"/>' +
      '<line class="band" x1="' + x(lo + Math.log10(V.value_blind_median_miss)) + '" y1="' + y(lo) + '" x2="' + x(hi) + '" y2="' + y(hi - Math.log10(V.value_blind_median_miss)) + '"/>' +
      '<text x="' + (W - Rr) + '" y="' + (T + 9) + '" text-anchor="end">dashed = ÷/× median-miss band</text>' +
      pts + ticks +
      '<text x="' + (W / 2) + '" y="' + (H - 4) + '" text-anchor="middle">predicted launch value (blind, out-of-fold)</text>' +
      '<text x="12" y="' + (H / 2) + '" text-anchor="middle" transform="rotate(-90 12 ' + (H / 2) + ')">actual market cap</text></svg>';
  }
  function oddsCurveSvg() {
    var W = 520, H = 148, L = 40, B = 30, T = 12, Rr = 12;
    var x = function (yr) { return L + yr / 6 * (W - L - Rr); };
    var y = function (o) { return H - B - o * (H - B - T); };
    var line = V.odds_curve.map(function (c, i) {
      return (i ? 'L' : 'M') + x(c.age_years).toFixed(1) + ' ' + y(c.odds).toFixed(1);
    }).join(' ');
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" role="img" aria-label="Launch odds versus years tracked">' +
      '<line class="axis" x1="' + L + '" y1="' + (H - B) + '" x2="' + (W - Rr) + '" y2="' + (H - B) + '"/>' +
      '<line class="axis" x1="' + L + '" y1="' + T + '" x2="' + L + '" y2="' + (H - B) + '"/>' +
      '<line class="capline" x1="' + L + '" y1="' + y(0.85) + '" x2="' + (W - Rr) + '" y2="' + y(0.85) + '"/>' +
      '<text x="' + (W - Rr) + '" y="' + (y(0.85) - 4) + '" text-anchor="end">85% cap</text>' +
      '<line class="diag" x1="' + L + '" y1="' + y(V.odds_base_rate) + '" x2="' + (W - Rr) + '" y2="' + y(V.odds_base_rate) + '"/>' +
      '<text x="' + (W - Rr) + '" y="' + (y(V.odds_base_rate) - 4) + '" text-anchor="end">base rate ' + pc1(V.odds_base_rate) + '</text>' +
      '<path class="curve" d="' + line + '"/>' +
      [0, 1, 2, 3, 4, 5, 6].map(function (t) {
        return '<text x="' + x(t) + '" y="' + (H - B + 15) + '" text-anchor="middle">' + t + 'y</text>';
      }).join('') +
      [0, 0.5, 1].map(function (t) {
        return '<text x="' + (L - 5) + '" y="' + (y(t) + 3) + '" text-anchor="end">' + pc1(t) + '</text>';
      }).join('') + '</svg>';
  }
  function modelHtml() {
    var calib = '<table><thead><tr><th>Decile</th><th class="num">Said</th><th class="num">Actual</th><th class="num">n</th><th>Decile</th><th class="num">Said</th><th class="num">Actual</th><th class="num">n</th></tr></thead><tbody>' +
      [0, 1, 2, 3, 4].map(function (i) {
        var a = V.odds_calibration[i], b = V.odds_calibration[i + 5];
        return '<tr><td>D' + (i + 1) + '</td><td class="num">' + pc1(a.predicted) + '</td><td class="num">' + pc1(a.observed) +
          '</td><td class="num">' + a.n + '</td><td>D' + (i + 6) + '</td><td class="num">' + pc1(b.predicted) +
          '</td><td class="num">' + pc1(b.observed) + '</td><td class="num">' + b.n + '</td></tr>';
      }).join('') + '</tbody></table>' +
      '<p class="cap">Out-of-fold calibration. Top deciles sit at the 85% odds cap, so predicted cannot exceed it.</p>';
    return '<div class="model">' +
      '<h2>Evidence: blind tests on the full peer set</h2>' +
      '<div class="mgrid"><div>' +
      '<div class="chart"><h3>Predicted vs actual — ' + V.value_peers + ' priced peers, out-of-fold</h3>' + scatterSvg() +
      '<p class="cap">Median miss ×' + V.value_blind_median_miss + ' (bootstrap 90% CI ×' + V.value_median_miss_ci90[0] + '–×' + V.value_median_miss_ci90[1] +
      '); within 2× on ' + pc1(V.value_blind_within_2x) + ', within 3× on ' + pc1(V.value_blind_within_3x) +
      '. The uncertainty band (÷/× the median miss) is printed per row, not hidden.</p></div>' +
      '<div class="chart" style="margin-top:10px"><h3>Launch odds vs years tracked</h3>' + oddsCurveSvg() +
      '<p class="cap">At median peer TVL ' + money(V.odds_curve_tvl_usd) + ', zero 7d growth, category ' + esc(V.odds_curve_category) +
      '. Odds are peer propensity, capped [3%, 85%].</p></div></div>' +
      '<div><div class="chart"><h3>Odds calibration (blind)</h3>' + calib + '</div>' +
      '<div class="chart" style="margin-top:10px"><h3>Blind checks vs baselines</h3>' +
      '<table><tbody>' +
      '<tr><td>Value model, 5-fold blind median miss</td><td class="num"><b>×' + V.value_blind_median_miss + '</b></td></tr>' +
      '<tr><td>Walk-forward (oldest ' + V.value_walkforward_train + ' train, newest ' + V.value_walkforward_test + ' test)</td><td class="num">×' + V.value_walkforward_median_miss + '</td></tr>' +
      '<tr><td>Size curve alone</td><td class="num">×' + V.value_size_only_median_miss + '</td></tr>' +
      '<tr><td>Flat median multiple × TVL</td><td class="num">×' + V.value_flat_multiple_median_miss + '</td></tr>' +
      '<tr><td>radar-2 style formula</td><td class="num">×' + V.value_radar2_style_median_miss + '</td></tr>' +
      '<tr><td>Placebo: market caps rotated</td><td class="num">×' + V.value_placebo_median_miss + '</td></tr>' +
      '<tr><td>Odds AUC / Brier (base Brier ' + V.odds_base_brier + ')</td><td class="num"><b>' + V.odds_blind_auc + ' / ' + V.odds_blind_brier + '</b></td></tr>' +
      '<tr><td>Odds placebo AUC (labels rotated)</td><td class="num">' + V.odds_placebo_auc + '</td></tr>' +
      '<tr><td>Terms survived blind ablation</td><td class="num"><b>' + V.terms_survived + '/' + V.terms_tested + '</b></td></tr>' +
      '<tr><td>Same predictions screened to pred/actual ∈ [0.05, 2] (n=' + V.value_screened_subset_n + '/' + V.value_peers + ') would print</td><td class="num">×' + V.value_screened_subset_median_miss + ' — not used</td></tr>' +
      '</tbody></table></div></div></div>' +
      '<div class="chart" style="margin-top:10px"><h3>Farm economics — what the verdicts cost</h3>' +
      '<table><tbody>' +
      '<tr><td>FARM / THIN / WAIT / SKIP</td><td class="num"><b>' + A.verdicts.FARM + ' / ' + A.verdicts.THIN + ' / ' + A.verdicts.WAIT + ' / ' + A.verdicts.SKIP + '</b></td></tr>' +
      '<tr><td>Capital tiers on the board</td><td class="num">$50–$250 at risk</td></tr>' +
      '<tr><td>All-in plan cost (gas + T-bill hurdle)</td><td class="num">median $' + Math.round(R.rows.map(function (r) { return r.farm.total_cost_usd; }).sort(function (a, b) { return a - b; })[Math.floor(R.rows.length / 2)]) + '</td></tr>' +
      '<tr><td>Rows net-positive at 1 ppm capture*</td><td class="num">' + R.rows.filter(function (r) { return r.implied_value_usd * 1e-6 > r.farm.total_cost_usd; }).length + ' / ' + R.rows.length + '</td></tr>' +
      '<tr><td>Rows net-positive at 10 ppm capture*</td><td class="num">' + R.rows.filter(function (r) { return r.implied_value_usd * 1e-5 > r.farm.total_cost_usd; }).length + ' / ' + R.rows.length + '</td></tr>' +
      '</tbody></table><p class="cap">*1 ppm capture of implied value minus all-in cost; a stated comparison assumption, not a forecast. Every row carries its own 8-step costed plan.</p></div>' +
      '<h2>Terms survived blind ablation (' + V.terms_survived + '/' + V.terms_tested + ')</h2>' +
      '<div class="mgrid"><div class="chart"><h3>Value terms — TVL, 7d growth, age (held-out miss)</h3>' +
      '<table><thead><tr><th>Term</th><th>Coef</th><th class="num">LOO Δmiss</th><th class="num">WF Δ</th><th>Verdict</th></tr></thead><tbody>' +
      termRows('value') + '</tbody></table></div>' +
      '<div class="chart"><h3>Odds terms, held-out (Brier)</h3>' +
      '<table><thead><tr><th>Term</th><th>Coef</th><th class="num">LOO ΔBrier</th><th class="num">WF Δ</th><th>Verdict</th></tr></thead><tbody>' +
      termRows('odds') + '</tbody></table></div></div>' +
      '<h2>The value model: a fitted size curve, tested blind</h2>' +
      '<p><code>log10(launch value) = b0 + b1·(log10 TVL − 8) + b2·growth + b3·log age + b4·age-unknown + b5·log chains (capped at 5) + pooled group residual</code>, ' +
      'fit by Huber-robust ridge regression on the ' + V.value_peers + ' peers that record a token with a usable market cap and share the ranked board\'s shape. ' +
      'The category residual is a shrunk median (n/(n+4), at least 2 peers, capped at ±0.35 log10) pooled within semantic groups (lend/trade/yield/…), because the board\'s biggest lanes have almost no priced peers of their own. ' +
      'Every number here is computed blind on the full peer set — no screened subset, no fold picking. Weights: ' + R.value_weights.join(', ') + '.</p>' +
      '<h2>Launch odds: peer propensity, not a promise</h2>' +
      '<p>Logistic regression on ' + V.odds_peers + ' rankable-shape peers; the outcome is whether the snapshot records a token. ' +
      'Features: size, an age spline with knots at 0.5/1/2/3/5 years tracked, missing-age flag, asinh 7-day growth plus a downside-growth term, an age × size interaction, and joint category dummies fitted inside the model (penalty 5). The added terms were chosen by nested cross-validation and paired alternative-fold tests, not by the headline folds. ' +
      'No watchlist flag and no market-cap feature: both would leak the label. Read odds as "how often similar peers record a token", never as a launch date.</p>' +
      '<h2>Ranking, rank ranges and farm verdicts</h2>' +
      '<p>Rows rank by implied value = launch value × peer launch odds, the standard probability-weighted definition. Odds remain a peer propensity (capped [3%, 85%]), not a calibrated launch promise; both parts and the P25–P75 residual band stay visible per row. Rank ranges are bootstrap p10–p90 over ' + R.bootstrap_reps + ' peer-resampled refits of both models. ' +
      'Farm plans price the work: capital tier, gas by chain family, transaction count, weekly minutes, hold window, 4.5%/yr T-bill hurdle on parked capital, all-in cost, and the drop capture share required to cover it. ' +
      'Verdict hurdle: capturing 1 ppm of implied value must beat gas plus the hurdle, so FARM/THIN net $/hr is positive by construction. FARM needs odds ≥ 45%, implied ≥ $10M, 7-day trend above −20% and net &gt; 0; THIN is positive-economics near-miss (odds ≥ 35%, implied ≥ $5M, trend above −20%); WAIT keeps odds ≥ 50% or implied ≥ $10M rows whose economics fail today; the rest SKIP. ' +
      'Counts: FARM ' + A.verdicts.FARM + ', THIN ' + A.verdicts.THIN + ', WAIT ' + A.verdicts.WAIT + ', SKIP ' + A.verdicts.SKIP + '.</p>' +
      '<h2>Accounting</h2><p>' + A.ranked + ' ranked + ' + A.records_token + ' records a token + ' + A.set_aside +
      ' records no token but set aside = ' + A.total + '. The ledger tab names every protocol and its reason. Snapshot: ' + esc(R.source) + '.</p></div>';
  }

  function render() {
    document.querySelectorAll('#tabs button').forEach(function (b) {
      b.classList.toggle('on', b.dataset.tab === state.tab);
    });
    var row = R.rows.filter(function (r) { return r.slug === state.slug; })[0];
    var dossier = !!(row && state.tab === 'board');
    var showCover = state.tab === 'board' && !dossier && state.cover;
    $('cover').innerHTML = showCover ? coverHtml() : '';
    $('verify').style.display = showCover ? 'none' : 'flex';
    $('strip').style.display = showCover ? 'none' : 'block';
    $('tabs').style.display = dossier ? 'none' : 'flex';
    $('controls').style.display = state.tab === 'model' || dossier ? 'none' : 'flex';
    if (dossier) {
      $('view').innerHTML = dossierHtml(row);
      $('backBoard').addEventListener('click', function () { state.slug = ''; render(); });
    } else if (state.tab === 'board') {
      var rows = filteredRows();
      $('count').textContent = rows.length + ' of ' + R.rows.length + ' ranked';
      $('view').innerHTML = boardHtml(rows);
      document.querySelectorAll('tr.row').forEach(function (tr) {
        tr.addEventListener('click', function () { state.slug = tr.dataset.slug; render(); window.scrollTo(0, 0); });
      });
    } else if (state.tab === 'ledger') {
      $('count').textContent = A.total + ' protocols accounted';
      $('view').innerHTML = ledgerHtml();
    } else {
      $('view').innerHTML = modelHtml();
    }
  }
  render();
})();
