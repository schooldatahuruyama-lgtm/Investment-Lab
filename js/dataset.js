// 市場の指定と月ごとの記録をたしかめ、シミュレーションに必要な範囲を取り出す。
(function (root) {
  'use strict';
  var node = typeof module !== 'undefined' && module.exports;
  var data = node ? require('./real-data.js') : root.InvestLab.realData;
  var config = node ? require('./config.js') : root.InvestLab.config;
  var CURRENCIES = ['USD', 'EUR', 'AUD'];
  var H = config.HISTORY;

  function ymIndex(ym) {
    if (typeof ym !== 'string' || ym.length !== 7 || !/^\d{4}-(0[1-9]|1[0-2])$/.test(ym) || ym.startsWith('0000')) return null;
    return Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5)) - 1;
  }

  function ymAdd(ym, n) {
    var index = ymIndex(ym);
    if (index === null || !Number.isSafeInteger(n)) return null;
    index += n;
    if (index < 12 || index >= 120000) return null;
    return String(Math.floor(index / 12)).padStart(4, '0') + '-' + String(index % 12 + 1).padStart(2, '0');
  }

  function ymLabel(ym) {
    return ymIndex(ym) === null ? null : Number(ym.slice(0, 4)) + '年' + Number(ym.slice(5)) + '月';
  }

  function isRecord(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }

  function onlyKeys(value, keys) {
    return isRecord(value) && Object.keys(value).every(function (key) { return keys.includes(key); });
  }

  function numbers(list, length, check) {
    return Array.isArray(list) && list.length === length && Object.keys(list).length === length &&
      Array.from(list).every(function (n) { return Number.isFinite(n) && check(n); });
  }

  function validRate(n) { return n >= 1 && n <= 1000; }
  function validPrice(n) { return Number.isInteger(n) && n >= 1 && n <= config.CUSTOM_PRICE_MAX; }
  function validName(name) {
    return typeof name === 'string' && name.length >= 1 && name.length <= 20 && name.trim() === name;
  }

  function validExtra(extra) {
    if (!onlyKeys(extra, ['start', 'end'].concat(CURRENCIES))) return false;
    var start = ymIndex(extra.start);
    var end = ymIndex(extra.end);
    if (start === null || end === null || start < ymIndex(data.start) || start > ymIndex(data.end) + 1) return false;
    var length = end - start + 1;
    return length >= 1 && length <= 24 && CURRENCIES.every(function (key) {
      return numbers(extra[key], length, validRate);
    });
  }

  function validCustom(custom, months) {
    var ids = new Set();
    return Array.isArray(custom) && custom.length <= 5 && Object.keys(custom).length === custom.length &&
      Array.from(custom).every(function (item) {
        if (!onlyKeys(item, ['id', 'name', 'prices']) || typeof item.id !== 'string' || !/^c[1-5]$/.test(item.id) ||
            item.id.length !== 2 || ids.has(item.id) || !validName(item.name) ||
            !numbers(item.prices, H + months + 1, validPrice)) return false;
        ids.add(item.id);
        return true;
      });
  }

  function validateSpec(spec, months) {
    var valid = { ok: true, reason: null };
    if (spec === undefined || (onlyKeys(spec, ['kind']) && spec.kind === 'fiction')) return valid;
    if (!onlyKeys(spec, ['kind', 'start', 'extra', 'custom']) || !['real', 'replay'].includes(spec.kind)) {
      return { ok: false, reason: '市場の指定の形がちがいます。' };
    }
    if (spec.extra !== undefined && !validExtra(spec.extra)) return { ok: false, reason: '追加の為替の記録が正しくありません。' };
    var start = ymIndex(spec.start);
    var end = spec.extra ? Math.max(ymIndex(spec.extra.end), ymIndex(data.end)) : ymIndex(data.end);
    if (!Number.isSafeInteger(months) || months < 0 || start === null ||
        start - H < ymIndex(data.start) || start + months > end) {
      return { ok: false, reason: 'はじめの年月や期間が記録の範囲に入りません。' };
    }
    if (spec.custom !== undefined && !validCustom(spec.custom, months)) return { ok: false, reason: '先生が用意した商品の記録が正しくありません。' };
    return valid;
  }

  function resolve(spec, months) {
    var validation = validateSpec(spec, months);
    if (!validation.ok) return { error: validation.reason };
    if (!spec || spec.kind === 'fiction') return null;
    var start = ymIndex(spec.start);
    var first = start - ymIndex(data.start) - H;
    var series = {};
    var extraOffset = spec.extra ? ymIndex(spec.extra.start) - ymIndex(data.start) : 0;
    CURRENCIES.forEach(function (key) {
      var values = data.series[key];
      if (spec.extra) {
        values = values.slice(0, extraOffset).concat(spec.extra[key], values.slice(extraOffset + spec.extra[key].length));
      }
      series[key] = values.slice(first, first + H + months + 1);
    });
    var events = data.events.map(function (event) {
      return Object.assign({ month: ymIndex(event.ym) - start }, event);
    }).filter(function (event) { return event.month >= -H && event.month <= months; });
    return { start: spec.start, series: series, events: events, custom: spec.custom || [] };
  }

  function latestStart(months, extra) {
    if (!Number.isSafeInteger(months) || months < 0) return null;
    return ymAdd(validExtra(extra) ? extra.end : data.end, -months);
  }

  function latestSpec(months, extra) {
    return Object.assign({ kind: 'real', start: latestStart(months, extra) }, validExtra(extra) ? { extra: extra } : {});
  }

  async function fetchLatestSpec(browser, months) {
    var extra;
    try {
      if (typeof browser.fetch === 'function') extra = await api.fetchExtra(browser.fetch.bind(browser), new Date());
    } catch (error) {
      // 同梱の記録で進める。
    }
    return latestSpec(months, extra);
  }

  function parseCsv(text, start, months) {
    var errors = [];
    function error(line, message) { errors.push({ line: line, message: message }); }
    function result(custom) { return { ok: !errors.length, custom: errors.length ? [] : custom, errors: errors }; }
    if (typeof text !== 'string' || !text.trim()) {
      error(1, '価格の記録を入力してください。');
      return result([]);
    }
    var lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
    function cells(row, line) {
      var fields = [];
      var field = /\s*(?:"((?:[^"]|"")*)"|([^",，]*?))\s*([,，]|$)/y;
      var match;
      do {
        match = field.exec(row);
        if (!match) {
          error(line, 'CSV の引用符の使い方をたしかめてください。');
          return [];
        }
        var value = match[1] === undefined ? match[2] : match[1].replace(/""/g, '"');
        fields.push(value.trim());
      } while (match[3]);
      return fields;
    }
    var header = cells(lines[0], 1);
    var names = header.slice(1);
    if (header[0] !== '年月') error(1, '1 列目の見出しは「年月」にしてください。');
    if (names.length < 1 || names.length > 5) error(1, '商品は 1 つから 5 つまで入力してください。');
    if (!names.every(validName)) error(1, '商品名は 1 文字以上 20 文字以内にしてください。');
    if (new Set(names).size !== names.length) error(1, '同じ商品名が重複しています。');
    var first = ymAdd(start, -H);
    if (!first || !Number.isSafeInteger(months) || months < 0 || !ymAdd(start, months)) {
      error(1, 'はじめの年月や期間が正しくありません。');
    }
    if (errors.length) return result([]);
    var custom = names.map(function (name, i) { return { id: 'c' + (i + 1), name: name, prices: [] }; });
    var seen = new Set();
    var length = H + months + 1;
    lines.slice(1).forEach(function (row, i) {
      var line = i + 2;
      var cols = cells(row, line).map(function (cell) {
        return cell.replace(/[０-９．－]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); });
      });
      var expected = ymAdd(first, i);
      if (seen.has(cols[0])) error(line, '同じ年月が重複しています。');
      else if (i >= length) error(line, '必要な期間よりあとに行があります。');
      else if (cols[0] !== expected) error(line, expected + ' の行がありません。年月と順番をたしかめてください。');
      seen.add(cols[0]);
      if (cols.length !== header.length) error(line, '価格の列の数が見出しと合っていません。');
      custom.forEach(function (item, j) {
        var cell = cols[j + 1];
        var price = Number(cell);
        if (!/^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(cell) || price < 0.5 || price > config.CUSTOM_PRICE_MAX) {
          error(line, '価格は 1 円から 1,000 万円までにしてください。');
        }
        item.prices.push(Math.round(price));
      });
    });
    if (lines.length - 1 < length) error(lines.length + 1, '必要な月の記録が足りません。');
    return result(custom);
  }

  function lastCompleteMonth(today) {
    var current = today.toISOString().slice(0, 7);
    return { ym: ymAdd(current, -1), date: new Date(Date.parse(current + '-01T00:00:00Z') - 86400000).toISOString().slice(0, 10) };
  }

  // 開始月・終了月を含め、各月の最後の日付にある値を採用する。
  async function fetchMonthly(fetchFn, start, today, signal) {
    var last = lastCompleteMonth(today);
    var length = ymIndex(last.ym) - ymIndex(start) + 1;
    var entries = await Promise.all(CURRENCIES.map(async function (base) {
      var url = 'https://api.frankfurter.dev/v1/' + start + '-01..' + last.date + '?base=' + base + '&symbols=JPY';
      var response = await fetchFn(url, { signal: signal });
      if (!response.ok) throw new Error('為替の記録を取得できませんでした。');
      var body = await response.json();
      if (!isRecord(body) || (body.base !== undefined && body.base !== base) || !isRecord(body.rates)) {
        throw new Error('為替の応答の形がちがいます。');
      }
      var latest = {};
      Object.keys(body.rates).sort().forEach(function (date) {
        var day = new Date(date + 'T00:00:00Z');
        var row = body.rates[date];
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(day.getTime()) ||
            day.toISOString().slice(0, 10) !== date || !row || !Number.isFinite(row.JPY) || !validRate(row.JPY)) {
          throw new Error('為替の日付や値が正しくありません。');
        }
        if (date >= start + '-01' && date <= last.date) latest[date.slice(0, 7)] = row.JPY;
      });
      var values = Array.from({ length: length }, function (_, i) {
        var ym = ymAdd(start, i);
        if (!Object.hasOwn(latest, ym)) throw new Error(base + ' の ' + ym + ' の記録がありません。');
        return latest[ym];
      });
      return [base, values];
    }));
    return { end: last.ym, series: Object.fromEntries(entries) };
  }

  async function fetchExtra(fetchFn, today) {
    var timer;
    try {
      today = today === undefined ? new Date() : new Date(today);
      var length = ymIndex(lastCompleteMonth(today).ym) - ymIndex(data.end);
      if (length < 1 || length > 24) return null;
      var controller = new AbortController();
      var timeout = new Promise(function (done) {
        timer = setTimeout(function () { done(null); controller.abort(); }, 5000);
      });
      var start = ymAdd(data.end, 1);
      var request = fetchMonthly(fetchFn, start, today, controller.signal).then(function (value) {
        return Object.assign({ start: start, end: value.end }, value.series);
      });
      return await Promise.race([request, timeout]);
    } catch (error) {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  var api = {
    ymIndex: ymIndex, ymAdd: ymAdd, ymLabel: ymLabel, validateSpec: validateSpec, resolve: resolve,
    bundledEnd: data.end, latestStart: latestStart, latestSpec: latestSpec, fetchLatestSpec: fetchLatestSpec, parseCsv: parseCsv, fetchExtra: fetchExtra, fetchMonthly: fetchMonthly
  };
  if (node) module.exports = api;
  else root.InvestLab = Object.assign(root.InvestLab || {}, { dataset: api });
})(typeof self !== 'undefined' ? self : this);
