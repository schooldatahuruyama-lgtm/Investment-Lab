// 先生のログイン、授業ルームと生徒の記録の画面を組み立てる。
(function (root) {
  'use strict';
  var node = typeof module !== 'undefined' && module.exports;
  var D = node ? require('./data.js') : root.InvestLab.data;
  var MK = node ? require('./market.js') : root.InvestLab.market;
  var R = node ? require('./room.js') : root.InvestLab.room;
  var F = node ? require('./format.js') : root.InvestLab.format;
  var LIFE = node ? require('./life.js') : root.InvestLab.life;
  var A = node ? require('./assess.js') : root.InvestLab.assess;
  var RISK = ['', '値動きがとても小さい', '値動きが小さい', '値動きはふつう', '値動きが大きい', '値動きがとても大きい'];
  var api = { _test: { roomControls: roomControls, newsOptions: newsOptions, newsMessage: newsMessage,
    newsSelection: newsSelection, roomMonthText: roomMonthText, studentTargets: studentTargets,
    selectedProducts: selectedProducts, basicProducts: basicProducts, riskText: riskText,
    createAutoRunner: createAutoRunner, roomRoute: roomRoute, seatNumbers: seatNumbers, evaluationMonthText: evaluationMonthText,
    evaluationRows: evaluationRows,
    levelAttrs: levelAttrs, suggestionText: suggestionText, evalDraft: evalDraft, draftChanged: draftChanged,
    packEvaluation: packEvaluation, csvContent: csvContent, evalMemo: evalMemo,
    modeChoices: modeChoices, modeName: modeName, createMessage: createMessage } };
  if (node) module.exports = api;
  else root.InvestLab.teacher = api;
  if (typeof document === 'undefined') return;

  var L = root.InvestLab, C = L.config, S = L.session;
  var app = document.getElementById('root');
  var demo = new URLSearchParams(location.search).get('demo') === '1';
  var cloud;
  try {
    if (demo) {
      cloud = L.cloud.createMemory({ storage: root.localStorage, authStorage: teacherStorage(root.sessionStorage) });
    } else if (L.cloud.configured(L.cloudConfig)) {
      cloud = L.cloud.createFirebase(Object.assign({}, L.cloudConfig, { storage: teacherStorage(root.localStorage) }));
    }
  } catch (error) {
    // 保存領域を開けないときはログインの入力を無効にする。
  }
  var stopWatching;
  var routeVersion = 0;
  var charts = [];
  var loginError = '';
  var dirtyEvaluation;
  var renderedHash, routeIndex;
  var leaveEvaluationMessage = '保存していない変更があります。移りますか？';

  function teacherStorage(storage) {
    return {
      getItem: function (key) { return storage.getItem(key + '.teacher'); },
      setItem: function (key, value) { storage.setItem(key + '.teacher', value); },
      removeItem: function (key) { storage.removeItem(key + '.teacher'); }
    };
  }

  function h(tag, attrs, kids) {
    var el = document.createElement(tag);
    if (tag === 'button') el.type = 'button';
    Object.keys(attrs || {}).forEach(function (key) {
      if (key === 'class') el.className = attrs[key];
      else if (key === 'text') el.textContent = attrs[key];
      else if (attrs[key] === true) el.setAttribute(key, '');
      else if (attrs[key] !== false && attrs[key] != null) el.setAttribute(key, attrs[key]);
    });
    (kids || []).forEach(function (child) {
      if (child) el.appendChild(child);
    });
    return el;
  }

  function button(cls, label, action) {
    var el = h('button', { class: cls, text: label });
    el.addEventListener('click', action);
    return el;
  }

  function card(title, small, kids) {
    return h('section', { class: 'card' }, [
      h('h2', {}, [h('span', { text: title }), small ? h('small', { text: small }) : null])
    ].concat(kids));
  }

  function field(label, input, hint) {
    return h('label', { class: 'field' }, [
      h('span', { class: 'field-label', text: label }), input, hint ? h('span', { class: 'hint', text: hint }) : null
    ]);
  }

  function heading(title, actions) {
    return h('div', { class: 't-head' }, [h('h1', { class: 'page-title', text: title })].concat(actions || []));
  }

  function errorBox() { return h('p', { class: 'error', role: 'alert', hidden: true }); }
  function showError(box, message) {
    box.textContent = message;
    box.hidden = !message;
  }

  function message(error) {
    if (error.code === 'network') return '通信できません。';
    if (error.code === 'permission' || error.code === 'auth') return 'この操作は許可されていません。もう一度ログインしてください。';
    if (error.code === 'code') return 'この授業ルームは、もう使えません。';
    return '操作できませんでした。もう一度ためしてください。';
  }

  function modeChoices() {
    return [['invest', '投資を体験する', 'はじめの資金で売買'],
      ['saving', '資産形成', '給料から貯金と積立'], ['life', '人生設計', 'できごとも起きる']];
  }

  function modeName(meta) {
    return LIFE.isLife(meta) ? modeChoices().find(function (item) { return item[0] === meta.mode; })[1] : '';
  }

  function createMessage(error, mode, spec) {
    if (error.code === 'permission' && (LIFE.isLife({ mode: mode }) || spec)) {
      return 'このモードのルームを作るには、Firebase の決まりを新しくする必要があります。docs/setup/firebase.md の「決まりを新しくする」を見てください。';
    }
    return message(error);
  }

  function newsMessage(error) {
    if (error.code === 'stale') return '月が進んでいます。画面を見直してから、もう一度えらんでください。';
    if (error.code === 'invalid') {
      if (error.reason === 'duplicate') return 'このニュースは、今月すでに出ています。';
      if (error.reason === 'full') return 'この月に出せるのは 3 件までです。';
      if (error.reason === 'finished') return '最後の月なので、ニュースは出せません。';
    }
    return message(error);
  }

  function newsOptions(news) {
    var ids = new Set(news.map(function (item) { return item.id; }));
    return D.NEWS.map(function (tpl) {
      return {
        value: tpl.id, text: tpl.category + '：' + tpl.title[0].split('{name}').join('（ある会社）'),
        disabled: ids.has(tpl.id)
      };
    });
  }

  function newsSelection(options, selected) {
    var index = options.findIndex(function (option) { return option.value === selected && !option.disabled; });
    return index === -1 ? options.findIndex(function (option) { return !option.disabled; }) : index;
  }

  function roomMonthText(meta) {
    var label = F.datedMonth(meta.month, meta.market);
    return {
      progress: label + ' / 全 ' + meta.months + ' か月',
      timing: (meta.month === 0 ? label + 'の月' : label) + 'に出して、次の月への値動きに効きます'
    };
  }

  function roomControls(meta) {
    var finished = meta.month >= meta.months;
    var student = meta.pace === 'student';
    var forced = R.marketOptions(meta).forced;
    return { student: student, finished: finished, full: (forced[meta.month] || []).length >= MK.MAX_FORCED };
  }

  function studentTargets(month, months) {
    return [Math.min(month + 1, months), Math.min(month + 3, months), months];
  }

  function selectedProducts(ids, spec) {
    var selected = MK.products(spec).filter(function (product) { return ids.includes(product.id); })
      .map(function (product) { return product.id; });
    return selected.length ? selected : null;
  }

  function basicProducts(spec) {
    return MK.products(spec).filter(function (product) {
      return product.type === 'stock' || product.type === 'deposit';
    }).map(function (product) { return product.id; });
  }

  function riskText(risk) { return RISK[risk]; }

  function createAutoRunner(options) {
    var month = options.month, months = options.months;
    var minutes = R.AUTO_DEFAULT;
    var timer = null, deadline = null, busy = false, disposed = false;

    function notify(failure) {
      if (!disposed) options.onChange({ running: timer !== null, deadline: deadline, minutes: minutes,
        countdown: timer === null ? '' : (busy ? '月を進めています…' : R.remaining(deadline, options.now())),
        busy: busy, finished: month >= months }, failure);
    }

    function clear() {
      if (timer !== null) options.clearInterval(timer);
      timer = null;
      deadline = null;
    }

    async function send(nextDeadline, advanceOptions) {
      if (disposed || busy || month >= months) return;
      var target = month + 1;
      busy = true;
      notify();
      var failure;
      try {
        var next = await options.advance(target, advanceOptions);
        month = Math.max(month, next.month);
        if (month >= months) clear();
        else if (timer !== null) deadline = nextDeadline ?? options.now() + minutes * 60000;
      } catch (error) {
        clear();
        if (error.code !== 'cancelled') failure = error;
      } finally {
        busy = false;
        notify(failure);
      }
    }

    function tick() {
      if (disposed || timer === null) return;
      if (busy) return notify();
      if (options.canTick && !options.canTick()) return;
      var step = R.autoStep({ running: true, deadline: deadline, now: options.now(),
        month: month, months: months, minutes: minutes });
      if (step.advance) return send(step.deadline, { cancelled: function () { return timer === null; } });
      if (!step.running) clear();
      notify();
    }

    return {
      start: function (speed) {
        if (disposed || timer !== null || busy || month >= months || !R.AUTO_MINUTES.includes(speed)) return;
        minutes = speed;
        deadline = options.now() + minutes * 60000;
        timer = options.setInterval(tick, 1000);
        notify();
      },
      stop: function () { clear(); notify(); },
      dispose: function () { disposed = true; clear(); },
      update: function (nextMonth) {
        month = Math.max(month, nextMonth);
        if (month >= months) clear();
        notify();
      },
      advanceNow: function () { return send(null); }
    };
  }

  function show(kids) {
    app.replaceChildren(
      h('header', { class: 'topbar' }, [
        h('span', { class: 'brand', text: 'Investment Lab' }),
        h('span', { class: 'chip', text: '先生の画面' })
      ]),
      h('main', { class: 'main t-main' }, kids)
    );
  }

  function back(hash, text) {
    return button('btn btn-ghost', text, function () {
      if (hash === location.hash) return;
      if (dirtyEvaluation && dirtyEvaluation() && !root.confirm(leaveEvaluationMessage)) return;
      clearEvaluationGuard();
      location.hash = hash;
    });
  }

  function login() {
    var email = h('input', {
      class: 'input', type: demo ? 'text' : 'email', autocomplete: 'username', required: true, disabled: !cloud
    });
    var password = h('input', { class: 'input', type: 'password', autocomplete: 'current-password', required: true, disabled: !cloud });
    var submit = h('button', { class: 'btn btn-primary btn-big', type: 'submit', text: 'ログイン', disabled: !cloud });
    var error = errorBox();
    showError(error, loginError);
    var form = h('form', { class: 'card', style: 'display:grid;gap:16px' }, [
      !cloud ? h('p', { class: 'notice', text: '授業ルームは、まだ準備ができていません。' }) : null,
      demo ? h('p', { class: 'notice', text: '練習用です。メールは何でもよく、パスワードは 6 文字以上で入れます。' }) : null,
      field('メールアドレス', email), field('パスワード', password), error, submit
    ]);
    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      if (submit.disabled) return;
      email.disabled = password.disabled = submit.disabled = true;
      showError(error, '');
      var secret = password.value;
      password.value = '';
      try {
        var user = await cloud.signInTeacher(email.value, secret);
        if (!user.teacher) {
          await cloud.signOut();
          showError(error, 'このアカウントは、先生として登録されていません。手順書の「先生を登録する」を見てください。');
          return;
        }
        loginError = '';
        await openRooms();
      } catch (failure) {
        showError(error, failure.code === 'auth' ? 'メールアドレスかパスワードがちがいます。' : message(failure));
      } finally {
        email.disabled = password.disabled = submit.disabled = false;
      }
    });
    show([h('div', { class: 'setup', style: 'display:grid;gap:16px' }, [
      heading('先生の画面'), form,
      h('p', { class: 'hint', text: '生徒は、ログインしません。参加コードと出席番号で入ります。' }),
      h('p', { style: 'text-align:center' }, [
        h('a', { class: 'linkish', text: '生徒の画面へもどる', href: 'index.html' + (demo ? '?demo=1' : ''), rel: 'noopener' })
      ])
    ])]);
  }

  function choices(name, title, items, selected) {
    return h('fieldset', { style: 'border:0;padding:0;margin:0;min-width:0' }, [
      h('legend', { class: 'field-label', text: title }),
      h('div', { class: 'choices' }, items.map(function (item) {
        return h('label', { class: 'choice' }, [
          h('input', { type: 'radio', name: name, value: item[0], checked: item[0] === selected }),
          h('span', {}, [h('span', { text: item[1] }), item[2] ? h('small', { text: item[2] }) : null])
        ]);
      }))
    ]);
  }

  function productChoices(spec, previous) {
    var inputs = [];
    var plain = 'border:0;padding:0;margin:0;min-width:0';
    var offered = MK.products(spec);
    var groups = D.TYPES.filter(function (type) {
      return offered.some(function (product) { return product.type === type.id; });
    }).map(function (type) {
      var products = offered.filter(function (product) { return product.type === type.id; });
      return h('fieldset', { style: plain }, [
        h('legend', { class: 'group-label', text: type.name }),
        h('div', { class: 'checks' }, products.map(function (product) {
          var input = h('input', { type: 'checkbox', name: 'products', value: product.id, checked: !previous.has(product.id) || previous.get(product.id) });
          inputs.push(input);
          return h('label', { class: 'check' }, [input, h('span', {}, [h('span', {}, [
            h('span', { text: product.name }), h('small', { text: riskText(product.risk) })
          ])])]);
        }))
      ]);
    });

    function selectProducts(ids) {
      inputs.forEach(function (input) { input.checked = ids.includes(input.value); });
    }

    return h('fieldset', { style: plain }, [
      h('legend', { class: 'field-label', text: '使える商品' }),
      h('p', { class: 'hint', text: 'チェックを外した商品は、生徒の画面に出ません。ルームを作ったあとは変えられません。' }),
      h('div', { class: 'btn-row', style: 'margin:8px 0' }, [
        button('btn', 'すべてえらぶ', function () { selectProducts(R.productIds({ market: spec })); }),
        button('btn', '株式と預貯金だけ', function () { selectProducts(basicProducts(spec)); })
      ])
    ].concat(groups));
  }

  function marketLine(spec) {
    var text = F.marketName(spec);
    return text ? h('p', { class: 'hint', text: text }) : null;
  }

  function csvRange(spec, months) {
    var DS = L.dataset;
    return '月ごとの価格の表を、はり付けます。1 行目は「年月, 商品名…」（5 つまで）。' +
      DS.ymLabel(DS.ymAdd(spec.start, -C.HISTORY)) + ' から ' +
      DS.ymLabel(DS.ymAdd(spec.start, months)) + ' までの、すべての月が必要です。価格は 1 円から 1,000 万円までにしてください。小数は四捨五入して、円の整数にします。';
  }

  function createForm() {
    var name = h('input', { class: 'input', name: 'name', maxlength: 30, required: true });
    var error = errorBox();
    var submit = h('button', { class: 'btn btn-primary btn-big', type: 'submit', text: 'ルームを作る' });
    var modes = choices('mode', 'モード', modeChoices(), 'invest');
    var cash = choices('cash', 'はじめの資金', C.CASHES.map(function (amount) { return [amount, F.cashLabel(amount)]; }), C.DEFAULT_CASH);
    modes.addEventListener('change', function () {
      cash.querySelector('legend').textContent = LIFE.isLife({ mode: modes.querySelector('input:checked').value }) ?
        'はじめの貯金' : 'はじめの資金';
    });
    var DS = L.dataset;
    var csv = h('textarea', { class: 'csv-box', 'aria-label': '価格の表' });
    var csvHint = h('p', { class: 'hint' });
    var csvStatus = h('p', { class: 'hint', role: 'status' });
    var csvErrors = h('div', { class: 'error', role: 'alert', hidden: true });
    var check = button('btn', 'たしかめる', checkCsv);
    var csvBox = h('div', { hidden: true }, [
      h('span', { class: 'field-label', text: '自分で用意した価格を足す（なくてもよい）' }),
      csvHint, csv, h('div', { class: 'btn-row' }, [check]), csvStatus, csvErrors,
      h('p', { class: 'hint', text: 'はり付けた価格の出どころと、使ってよいかどうかは、先生がたしかめてください。商品名は生徒の画面にそのまま出ます。' })
    ]);
    var checkedCsv, custom, preview;
    var offered = h('div', {}, [productChoices(undefined, new Map())]);
    var monthsField = choices('months', '期間（1 回進めると 1 か月たちます）', C.PERIODS.map(function (months) {
      return [months, F.periodLabel(months), months + ' 回'];
    }), C.DEFAULT_PERIOD);
    function monthsSelected() { return Number(monthsField.querySelector('input:checked').value); }
    var picker = F.marketPicker(h, monthsSelected, function (spec) {
      var marketChanged = (preview && preview.kind) !== (spec && spec.kind);
      preview = spec;
      csvBox.hidden = !spec;
      if (spec) csvHint.textContent = csvRange(spec, monthsSelected());
      submit.disabled = spec === null;
      clearCsv(marketChanged);
      showError(error, '');
    });
    monthsField.addEventListener('change', picker.update);

    function refreshProducts(reset) {
      var previous = new Map();
      if (!reset) offered.querySelectorAll('input').forEach(function (input) {
        previous.set(input.value, input.checked);
      });
      var spec = custom ? Object.assign({}, preview, { custom: custom }) : preview;
      offered.replaceChildren(productChoices(spec, previous));
    }

    function clearCsv(reset) {
      checkedCsv = custom = undefined;
      csvStatus.textContent = '';
      csvErrors.replaceChildren();
      csvErrors.hidden = true;
      refreshProducts(reset);
    }

    function checkCsv() {
      clearCsv(false);
      showError(error, '');
      if (!preview || !csv.value.trim()) return;
      var result = DS.parseCsv(csv.value, preview.start, monthsSelected());
      if (!result.ok) {
        var lines = result.errors.slice(0, 10).map(function (entry) {
          return h('p', { text: entry.line + ' 行目: ' + entry.message });
        });
        if (result.errors.length > 10) lines.push(h('p', { text: 'ほか ' + (result.errors.length - 10) + ' 件' }));
        csvErrors.replaceChildren.apply(csvErrors, lines);
        csvErrors.hidden = false;
        return;
      }
      checkedCsv = csv.value;
      custom = result.custom;
      csvStatus.textContent = custom.length + ' つの商品・' + custom[0].prices.length + ' か月分を読みとりました。';
      refreshProducts(false);
    }

    csv.addEventListener('input', function () { clearCsv(false); });
    var startStatus = h('div', { role: 'status' });
    var form = h('form', { class: 'card', style: 'display:grid;gap:16px' }, [
      h('h2', { text: '新しいルームを作る' }),
      field('ルームの名前', name, '生徒の画面にも出ます。生徒の名前は入れないでください。'),
      modes,
      monthsField, picker.element,
      cash,
      choices('pace', '月の進め方', [['teacher', '先生が進める', '全員が同じ月'],
        ['student', '生徒が進める', '先生が決めた月まで'], ['auto', '自動で進む', '決めた分ごと']], 'teacher'),
      csvBox, offered,
      choices('keep', '記録を残す期間', [['1m', '1 か月'], ['3m', '3 か月'], ['year', '年度末まで', '3月31日']], 'year'),
      error, submit, startStatus
    ]);
    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      if (submit.disabled) return;
      var fields = new FormData(form);
      var roomName = name.value.trim();
      if (!roomName || roomName.length > 30) {
        showError(error, 'ルームの名前は 1 から 30 文字で入れてください。');
        name.focus();
        return;
      }
      if (preview && csv.value.trim() && checkedCsv !== csv.value) {
        showError(error, '先に「たしかめる」を押してください。');
        check.focus();
        return;
      }
      var spec = custom ? Object.assign({}, preview, { custom: custom }) : preview;
      var products = selectedProducts(fields.getAll('products'), spec);
      if (!products) {
        showError(error, '商品を 1 つ以上えらんでください。');
        form.querySelector('input[name="products"]').focus();
        return;
      }
      submit.disabled = true;
      showError(error, '');
      var version = routeVersion;
      var enabled = [];
      try {
        if (spec && spec.kind === 'real') {
          enabled = Array.from(form.elements).filter(function (control) { return !control.disabled; });
          enabled.forEach(function (control) { control.disabled = true; });
          submit.textContent = '記録をたしかめています…';
          startStatus.textContent = submit.textContent;
          var latest = await DS.fetchLatestSpec(root, monthsSelected());
          if (version !== routeVersion) return;
          if (custom && latest.start !== spec.start) {
            preview = latest;
            csvHint.textContent = csvRange(preview, monthsSelected());
            clearCsv(false);
            showError(error, '必要な月の範囲が変わりました。価格の表を直して、もう一度「たしかめる」を押してください。');
            return;
          }
          spec = custom ? Object.assign(latest, { custom: custom }) : latest;
        }
        var created = await S.createRoom(cloud, {
          name: roomName, months: Number(fields.get('months')), cash: Number(fields.get('cash')),
          mode: fields.get('mode'), pace: fields.get('pace'), products: products, keep: fields.get('keep'), market: spec
        });
        if (version === routeVersion) location.hash = '#room/' + created.room;
      } catch (failure) {
        showError(error, createMessage(failure, fields.get('mode'), spec));
      } finally {
        enabled.forEach(function (control) { control.disabled = false; });
        startStatus.textContent = '';
        submit.textContent = 'ルームを作る';
        submit.disabled = false;
      }
    });
    return form;
  }

  var dateFormat = new Intl.DateTimeFormat('ja-JP', { dateStyle: 'long', timeZone: 'Asia/Tokyo' });
  var shortDate = new Intl.DateTimeFormat('ja-JP', { month: 'numeric', day: 'numeric', timeZone: 'Asia/Tokyo' });
  var timeFormat = new Intl.DateTimeFormat('ja-JP', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Tokyo' });

  function savedAt(time) {
    return (dateFormat.format(time) === dateFormat.format(Date.now()) ? '' : shortDate.format(time) + ' ') + timeFormat.format(time);
  }

  async function roomList(version) {
    var status = h('p', { class: 'hint', role: 'status', text: '読みこんでいます。' });
    var error = errorBox();
    var logout = button('btn btn-ghost', 'ログアウト', async function () {
      logout.disabled = true;
      try {
        await cloud.signOut();
        history.replaceState(null, '', location.pathname + location.search);
        await route();
      } catch (failure) {
        showError(error, message(failure));
        logout.disabled = false;
      }
    });
    show([heading('授業ルーム', [logout]), error, card('作ったルーム', null, [status]), createForm()]);
    try {
      var rooms = await S.listRooms(cloud);
      if (version !== routeVersion) return;
      if (!rooms.length) {
        status.textContent = 'まだルームがありません。';
        return;
      }
      status.replaceWith(h('div', { class: 'rows' }, rooms.map(function (entry) {
        var row = button('row', '', function () { location.hash = '#room/' + entry.room; });
        row.append(
          h('span', {}, [
            h('span', { class: 'row-name', text: entry.meta.name }), h('br'),
            h('span', { class: 'row-sub', text: '保存は ' + dateFormat.format(entry.meta.expiresAt) + 'まで' }),
            entry.expired ? h('span', { class: 'row-sub', text: '　期限が過ぎています' }) : null
          ]),
          h('span', { class: 'row-right num', text: entry.meta.code })
        );
        return row;
      })));
    } catch (failure) {
      status.remove();
      if (version === routeVersion) showError(error, message(failure));
    }
  }

  function seatRows(room, seats, summaries, meta) {
    var last = Math.max(0, ...Object.keys(seats).map(Number), ...Object.keys(summaries).map(Number));
    if (!last) return h('p', { class: 'empty', text: 'まだだれも参加していません。' });
    var rows = [];
    for (var no = 1; no <= last; no++) {
      var summary = summaries[no];
      var number = seats[no] || summary
        ? back('#room/' + room + '/' + no, no + ' 番') : h('span', { text: no + ' 番' });
      if (number.tagName === 'BUTTON') number.className = 'linkish num';
      var cells = summary ? [
        F.datedMonth(summary.month, meta.market), summary.trades + ' 件', summary.reflections + ' 件', savedAt(summary.updatedAt)
      ].map(function (text) { return h('td', { class: 'num', text: text }); }) : [
        h('td', { class: 'seat-none left', colspan: 4, text: seats[no]
          ? '参加しました（記録はまだありません）' : 'まだ参加していません' })
      ];
      rows.push(h('tr', {}, [h('td', { class: 'left num' }, [number])].concat(cells)));
    }
    return h('div', { class: 'scroll-x' }, [h('table', { class: 'tbl' }, [
      h('thead', {}, [h('tr', {}, ['出席番号', '今の月', '取引', 'ふり返り', '最後の保存'].map(function (label) {
        return h('th', { scope: 'col', text: label });
      }))]),
      h('tbody', {}, rows)
    ])]);
  }

  function roomActions(room, meta) {
    var advancing = false, forcing = false, removing = false;
    var controls, current, autoState;
    var student = meta.pace === 'student', automatic = meta.pace === 'auto';
    var advanceError = errorBox(), newsError = errorBox();
    var month = h('div', { class: 'stat-value num' });
    var count = h('div', { class: 'stat-value num' });
    var stats = h('div', { class: 'stats', style: 'margin-top:0' }, [
      h('div', {}, [h('div', { class: 'stat-label', text: student ? '生徒が進められるのは' : '今の月' }), month]),
      h('div', {}, [h('div', { class: 'stat-label', text: '参加' }), count])
    ]);
    var lastMonth = h('p', { class: 'hint', text: student ? '最後の月まで進められます。' : '最後の月まで進みました。' });

    async function advanceMonth(target) {
      advancing = true;
      updateButtons();
      showError(advanceError, '');
      try {
        await S.advanceTo(cloud, room, target);
      } catch (failure) {
        showError(advanceError, message(failure));
      } finally {
        advancing = false;
        updateButtons();
      }
    }

    var advance = button(automatic ? 'btn' : 'btn btn-primary btn-big',
      automatic ? '今すぐ、全員を次の月へ進める' : '全員を次の月へ進める', function () {
        if (advance.disabled) return;
        if (automatic) {
          showError(advanceError, '');
          return runner.advanceNow();
        }
        return advanceMonth(current.month + 1);
      });
    var limits = ['1 か月のばす', '3 か月のばす', '最後までにする'].map(function (label, index) {
      var limit = button(index === 0 ? 'btn btn-primary' : 'btn', label, function () {
        if (!limit.disabled) return advanceMonth(studentTargets(current.month, current.months)[index]);
      });
      return limit;
    });

    var paceLabel = student ? '生徒が進める' : automatic ? '自動で進む' : '先生が進める';
    var pace = card('月を進める', paceLabel, [stats]);
    pace.style.cssText = 'display:grid;gap:12px;align-content:start';
    var runner;
    if (automatic) {
      var speed = choices('speed', '進む速さ', R.AUTO_MINUTES.map(function (minutes) {
        return [minutes, minutes + ' 分ごと'];
      }), R.AUTO_DEFAULT);
      var timer = h('div', { class: 'timer num' });
      var countdown = h('div', { hidden: true }, [
        h('div', { class: 'stat-label', text: '次の月まで' }), timer
      ]);
      var status = h('div', { role: 'status' });
      var toggle = button('btn btn-primary btn-big', '自動で進めるのをはじめる', function () {
        if (autoState && autoState.running) {
          runner.stop();
          status.textContent = '止めました。';
        } else {
          showError(advanceError, '');
          runner.start(Number(speed.querySelector('input:checked').value));
          status.textContent = '自動で進めています。';
        }
      });
      toggle.style.flex = '1';
      pace.append(speed, countdown, h('div', {}, [h('div', { class: 'btn-row' }, [toggle]), status]), advance);
      runner = createAutoRunner({
        month: meta.month, months: meta.months, now: Date.now,
        setInterval: root.setInterval.bind(root), clearInterval: root.clearInterval.bind(root),
        canTick: function () { return !document.hidden && location.hash === '#room/' + room; },
        advance: function (target, options) {
          showError(advanceError, '');
          return S.advanceTo(cloud, room, target, options && {
            cancelled: function () { return options.cancelled() || location.hash !== '#room/' + room; }
          });
        },
        onChange: function (state, failure) {
          autoState = state;
          if (failure) showError(advanceError, message(failure));
          pace.querySelector('h2 small').textContent = state.running ? '自動で進む（' + state.minutes + ' 分ごと）' : paceLabel;
          speed.hidden = state.running;
          countdown.hidden = !state.running;
          if (state.running) timer.textContent = state.countdown;
          toggle.textContent = state.running ? '止める' : '自動で進めるのをはじめる';
          toggle.disabled = !current || removing || state.finished || (!state.running && state.busy);
          lastMonth.hidden = !state.finished;
          updateButtons();
        }
      });
    } else {
      pace.append(student ? h('div', { class: 'btn-row' }, limits) : advance);
    }
    pace.append(lastMonth, h('p', { class: 'hint', text: student
      ? '生徒は、ここで決めた月まで自分のペースで進めます。のばした月は、もどせません。'
      : automatic ? 'この画面を開いている間だけ進みます。画面を閉じる・ほかのページへ移ると止まります。進めた月は、もどせません。'
        : '進めた月は、もどせません。生徒の画面は数秒で新しい月になります。' }), advanceError);
    var select = h('select', { class: 'input', style: 'flex:1;min-width:14em', 'aria-label': '起こすニュース' },
      newsOptions([]).map(function (option) { return h('option', option); }));
    select.addEventListener('change', updateButtons);
    var force = button('btn', 'このニュースを出す', async function () {
      if (force.disabled) return;
      forcing = true;
      updateButtons();
      showError(newsError, '');
      try {
        await S.forceNews(cloud, room, current.month, select.value);
      } catch (failure) {
        showError(newsError, newsMessage(failure));
      } finally {
        forcing = false;
        updateButtons();
      }
    });
    var timing = h('small');
    var existing = h('p', { class: 'hint' });
    var full = h('p', { class: 'hint', text: 'この月に出せるのは 3 件までです。' });
    var unavailable = h('p', { class: 'hint', text: '今月出せるニュースはもうありません。', hidden: true });
    var newsForm = h('section', { class: 'card' }, [
      h('h2', {}, [h('span', { text: 'ニュースを起こす' }), timing]),
      h('div', { class: 'btn-row' }, [select, force]), existing, full, unavailable, newsError
    ]);
    var newsFinished = h('section', { class: 'card' }, [h('p', { text: '最後の月なので、ニュースは出せません。' })]);
    var newsCard = h('div', {}, [newsForm, newsFinished]);

    function updateButtons() {
      var blocked = !current || controls.finished || advancing || (automatic && removing);
      advance.disabled = blocked || !!(autoState && (autoState.busy || autoState.finished));
      limits.forEach(function (limit) { limit.disabled = blocked; });
      var selected = select.options[select.selectedIndex];
      force.disabled = !current || controls.finished || controls.full || forcing || !selected || selected.disabled;
    }

    function update(next, seats) {
      count.textContent = seats + ' 人';
      if (next !== current) {
        var oldMonth = current && current.month;
        current = next;
        if (next) {
          controls = roomControls(next);
          newsForm.hidden = controls.finished;
          newsForm.style.cssText = controls.finished ? '' : 'display:grid;gap:12px';
          newsFinished.hidden = !controls.finished;
          lastMonth.hidden = !controls.finished;
          full.hidden = !controls.full;
          var labels = roomMonthText(next);
          month.textContent = labels.progress;
          if (oldMonth !== next.month) showError(newsError, '');
          if (!controls.finished) {
            timing.textContent = labels.timing;
            var market = MK.generateMarket(next.seed, next.months, R.marketOptions(next));
            var news = MK.newsAt(market, next.month);
            var options = newsOptions(news);
            var selected = newsSelection(options, select.value);
            options.forEach(function (option, i) { select.options[i].disabled = option.disabled; });
            select.selectedIndex = selected;
            unavailable.hidden = selected !== -1;
            var titles = news.map(function (item) { return item.title; }).join(' / ');
            existing.textContent = 'ニュースのとおりに動くとはかぎりません。今月すでに出ているニュース: ' + (titles || 'なし') +
              (student ? '。まだその月に来ていない生徒には、その月に来たときに出ます。' : '');
          }
        }
      }
      if (runner) {
        if (next) runner.update(next.month);
        else runner.stop();
      }
      updateButtons();
    }

    update(meta, 0);
    return {
      pace: h('div', {}, [pace]), news: newsCard, update: update,
      dispose: function () { if (runner) runner.dispose(); },
      setRemoving: function (value) {
        removing = value;
        if (runner) runner.stop();
        updateButtons();
      }
    };
  }

  function roomScreen(room, meta, version) {
    var error = errorBox();
    var evaluation = back('#room/' + room + '/eval', '学習評価');
    evaluation.className = 'btn';
    var title = heading(meta.name, [evaluation, back('#rooms', 'ルームの一覧へ')]);
    var code = h('div', { class: 'code-big num', text: meta.code });
    var actions = roomActions(room, meta);
    var expired = h('p', { class: 'notice', text: '期限が過ぎています。記録の確認が終わったら、このルームを消してください。' });
    expired.hidden = meta.expiresAt >= Date.now();
    var seats = h('div', { role: 'region', 'aria-label': '参加の状況' });
    var removeHint = h('p', { class: 'hint' });
    function updateRemoveHint(expiresAt) {
      removeHint.textContent = '保存は ' + dateFormat.format(expiresAt) +
        'まで。消すと、このルームの生徒の記録はすべて消え、もとにもどせません。';
    }
    updateRemoveHint(meta.expiresAt);
    var remove = button('btn btn-sell', 'このルームを消す', async function () {
      if (!root.confirm('消すと、このルームの生徒の記録はすべて消え、もとにもどせません。消しますか？')) return;
      remove.disabled = true;
      actions.setRemoving(true);
      try {
        await S.deleteRoom(cloud, room);
        if (version === routeVersion) location.hash = '#rooms';
      } catch (failure) {
        showError(error, message(failure));
        remove.disabled = false;
        actions.setRemoving(false);
      }
    });
    show([title, marketLine(meta.market), modeName(meta) ? h('p', { class: 'hint', text: modeName(meta) }) : null, expired, h('div', { class: 'grid-2' }, [h('section', { class: 'card code-box' }, [
      h('div', { class: 'hero-label', text: '参加コード' }), code,
      h('p', { class: 'hint', text: '生徒は、このコードと出席番号を入れて参加します。' })
    ]), actions.pace]), actions.news, card('参加の状況', '番号をおすと、その生徒の記録を見られます', [seats]),
    card('ルームを消す', null, [error, removeHint, remove])]);
    var unwatch = S.watchRoom(cloud, room, function (value) {
      if (version !== routeVersion) return;
      actions.update(value.meta, Object.keys(value.seats).length);
      if (!value.meta) {
        if (!remove.disabled) showError(error, message({ code: 'code' }));
        remove.disabled = true;
        return;
      }
      title.querySelector('h1').textContent = value.meta.name;
      code.textContent = value.meta.code;
      expired.hidden = value.meta.expiresAt >= Date.now();
      updateRemoveHint(value.meta.expiresAt);
      var focused = seats.contains(document.activeElement) ? document.activeElement.textContent : null;
      seats.replaceChildren(seatRows(room, value.seats, value.summary, value.meta));
      if (focused) {
        var next = Array.from(seats.querySelectorAll('button')).find(function (el) { return el.textContent === focused; });
        if (next) next.focus({ preventScroll: true });
      }
    }, function (failure) {
      if (version === routeVersion) showError(error, message(failure));
    });
    stopWatching = function () {
      actions.dispose();
      unwatch();
    };
  }

  function chartBox(draw) {
    var el = h('div');
    charts.push(function () { draw(el); });
    return el;
  }

  function tradeCard(state, market, trade) {
    var product = MK.product(trade.productId, state.market);
    var outcome = L.portfolio.tradeOutcome(state, market, trade);
    return h('section', { class: 'card trade' }, [
      h('div', { class: 'trade-head' }, [
        h('span', { class: 'side ' + trade.side, text: trade.side === 'buy' ? '買った' : '売った' }),
        h('span', { class: 'trade-what', text: product.name + ' ' + trade.qty.toLocaleString('ja-JP') + product.unit }),
        h('span', { class: 'row-sub num', text: F.datedMonth(trade.month, state.market) + '・' + F.yen(trade.price * trade.qty) })
      ]),
      trade.auto ? h('p', { class: 'row-sub', text: D.AUTO_REASON.label }) : h('div', { class: 'chips' }, trade.reasons.map(function (id) {
        var reason = D.REASONS.find(function (item) { return item.id === id; });
        return reason ? h('span', { class: 'chip', text: reason.label }) : null;
      })),
      trade.auto ? null : trade.note ? h('p', { class: 'quote', text: trade.note }) : h('p', { class: 'hint', text: '（理由の文はありません）' }),
      h('p', { class: 'row-sub', text: 'そのあとの値動き：' + F.change(outcome.changePct).text + '（' + outcome.monthsPassed + ' か月）' }),
      !trade.auto && trade.reflection ? h('p', { class: 'quote', text: 'ふり返り：' + trade.reflection }) : null
    ]);
  }

  function ledgerHistory(state) {
    var headings = ['月', '手取り', '生活費', 'できごと', '積立', '現金', '借り入れ'];
    return card('家計の記録', '月ごと', [h('div', { class: 'scroll-x', tabindex: '0', role: 'region', 'aria-label': '家計の記録' }, [
      h('table', { class: 'tbl' }, [
        h('thead', {}, [h('tr', {}, headings.map(function (label) { return h('th', { scope: 'col', text: label }); }))]),
        h('tbody', {}, LIFE.ledgerHistory(state).map(function (row) {
          return h('tr', {}, [
            h('td', { text: F.datedMonth(row.month, state.market) }),
            h('td', { class: 'num' }, [F.yen(row.net), row.bonus ? h('br') : null,
              row.bonus ? h('span', { class: 'ledger-sub', text: 'ボーナスをふくむ' }) : null]),
            h('td', { class: 'num', text: F.yen(row.living) }),
            h('td', { text: row.event ? row.event.title + (row.eventAmount ? ' ' + F.signYen(row.eventAmount) : '') : '—' }),
            h('td', { class: 'num' }, [F.yen(row.plan)].concat(row.planFailures.map(function (message) {
              return h('div', { class: 'ledger-sub', text: message });
            }))),
            h('td', { class: 'num', text: row.cash === undefined ? '—' : F.yen(row.cash) }),
            h('td', { class: 'num', text: row.debt === undefined ? '—' : F.yen(row.debt) })
          ]);
        }))
      ])
    ])]);
  }

  function studentRecord(state, meta) {
    var market = MK.generateMarket(meta.seed, meta.months, R.marketOptions(meta));
    var val = L.portfolio.valuation(state, market);
    var household = LIFE.isLife(state);
    var stats = (household ? [
      ['純資産', F.yen(val.netWorth)], ['くらし方', LIFE.style(state.life.style).label], ['借り入れ', F.yen(val.debt)]
    ] : [
      ['総資産', F.yen(val.total)], ['はじめからの増減', F.signYen(val.pnl) + '　' + F.change(val.returnPct).text]
    ]).map(function (stat) {
      return h('div', {}, [h('div', { class: 'stat-label', text: stat[0] }), h('div', { class: 'stat-value num', text: stat[1] })]);
    });
    var parts = val.byType.map(function (type) { return { name: type.name, color: type.color, share: type.share }; });
    parts.push({ name: '現金', color: '#b6bfcc', share: val.cashShare });
    return [
      h('div', { class: 'grid-2' }, [
        card(household ? '純資産の推移' : '資産の推移', '参考', [
          h('div', { class: 'stats', style: 'margin:0 0 10px' }, stats),
          chartBox(function (el) {
            L.chart.renderLine(el, {
              label: household ? '純資産の推移' : '資産の推移', format: F.yen,
              points: state.assetHistory.map(function (value, month) { return { label: F.datedMonth(month, state.market), value: value }; }),
              baseline: { value: state.startCash, label: household ? 'はじめの貯金' : 'はじめの資金' }
            });
          })
        ]),
        card('資産の分け方', null, [chartBox(function (el) { L.chart.renderStack(el, parts); })])
      ]),
      household ? card('積立', '毎月、決まった数を買う', state.life.plan.length ? [
        h('div', { class: 'ledger' }, state.life.plan.map(function (item) {
          var product = MK.product(item.productId, state.market);
          return h('div', { class: 'ledger-row' }, [h('span', { text: product.name }),
            h('span', { class: 'num', text: '毎月 ' + item.qty + ' ' + product.unit })]);
        }))
      ] : [h('p', { class: 'hint', text: 'まだ積立をしていません。' })]) : null,
      household ? ledgerHistory(state) : null,
      h('h2', { class: 'month-head', text: '売買と理由（新しい順。全 ' + state.trades.length + ' 件）' })
    ].concat(state.trades.slice().reverse().map(function (trade) { return tradeCard(state, market, trade); }));
  }

  async function studentScreen(room, no, meta, version) {
    var results = await Promise.all([S.loadStudent(cloud, room, no, meta), cloud.get(L.room.paths.seat(room, no))]);
    if (version !== routeVersion) return;
    var record = results[0];
    var error = errorBox();
    var release = button('btn', '席を空ける', async function () {
      if (!root.confirm('この番号の席を空けますか？記録は残り、次に入った端末が続きから使います。')) return;
      release.disabled = true;
      try {
        await S.releaseSeat(cloud, room, no);
        if (version === routeVersion) location.hash = '#room/' + room;
      } catch (failure) {
        showError(error, message(failure));
        release.disabled = false;
      }
    });
    release.disabled = !results[1];
    var evaluation = back('#room/' + room + '/eval/' + no, '学習評価を見る');
    evaluation.className = 'btn';
    show([
      heading('出席番号 ' + no + ' 番', [release, evaluation, back('#room/' + room, meta.name + ' へもどる')]),
      marketLine(meta.market),
      record.state && F.marketName(meta.market) ? h('p', { class: 'hint', text: F.datedMonth(record.state.month, meta.market) }) : null,
      h('p', { class: 'hint', text: '「席を空ける」は、生徒が端末を替えるときに使います。記録は残り、次に入った端末が続きから使います。' }), error
    ].concat(record.state ? studentRecord(record.state, meta) : [
      h('p', { class: 'empty', text: record.broken ? 'この番号の記録が読めません。' : 'まだ記録がありません。' })
    ]));
    drawCharts();
  }

  function roomRoute(hash) {
    var path = /^#room\/([A-Za-z0-9]{20})(?:\/(eval)(?:\/([^/]*))?|\/([1-9][0-9]?))?$/.exec(hash);
    if (!path) return null;
    var no = path[3] === undefined ? path[4] : path[3];
    return {
      room: path[1],
      screen: path[2] ? (no === undefined ? 'eval' : 'evalOne') : (no ? 'student' : 'room'),
      no: /^[1-9][0-9]?$/.test(no || '') ? Number(no) : null
    };
  }

  function seatNumbers(seats, summaries) {
    var numbers = new Set();
    [seats, summaries].forEach(function (entries) {
      Object.keys(entries || {}).forEach(function (no) {
        if (/^[1-9][0-9]?$/.test(no) && entries[no]) numbers.add(Number(no));
      });
    });
    return Array.from(numbers).sort(function (a, b) { return a - b; });
  }

  function evaluationRows(records, saved, market) {
    return records.slice().sort(function (a, b) { return a.no - b.no; }).map(function (record) {
      if (!record.state) return Object.assign({}, record, {
        notice: record.error === 'empty' ? '記録がありません' : '記録を読めません'
      });
      var suggestion = A.evaluate(record.state, market);
      return Object.assign({}, record, { market: market, suggestion: suggestion, evaluation: A.merge(suggestion, saved[record.no]) });
    });
  }

  function levelAttrs(level, edited) {
    return {
      class: 'level level-' + level + (edited ? ' level-edit' : ''),
      role: 'img', 'aria-label': level + ' ' + A.LEVEL_LABELS[level] + (edited ? '（先生が直した）' : ''),
      text: level
    };
  }

  function evalTable(path, rows) {
    var labels = ['出席番号'].concat(A.VIEWS.map(function (view) { return view.label; }), ['取引']);
    return h('div', { class: 'scroll-x' }, [h('table', { class: 'tbl tbl-center' }, [
      h('thead', {}, [h('tr', {}, labels.map(function (label, i) {
        return h('th', { scope: 'col', class: i === 0 ? 'left' : null, text: label });
      }))]),
      h('tbody', {}, rows.map(function (entry) {
        var number = back(path + '/' + entry.no, entry.no + ' 番');
        number.className = 'linkish num';
        var cells = entry.evaluation ? entry.evaluation.views.map(function (view) {
          return h('td', {}, [h('span', levelAttrs(view.level, view.edited))]);
        }).concat([h('td', { class: 'num', text: entry.state.trades.length + ' 件' })]) : [
          h('td', { class: 'left seat-none', colspan: labels.length - 1, text: entry.notice })
        ];
        return h('tr', {}, [h('td', { class: 'left' }, [number])].concat(cells));
      }))
    ])]);
  }

  function evalLegend() {
    var entries = A.LEVELS.map(function (level) { return [level, A.LEVEL_LABELS[level], false]; });
    entries.push(['B', '先生が直した', true]);
    return h('div', { class: 'legend-line', style: 'margin-top:12px' }, entries.map(function (entry) {
      return h('span', {}, [
        h('span', Object.assign(levelAttrs(entry[0], entry[2]), { 'aria-hidden': 'true' })),
        entry[2] ? null : h('span', { class: 'sr-only', text: entry[0] }),
        h('span', { text: entry[1] })
      ]);
    }));
  }

  function evalBars(items, measure) {
    return h('div', { class: 'bar-list' }, items.map(function (item) {
      var bar = measure(item);
      return h('div', { class: 'bar-item' }, [
        h('span', { text: item.label }),
        h('span', { class: 'bar-track', 'aria-hidden': 'true' }, [h('span', { style: 'width:' + bar.share * 100 + '%' })]),
        h('span', { class: 'num', text: bar.text })
      ]);
    }));
  }

  function csvContent(rows, meta, kind, now) {
    if (!rows.length) return null;
    var list = rows.filter(function (entry) { return entry.evaluation; });
    return {
      text: kind === 'students' ? A.csvStudents(list, meta) : A.csvTrades(list, meta),
      name: A.csvName(meta, kind, now)
    };
  }

  function downloadCsv(csv) {
    var blob = new Blob([csv.text], { type: 'text/csv;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var link = h('a', { href: url, download: csv.name });
    try {
      document.body.appendChild(link);
      link.click();
    } finally {
      link.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 0);
    }
  }

  function evaluationMonthText(meta) {
    if (meta.pace === 'student') {
      return '生徒が進める（' + (meta.month ? F.datedMonth(meta.month, meta.market) + 'まで進められます' : 'まだ進められません') + '）';
    }
    return F.datedMonth(meta.month, meta.market) + (meta.month ? 'まで' : '');
  }

  function evaluationList(room, meta, rows) {
    var status = h('p', { role: 'status', class: 'hint' });
    var title = heading('学習評価', [
      csvButton('CSV で出力（生徒の一覧）', 'students'),
      csvButton('CSV で出力（取引）', 'trades'),
      back('#room/' + room, meta.name + ' へもどる')
    ]);
    function csvButton(label, kind) {
      var control = button('btn', label, function () {
        var csv = csvContent(rows, meta, kind, Date.now());
        if (!csv) return;
        downloadCsv(csv);
        status.textContent = 'CSV を出力しました。';
      });
      control.disabled = !rows.length;
      return control;
    }
    if (!rows.length) {
      show([title, marketLine(meta.market), h('p', { class: 'empty', text: 'まだだれも参加していません。' })]);
      return;
    }
    var summary = A.classSummary(rows.filter(function (entry) { return entry.evaluation; }));
    var counts = evalBars(summary.levels, function (view) {
      var count = view.A + view.B;
      return { share: count / Math.max(summary.count, 1), text: count + '/' + summary.count };
    });
    var reasons = evalBars(summary.reasons, function (reason) {
      return { share: reason.count / Math.max(summary.trades, 1), text: reason.count + ' 件' };
    });
    var holdings = evalBars(summary.holdings, function (holding) {
      return { share: holding.share, text: Math.round(holding.share * 100) + '%' };
    });
    show([
      title, marketLine(meta.market), status,
      h('p', { class: 'notice', text: '記録から出した「案」です。番号をおすと根拠を見て、先生が直せます。資産額や増減は評価に使っていません。' }),
      card('観点ごとの評価', evaluationMonthText(meta), [
        evalTable('#room/' + room + '/eval', rows), evalLegend()
      ]),
      h('div', { class: 'grid-2' }, [
        card('クラス全体の傾向', 'A・B の人数', [counts]),
        card('えらばれた理由', 'クラス全体', [reasons])
      ]),
      card('持っている商品の種類', 'クラスの平均', [holdings])
    ]);
  }

  function suggestionText(view, level) {
    return '案: ' + view.suggested + '（' + view.why + '）' +
      (level === view.suggested ? '' : '　→ 先生が ' + level + ' に直した');
  }

  function evalDraft(views, comment) {
    return {
      views: Object.fromEntries(views.map(function (view) { return [view.id, { level: view.level, memo: view.memo }]; })),
      comment: comment
    };
  }

  function draftChanged(before, after) {
    return before.comment !== after.comment || A.VIEWS.some(function (view) {
      var original = before.views[view.id], current = after.views[view.id];
      return original.level !== current.level || original.memo !== current.memo;
    });
  }

  function packEvaluation(draft, suggestion, now, max) {
    if (draft.comment.length > max || Object.values(draft.views).some(function (view) { return view.memo.length > max; })) {
      return { error: 'invalid' };
    }
    return A.pack(draft.views, draft.comment, suggestion, now);
  }

  function evalMemo(tag, label, value, style, max) {
    var input = h(tag, { class: 'input', style: style, maxlength: max, 'aria-label': label });
    input.value = value;
    return input;
  }

  function evalEditorRow(view) {
    var selected = view.level;
    var evidence = h('div', { class: 'row-sub', text: suggestionText(view, selected), 'aria-live': 'polite' });
    var memo = evalMemo('input', view.label + 'のメモ', view.memo, 'font-size:17px;min-height:44px;margin-top:6px', C.ASSESS.MEMO_MAX);
    var choices = A.LEVELS.map(function (level, index) {
      var control = button('level', level, function () { choose(index); });
      control.setAttribute('role', 'radio');
      control.setAttribute('aria-label', level + ' ' + A.LEVEL_LABELS[level]);
      control.addEventListener('keydown', function (event) {
        var step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
        if (!step) return;
        event.preventDefault();
        var next = (index + step + choices.length) % choices.length;
        choose(next);
        choices[next].focus();
      });
      return control;
    });
    function update() {
      choices.forEach(function (control, i) {
        var checked = A.LEVELS[i] === selected;
        control.className = 'level level-' + (checked ? selected : 'C');
        control.style.opacity = checked ? '' : '.45';
        control.setAttribute('aria-checked', String(checked));
        control.tabIndex = checked ? 0 : -1;
      });
    }
    function choose(index) {
      selected = A.LEVELS[index];
      update();
      evidence.textContent = suggestionText(view, selected);
      refreshEvaluationGuard();
    }
    memo.addEventListener('input', refreshEvaluationGuard);
    update();
    return {
      element: h('div', { class: 'eval-row' }, [
        h('strong', { text: view.label }),
        h('div', { class: 'eval-pick', role: 'radiogroup', 'aria-label': view.label }, choices),
        h('div', {}, [evidence, memo])
      ]),
      read: function () { return { id: view.id, level: selected, memo: memo.value }; }
    };
  }

  function warnBeforeUnload(event) {
    if (dirtyEvaluation && dirtyEvaluation()) {
      event.preventDefault();
      event.returnValue = '';
    }
  }

  function refreshEvaluationGuard() {
    if (dirtyEvaluation && dirtyEvaluation()) root.addEventListener('beforeunload', warnBeforeUnload);
    else root.removeEventListener('beforeunload', warnBeforeUnload);
  }

  function clearEvaluationGuard() {
    dirtyEvaluation = null;
    refreshEvaluationGuard();
  }

  function missingEvaluation(room) {
    show([
      h('p', { class: 'empty', text: 'この番号の記録はありません。' }),
      back('#room/' + room + '/eval', '学習評価へもどる')
    ]);
  }

  function evaluationEditor(room, entry, version) {
    var current = entry.evaluation;
    var saved = evalDraft(current.views, current.comment);
    var rows = current.views.map(evalEditorRow);
    var comment = evalMemo('textarea', '全体のメモ', current.comment, 'min-height:96px;font-size:18px', C.ASSESS.MEMO_MAX);
    var status = h('p', { role: 'status', class: 'hint' });
    var error = errorBox();
    var trades = back('#room/' + room + '/' + entry.no, '売買と理由を見る');
    trades.className = 'btn';
    function read() {
      return evalDraft(rows.map(function (row) { return row.read(); }), comment.value);
    }
    dirtyEvaluation = function () { return draftChanged(saved, read()); };
    comment.addEventListener('input', refreshEvaluationGuard);

    var save = button('btn btn-primary', '保存する', async function () {
      if (save.disabled) return;
      var draft = read();
      var packed = packEvaluation(draft, entry.suggestion, Date.now(), C.ASSESS.MEMO_MAX);
      status.textContent = '';
      showError(error, packed && packed.error === 'invalid' ? 'メモは 200 文字までです。' : '');
      if (packed && packed.error === 'invalid') return;
      save.disabled = true;
      try {
        await S.saveEval(cloud, room, entry.no, packed);
        if (version !== routeVersion) return;
        saved = draft;
        refreshEvaluationGuard();
        status.textContent = '保存しました。';
      } catch (failure) {
        showError(error, message(failure));
      } finally {
        save.disabled = false;
      }
    });
    show([
      heading('出席番号 ' + entry.no + ' 番の学習評価', [trades, back('#room/' + room + '/eval', '学習評価へもどる')]),
      marketLine(entry.state.market),
      F.marketName(entry.state.market) ? h('p', { class: 'hint', text: F.datedMonth(entry.state.month, entry.state.market) }) : null,
      card('観点ごとの評価', '案と、その根拠', rows.map(function (row) { return row.element; })),
      h('section', { class: 'card', style: 'display:grid;gap:10px' }, [
        h('h2', { text: '全体のメモ' }), comment,
        h('div', { class: 'btn-row' }, [save, h('span', {
          class: 'hint', style: 'align-self:center', text: LIFE.isLife(entry.state) ? '参考: 純資産 ' + F.yen(entry.suggestion.reference.total - entry.state.life.debt) :
            '参考: 総資産 ' + F.yen(entry.suggestion.reference.total)
        })]), status, error
      ])
    ]);
  }

  async function loadEvaluation(path, meta, version) {
    var room = path.room;
    var one = path.screen === 'evalOne';
    var numbers = [path.no];
    if (!one) {
      var entries = await Promise.all([cloud.get(R.paths.seats(room)), cloud.get(R.paths.summaries(room))]);
      if (version !== routeVersion) return;
      numbers = seatNumbers(entries[0], entries[1]);
    }
    if (!numbers.length) {
      evaluationList(room, meta, []);
      return;
    }
    var loaded = await Promise.all([S.loadClass(cloud, room, meta, numbers), S.loadEvals(cloud, room)]);
    if (version !== routeVersion) return;
    var failed = loaded[0].find(function (record) {
      return record.error && record.error !== 'empty' && record.error !== 'broken';
    });
    if (failed) throw Object.assign(new Error(failed.error), { code: failed.error });
    if (one && !loaded[0][0].state) {
      missingEvaluation(room);
      return;
    }
    var market = MK.generateMarket(meta.seed, meta.months, R.marketOptions(meta));
    var rows = evaluationRows(loaded[0], loaded[1], market);
    if (one) evaluationEditor(room, rows[0], version);
    else evaluationList(room, meta, rows);
  }

  function drawCharts() { charts.forEach(function (draw) { draw(); }); }

  async function route() {
    var version = ++routeVersion;
    clearEvaluationGuard();
    renderedHash = location.hash;
    var index = history.state && history.state.routeIndex;
    routeIndex = Number.isInteger(index) ? index : (routeIndex || 0) + 1;
    history.replaceState({ routeIndex: routeIndex }, '');
    if (stopWatching) stopWatching();
    stopWatching = null;
    charts = [];
    var user = cloud && cloud.currentUser();
    if (!user || !user.teacher) {
      login();
      return;
    }
    var path = roomRoute(location.hash);
    if (!path) {
      await roomList(version);
      return;
    }

    var room = path.room;
    var evaluation = path.screen === 'eval' || path.screen === 'evalOne';
    if (path.screen === 'evalOne' && path.no === null) {
      missingEvaluation(room);
      return;
    }
    var fallback = path.screen === 'evalOne' ? back('#room/' + room + '/eval', '学習評価へもどる') :
      path.screen === 'room' ? back('#rooms', 'ルームの一覧へ') : back('#room/' + room, 'ルームへもどる');
    show(evaluation ? [
      heading('学習評価', [fallback]),
      h('p', { role: 'status', class: 'hint', text: '記録を読みこんでいます…' })
    ] : [heading('記録を読みこんでいます。', [fallback])]);
    try {
      var meta = await cloud.get(R.paths.meta(room));
      if (version !== routeVersion) return;
      if (!meta || meta.owner !== user.uid) {
        if (evaluation) throw Object.assign(new Error('code'), { code: 'code' });
        show([heading('この授業ルームは、もう使えません。', [fallback])]);
      } else if (evaluation) {
        await loadEvaluation(path, meta, version);
      } else if (path.screen === 'student') {
        await studentScreen(room, path.no, meta, version);
      } else {
        roomScreen(room, meta, version);
      }
    } catch (error) {
      if (version !== routeVersion) return;
      show([
        heading(evaluation ? '学習評価' : '授業ルーム', [fallback]),
        h('p', { class: 'error', role: 'alert', text: message(error) }),
        evaluation ? button('btn', 'もう一度読みこむ', route) : null
      ]);
    }
  }

  function hashChanged() {
    if (location.hash === renderedHash) return;
    if (dirtyEvaluation && dirtyEvaluation() && !root.confirm(leaveEvaluationMessage)) {
      var index = history.state && history.state.routeIndex;
      if (Number.isInteger(index) && index !== routeIndex) history.go(routeIndex - index);
      else history.replaceState({ routeIndex: routeIndex }, '', renderedHash);
      return;
    }
    void route();
  }

  function openRooms() {
    history.replaceState(null, '', '#rooms');
    return route();
  }

  root.addEventListener('hashchange', hashChanged);
  var resizeTimer;
  root.addEventListener('resize', function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(drawCharts, 150);
  });
  root.addEventListener('pagehide', function () {
    if (stopWatching) stopWatching();
    stopWatching = null;
  });
  root.addEventListener('pageshow', function (event) {
    if (event.persisted && !(dirtyEvaluation && dirtyEvaluation())) void route();
  });
  if ('serviceWorker' in navigator &&
      (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    var hadController = Boolean(navigator.serviceWorker.controller);
    var interacted = false;
    ['pointerdown', 'keydown', 'input'].forEach(function (type) {
      root.addEventListener(type, function () { interacted = true; }, { capture: true, once: true });
    });
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      var now = Date.now();
      try {
        var storage = root.sessionStorage;
        var lastReload = Number(storage.getItem('investlab.updated') ?? NaN);
        if (!root.InvestLab.format.shouldReloadOnUpdate({ hadController, interacted, lastReload, now })) return;
        storage.setItem('investlab.updated', String(now));
      } catch {
        return;
      }
      location.reload();
    }, { once: true });
    root.addEventListener('load', async function () {
      try {
        await navigator.serviceWorker.register('sw.js');
        var registration = await navigator.serviceWorker.ready;
        registration.active.postMessage({ type: 'prefetch-fonts' });
      } catch {
        // オフライン用の準備に失敗しても画面は使える。
      }
    }, { once: true });
  }

  if (!location.hash && cloud && cloud.currentUser() && cloud.currentUser().teacher) void openRooms();
  else void route();
})(typeof self !== 'undefined' ? self : this);
