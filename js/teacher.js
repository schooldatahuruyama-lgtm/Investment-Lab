// 先生のログイン、授業ルームと生徒の記録の画面を組み立てる。
(function (root) {
  'use strict';
  var node = typeof module !== 'undefined' && module.exports;
  var D = node ? require('./data.js') : root.InvestLab.data;
  var MK = node ? require('./market.js') : root.InvestLab.market;
  var R = node ? require('./room.js') : root.InvestLab.room;
  var F = node ? require('./format.js') : root.InvestLab.format;
  var api = { _test: { roomControls: roomControls, newsOptions: newsOptions, newsMessage: newsMessage,
    newsSelection: newsSelection, roomMonthText: roomMonthText } };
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
    var label = F.monthLabel(meta.month);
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
    return button('btn btn-ghost', text, function () { location.hash = hash; });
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

  function createForm() {
    var name = h('input', { class: 'input', name: 'name', maxlength: 30, required: true });
    var error = errorBox();
    var submit = h('button', { class: 'btn btn-primary btn-big', type: 'submit', text: 'ルームを作る' });
    var form = h('form', { class: 'card', style: 'display:grid;gap:16px' }, [
      h('h2', { text: '新しいルームを作る' }),
      field('ルームの名前', name, '生徒の画面にも出ます。生徒の名前は入れないでください。'),
      choices('months', '期間（1 回進めると 1 か月たちます）', C.PERIODS.map(function (months) {
        return [months, F.periodLabel(months), months + ' 回'];
      }), C.DEFAULT_PERIOD),
      choices('cash', 'はじめの資金', C.CASHES.map(function (cash) { return [cash, F.cashLabel(cash)]; }), C.DEFAULT_CASH),
      choices('pace', '月の進め方', [['teacher', '先生が進める', '全員が同じ月'],
        ['student', '生徒が進める', '最後まで自分で']], 'teacher'),
      choices('keep', '記録を残す期間', [['1m', '1 か月'], ['3m', '3 か月'], ['year', '年度末まで', '3月31日']], 'year'),
      error, submit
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
      submit.disabled = true;
      showError(error, '');
      var version = routeVersion;
      try {
        var created = await S.createRoom(cloud, {
          name: roomName, months: Number(fields.get('months')), cash: Number(fields.get('cash')),
          pace: fields.get('pace'), keep: fields.get('keep')
        });
        if (version === routeVersion) location.hash = '#room/' + created.room;
      } catch (failure) {
        showError(error, message(failure));
      } finally {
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

  function seatRows(room, seats, summaries) {
    var last = Math.max(0, ...Object.keys(seats).map(Number), ...Object.keys(summaries).map(Number));
    if (!last) return h('p', { class: 'empty', text: 'まだだれも参加していません。' });
    var rows = [];
    for (var no = 1; no <= last; no++) {
      var summary = summaries[no];
      var number = seats[no] || summary
        ? back('#room/' + room + '/' + no, no + ' 番') : h('span', { text: no + ' 番' });
      if (number.tagName === 'BUTTON') number.className = 'linkish num';
      var cells = summary ? [
        F.monthLabel(summary.month), summary.trades + ' 件', summary.reflections + ' 件', savedAt(summary.updatedAt)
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
    var advancing = false, forcing = false;
    var controls, current;
    var advanceError = errorBox(), newsError = errorBox();
    var month = h('div', { class: 'stat-value num' });
    var count = h('div', { class: 'stat-value num' });
    var advance = button('btn btn-primary btn-big', '全員を次の月へ進める', async function () {
      if (advance.disabled) return;
      advancing = true;
      updateButtons();
      showError(advanceError, '');
      try {
        await S.advanceTo(cloud, room, current.month + 1);
      } catch (failure) {
        showError(advanceError, message(failure));
      } finally {
        advancing = false;
        updateButtons();
      }
    });
    var lastMonth = h('p', { class: 'hint', text: '最後の月まで進みました。' });
    var teacherPace = card('月を進める', '先生が進める', [
      h('div', { class: 'stats', style: 'margin-top:0' }, [
        h('div', {}, [h('div', { class: 'stat-label', text: '今の月' }), month]),
        h('div', {}, [h('div', { class: 'stat-label', text: '参加' }), count])
      ]),
      advance, lastMonth,
      h('p', { class: 'hint', text: '進めた月は、もどせません。生徒の画面は数秒で新しい月になります。' }),
      advanceError
    ]);
    var studentPace = card('月の進め方', '生徒が進める', [
      h('p', { text: '生徒が自分で、最後の月まで進めます。' })
    ]);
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
      advance.disabled = !current || controls.finished || advancing;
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
          teacherPace.hidden = controls.student;
          studentPace.hidden = !controls.student;
          teacherPace.style.cssText = controls.student ? '' : 'display:grid;gap:12px;align-content:start';
          newsCard.hidden = controls.student;
          newsForm.hidden = controls.finished;
          newsForm.style.cssText = controls.finished ? '' : 'display:grid;gap:12px';
          newsFinished.hidden = !controls.finished;
          lastMonth.hidden = !controls.finished;
          full.hidden = !controls.full;
          var labels = roomMonthText(next);
          month.textContent = labels.progress;
          if (oldMonth !== next.month) showError(newsError, '');
          if (!controls.student && !controls.finished) {
            timing.textContent = labels.timing;
            var market = MK.generateMarket(next.seed, next.months, R.marketOptions(next));
            var news = MK.newsAt(market, next.month);
            var options = newsOptions(news);
            var selected = newsSelection(options, select.value);
            options.forEach(function (option, i) { select.options[i].disabled = option.disabled; });
            select.selectedIndex = selected;
            unavailable.hidden = selected !== -1;
            var titles = news.map(function (item) { return item.title; }).join(' / ');
            existing.textContent = 'ニュースのとおりに動くとはかぎりません。今月すでに出ているニュース: ' + (titles || 'なし');
          }
        }
      }
      updateButtons();
    }

    update(meta, 0);
    return {
      pace: h('div', {}, [teacherPace, studentPace]), news: newsCard, update: update
    };
  }

  function roomScreen(room, meta, version) {
    var error = errorBox();
    var title = heading(meta.name, [back('#rooms', 'ルームの一覧へ')]);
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
      try {
        await S.deleteRoom(cloud, room);
        if (version === routeVersion) location.hash = '#rooms';
      } catch (failure) {
        showError(error, message(failure));
        remove.disabled = false;
      }
    });
    show([title, expired, h('div', { class: 'grid-2' }, [h('section', { class: 'card code-box' }, [
      h('div', { class: 'hero-label', text: '参加コード' }), code,
      h('p', { class: 'hint', text: '生徒は、このコードと出席番号を入れて参加します。' })
    ]), actions.pace]), actions.news, card('参加の状況', '番号をおすと、その生徒の記録を見られます', [seats]),
    card('ルームを消す', null, [error, removeHint, remove])]);
    stopWatching = S.watchRoom(cloud, room, function (value) {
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
      seats.replaceChildren(seatRows(room, value.seats, value.summary));
      if (focused) {
        var next = Array.from(seats.querySelectorAll('button')).find(function (el) { return el.textContent === focused; });
        if (next) next.focus({ preventScroll: true });
      }
    }, function (failure) {
      if (version === routeVersion) showError(error, message(failure));
    });
  }

  function chartBox(draw) {
    var el = h('div');
    charts.push(function () { draw(el); });
    return el;
  }

  function tradeCard(state, market, trade) {
    var product = D.product(trade.productId);
    var outcome = L.portfolio.tradeOutcome(state, market, trade);
    return h('section', { class: 'card trade' }, [
      h('div', { class: 'trade-head' }, [
        h('span', { class: 'side ' + trade.side, text: trade.side === 'buy' ? '買った' : '売った' }),
        h('span', { class: 'trade-what', text: product.name + ' ' + trade.qty.toLocaleString('ja-JP') + product.unit }),
        h('span', { class: 'row-sub num', text: F.monthLabel(trade.month) + '・' + F.yen(trade.price * trade.qty) })
      ]),
      h('div', { class: 'chips' }, trade.reasons.map(function (id) {
        var reason = D.REASONS.find(function (item) { return item.id === id; });
        return reason ? h('span', { class: 'chip', text: reason.label }) : null;
      })),
      trade.note ? h('p', { class: 'quote', text: trade.note }) : h('p', { class: 'hint', text: '（理由の文はありません）' }),
      h('p', { class: 'row-sub', text: 'そのあとの値動き：' + F.change(outcome.changePct).text + '（' + outcome.monthsPassed + ' か月）' }),
      trade.reflection ? h('p', { class: 'quote', text: 'ふり返り：' + trade.reflection }) : null
    ]);
  }

  function studentRecord(state, meta) {
    var market = MK.generateMarket(meta.seed, meta.months, R.marketOptions(meta));
    var val = L.portfolio.valuation(state, market);
    var stats = [
      ['総資産', F.yen(val.total)], ['はじめからの増減', F.signYen(val.pnl) + '　' + F.change(val.returnPct).text]
    ].map(function (stat) {
      return h('div', {}, [h('div', { class: 'stat-label', text: stat[0] }), h('div', { class: 'stat-value num', text: stat[1] })]);
    });
    var parts = val.byType.map(function (type) { return { name: type.name, color: type.color, share: type.share }; });
    parts.push({ name: '現金', color: '#b6bfcc', share: val.cashShare });
    return [
      h('div', { class: 'grid-2' }, [
        card('資産の推移', '参考', [
          h('div', { class: 'stats', style: 'margin:0 0 10px' }, stats),
          chartBox(function (el) {
            L.chart.renderLine(el, {
              label: '資産の推移', format: F.yen,
              points: state.assetHistory.map(function (value, month) { return { label: F.monthLabel(month), value: value }; }),
              baseline: { value: state.startCash, label: 'はじめの資金' }
            });
          })
        ]),
        card('資産の分け方', null, [chartBox(function (el) { L.chart.renderStack(el, parts); })])
      ]),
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
    show([
      heading('出席番号 ' + no + ' 番', [release, back('#room/' + room, meta.name + ' へもどる')]),
      h('p', { class: 'hint', text: '「席を空ける」は、生徒が端末を替えるときに使います。記録は残り、次に入った端末が続きから使います。' }), error
    ].concat(record.state ? studentRecord(record.state, meta) : [
      h('p', { class: 'empty', text: record.broken ? 'この番号の記録が読めません。' : 'まだ記録がありません。' })
    ]));
    drawCharts();
  }

  function drawCharts() { charts.forEach(function (draw) { draw(); }); }

  async function route() {
    var version = ++routeVersion;
    if (stopWatching) stopWatching();
    stopWatching = null;
    charts = [];
    var user = cloud && cloud.currentUser();
    if (!user || !user.teacher) {
      login();
      return;
    }
    var path = /^#room\/([A-Za-z0-9]{20})(?:\/([1-9][0-9]?))?$/.exec(location.hash);
    if (!path) {
      await roomList(version);
      return;
    }

    var room = path[1];
    var fallback = back(path[2] ? '#room/' + room : '#rooms', path[2] ? 'ルームへもどる' : 'ルームの一覧へ');
    show([heading('記録を読みこんでいます。', [fallback])]);
    try {
      var meta = await cloud.get(L.room.paths.meta(room));
      if (version !== routeVersion) return;
      if (!meta || meta.owner !== user.uid) {
        show([heading('この授業ルームは、もう使えません。', [fallback])]);
      } else if (path[2]) {
        await studentScreen(room, Number(path[2]), meta, version);
      } else {
        roomScreen(room, meta, version);
      }
    } catch (error) {
      if (version === routeVersion) show([heading('授業ルーム', [fallback]), h('p', { class: 'error', role: 'alert', text: message(error) })]);
    }
  }

  function openRooms() {
    history.replaceState(null, '', '#rooms');
    return route();
  }

  root.addEventListener('hashchange', route);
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
    if (event.persisted) void route();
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

  if (cloud && cloud.currentUser() && cloud.currentUser().teacher) void openRooms();
  else void route();
})(typeof self !== 'undefined' ? self : this);
