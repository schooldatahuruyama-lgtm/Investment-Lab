// SVG のグラフ。折れ線（資産・価格の推移）と、横の積み上げ棒（資産の分け方）。
(function (root) {
  'use strict';
  var NS = 'http://www.w3.org/2000/svg';

  // きりのよい目盛りを作る
  function niceStep(span, count) {
    var raw = span / Math.max(count, 1);
    var pow = Math.pow(10, Math.floor(Math.log10(raw)));
    var n = raw / pow;
    var step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10;
    return step * pow;
  }

  // values の最小・最大から、目盛りと y 座標の関数を作る。extra は目盛りに入れたい値（基準の線など）。
  function scale(values, height, extra, minStep) {
    function axis(lo, hi, step, ticks) {
      return {
        min: lo, max: hi, step: step, ticks: ticks,
        y: function (v) { return height - ((v - lo) / (hi - lo)) * height; }
      };
    }

    var all = values.concat(extra || []).filter(Number.isFinite);
    if (!all.length) return axis(0, 1, 1, [0, 1]);
    var min = all[0];
    var max = all[0];
    all.forEach(function (v) { min = Math.min(min, v); max = Math.max(max, v); });
    if (max === min) { var pad = Math.abs(max) * 0.05 || 1; min -= pad; max += pad; }
    var step = niceStep(max - min, 4);
    if (minStep !== undefined) step = Math.max(step, minStep);
    for (var attempt = 0; attempt < 60; attempt++, step *= 2) {
      if (!Number.isFinite(step) || step <= 0) break;
      var first = Math.floor(min / step);
      var last = Math.ceil(max / step);
      var lo = first * step;
      var hi = last * step;
      if (!Number.isFinite(lo) || !Number.isFinite(hi) || !Number.isFinite(hi - lo)) break;
      var count = last - first + 1;
      if (count > 12 || hi <= lo) continue;
      var ticks = [];
      for (var i = 0; i < count; i++) ticks.push((first + i) * step);
      return axis(lo, hi, step, ticks);
    }
    return axis(0, 1, 1, [0, 1]);
  }

  function linePath(values, width, height, sc) {
    sc = sc || scale(values, height);
    var n = values.length;
    return values.map(function (v, i) {
      var x = n > 1 ? (i / (n - 1)) * width : width / 2;
      return (i ? 'L' : 'M') + x.toFixed(1) + ' ' + sc.y(v).toFixed(1);
    }).join(' ');
  }

  function svg(tag, attrs) {
    var el = document.createElementNS(NS, tag);
    Object.keys(attrs || {}).forEach(function (k) { el.setAttribute(k, attrs[k]); });
    return el;
  }

  // 目盛りの数字を短くする（1,200,000 → 120万）
  function shortYen(v) {
    return formatTick(v, 1, 2);
  }

  function formatTick(v, manDigits, largeUnitDigits) {
    var a = Math.abs(v);
    if (a >= 1000000000000) return (v / 1000000000000).toLocaleString('ja-JP', { maximumFractionDigits: largeUnitDigits }) + '兆';
    if (a >= 100000000) return (v / 100000000).toLocaleString('ja-JP', { maximumFractionDigits: largeUnitDigits }) + '億';
    if (a >= 10000) return (v / 10000).toLocaleString('ja-JP', { maximumFractionDigits: manDigits }) + '万';
    return v.toLocaleString('ja-JP', { maximumFractionDigits: 2 });
  }

  function tickLabels(ticks) {
    var labels = ticks.map(shortYen);
    for (var extra = 1; labels.some(function (label, i) { return label === labels[i - 1]; }); extra++) {
      if (extra > 6) return ticks.map(function (t) { return t.toLocaleString('ja-JP'); });
      var manDigits = Math.min(1 + extra, 4);
      var largeUnitDigits = 2 + extra;
      labels = ticks.map(function (t) { return formatTick(t, manDigits, largeUnitDigits); });
    }
    return labels;
  }

  function textWidth(text) {
    var width = 0;
    for (var ch of text) width += ch.charCodeAt(0) <= 0x7F ? 9.5 : 15;
    return width;
  }

  function leftMargin(labels, width) {
    var widest = labels.reduce(function (max, label) { return Math.max(max, textWidth(label)); }, 0);
    return Math.min(Math.max(62, widest + 18), width - 196);
  }

  function fitLabel(text, avail) {
    return { textLength: textWidth(text) > avail ? avail : null };
  }

  function topMargin(hasBaseline) {
    return hasBaseline ? 24 : 14;
  }

  function baselineLabelY(by, top) {
    var above = by - 5;
    return above - 15 >= -top ? above : by + 16;
  }

  // 折れ線を el の中に描く。
  // opts: { points: [{ label, value }], format(v), color, baseline: { value, label },
  //         startIndex: 数（「開始」のたての線）, marks: [{ index, text }], height, minStep }
  function renderLine(el, opts) {
    var points = opts.points;
    var W = Math.max(el.clientWidth || 600, 260);
    var H = opts.height || (W < 480 ? 190 : 230);
    var m = { top: topMargin(Boolean(opts.baseline)), right: 16, bottom: 26 };
    var h = H - m.top - m.bottom;
    var values = points.map(function (p) { return p.value; });
    var sc = scale(values, h, opts.baseline ? [opts.baseline.value] : [], opts.minStep);
    var labels = tickLabels(sc.ticks);
    m.left = leftMargin(labels, W);
    var avail = m.left - 10;
    var w = W - m.left - m.right;
    var color = opts.color || '#257de0';
    var n = points.length;
    function x(i) { return n > 1 ? (i / (n - 1)) * w : w / 2; }

    el.textContent = '';
    el.classList.add('chart');
    var s = svg('svg', { width: W, height: H, viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': opts.label || 'グラフ' });
    var g = svg('g', { transform: 'translate(' + m.left + ',' + m.top + ')' });
    s.appendChild(g);

    sc.ticks.forEach(function (t, i) {
      g.appendChild(svg('line', { x1: 0, x2: w, y1: sc.y(t), y2: sc.y(t), class: 'chart-grid' }));
      var tx = svg('text', { x: -8, y: sc.y(t) + 4, 'text-anchor': 'end', class: 'chart-axis' });
      var fit = fitLabel(labels[i], avail);
      if (fit.textLength !== null) {
        tx.setAttribute('textLength', fit.textLength);
        tx.setAttribute('lengthAdjust', 'spacingAndGlyphs');
      }
      tx.textContent = labels[i];
      g.appendChild(tx);
    });

    if (opts.startIndex !== undefined && opts.startIndex >= 0 && opts.startIndex < n) {
      var sx = x(opts.startIndex);
      g.appendChild(svg('line', { x1: sx, x2: sx, y1: 0, y2: h, class: 'chart-start' }));
      var startLabel = '開始';
      var fitsRight = sx + 4 + textWidth(startLabel) <= w;
      var st = svg('text', { x: fitsRight ? sx + 4 : sx - 4, y: 10, 'text-anchor': fitsRight ? 'start' : 'end', class: 'chart-axis' });
      st.textContent = startLabel;
      g.appendChild(st);
    }
    if (opts.baseline) {
      var by = sc.y(opts.baseline.value);
      g.appendChild(svg('line', { x1: 0, x2: w, y1: by, y2: by, class: 'chart-base' }));
      var bt = svg('text', { x: w, y: baselineLabelY(by, m.top), 'text-anchor': 'end', class: 'chart-axis' });
      bt.textContent = opts.baseline.label;
      g.appendChild(bt);
    }

    // 横の軸のラベル（はじめ・終わり）
    if (n > 0) {
      var first = svg('text', { x: 0, y: h + 18, 'text-anchor': 'start', class: 'chart-axis' });
      first.textContent = points[0].label;
      g.appendChild(first);
      if (n > 1) {
        var last = svg('text', { x: w, y: h + 18, 'text-anchor': 'end', class: 'chart-axis' });
        last.textContent = points[n - 1].label;
        g.appendChild(last);
      }
    }

    g.appendChild(svg('path', { d: linePath(values, w, h, sc), fill: 'none', stroke: color, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
    if (n === 1) g.appendChild(svg('circle', { cx: x(0), cy: sc.y(values[0]), r: 4, fill: color }));

    (opts.marks || []).forEach(function (mk) {
      if (mk.index < 0 || mk.index >= n) return;
      var cx = x(mk.index), cy = sc.y(values[mk.index]);
      g.appendChild(svg('circle', { cx: cx, cy: cy, r: 9, class: 'chart-mark' }));
      var t = svg('text', { x: cx, y: cy + 4, 'text-anchor': 'middle', class: 'chart-mark-text' });
      t.textContent = mk.text;
      g.appendChild(t);
    });

    // 指やマウスを当てた所の値を出す
    var cross = svg('line', { y1: 0, y2: h, class: 'chart-cross', visibility: 'hidden' });
    var dot = svg('circle', { r: 5, fill: color, class: 'chart-dot', visibility: 'hidden' });
    g.appendChild(cross);
    g.appendChild(dot);
    var tip = document.createElement('div');
    tip.className = 'chart-tip';
    tip.hidden = true;
    var hit = svg('rect', { x: 0, y: 0, width: w, height: h, fill: 'transparent' });
    g.appendChild(hit);

    function show(clientX) {
      var rect = s.getBoundingClientRect();
      var px = clientX - rect.left - m.left;
      var i = n > 1 ? Math.round((px / w) * (n - 1)) : 0;
      i = Math.max(0, Math.min(n - 1, i));
      var cx = x(i), cy = sc.y(values[i]);
      cross.setAttribute('x1', cx); cross.setAttribute('x2', cx); cross.setAttribute('visibility', 'visible');
      dot.setAttribute('cx', cx); dot.setAttribute('cy', cy); dot.setAttribute('visibility', 'visible');
      tip.textContent = '';
      var a = document.createElement('span'); a.className = 'chart-tip-label'; a.textContent = points[i].label;
      var b = document.createElement('strong'); b.textContent = (opts.format || String)(values[i]);
      tip.appendChild(a); tip.appendChild(b);
      tip.hidden = false;
      var left = m.left + cx;
      tip.style.left = Math.max(60, Math.min(W - 60, left)) + 'px';
      tip.style.top = Math.max(0, m.top + cy - 52) + 'px';
    }
    function hide() {
      cross.setAttribute('visibility', 'hidden');
      dot.setAttribute('visibility', 'hidden');
      tip.hidden = true;
    }
    hit.addEventListener('pointermove', function (e) { show(e.clientX); });
    hit.addEventListener('pointerdown', function (e) { show(e.clientX); });
    hit.addEventListener('pointerleave', hide);

    el.appendChild(s);
    el.appendChild(tip);
  }

  // 横の積み上げ棒と、名前・割合の一覧。parts: [{ name, color, value, share, text }]
  function renderStack(el, parts) {
    el.textContent = '';
    el.classList.add('stack');
    var bar = document.createElement('div');
    bar.className = 'stack-bar';
    bar.setAttribute('role', 'img');
    bar.setAttribute('aria-label', parts.map(function (p) { return p.name + ' ' + Math.round(p.share * 100) + '%'; }).join('、'));
    parts.forEach(function (p) {
      if (p.share <= 0) return;
      var seg = document.createElement('div');
      seg.className = 'stack-seg';
      seg.style.flexGrow = String(Math.max(p.share, 0.004));
      seg.style.background = p.color;
      seg.title = p.name + ' ' + (p.share * 100).toFixed(1) + '%';
      bar.appendChild(seg);
    });
    var legend = document.createElement('ul');
    legend.className = 'stack-legend';
    parts.forEach(function (p) {
      var li = document.createElement('li');
      var sw = document.createElement('span'); sw.className = 'stack-swatch'; sw.style.background = p.color;
      var name = document.createElement('span'); name.className = 'stack-name'; name.textContent = p.name;
      var val = document.createElement('span'); val.className = 'stack-val'; val.textContent = (p.share * 100).toFixed(1) + '%' + (p.text ? '（' + p.text + '）' : '');
      li.appendChild(sw); li.appendChild(name); li.appendChild(val);
      legend.appendChild(li);
    });
    el.appendChild(bar);
    el.appendChild(legend);
  }

  var api = { scale: scale, linePath: linePath, shortYen: shortYen, tickLabels: tickLabels, textWidth: textWidth, leftMargin: leftMargin, fitLabel: fitLabel, topMargin: topMargin, baselineLabelY: baselineLabelY, renderLine: renderLine, renderStack: renderStack };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.InvestLab = Object.assign(root.InvestLab || {}, { chart: api });
})(typeof self !== 'undefined' ? self : this);
