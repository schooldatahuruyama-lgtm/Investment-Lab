// 画面を組み立て、操作を市場・売買・保存のモジュールにつなぐ。
(function (root) {
  'use strict';
  var node = typeof module !== 'undefined' && module.exports;
  var C = node ? require('./config.js') : root.InvestLab.config;
  var D = node ? require('./data.js') : root.InvestLab.data;
  var PF = node ? require('./portfolio.js') : root.InvestLab.portfolio;

  var LIFE = node ? require('./life.js') : root.InvestLab.life;
  var F = node ? require('./format.js') : root.InvestLab.format;
  var MK = node ? require('./market.js') : root.InvestLab.market;
  var R = node ? require('./room.js') : root.InvestLab.room;
  var S = node ? require('./session.js') : root.InvestLab.session;
  var joinMessages = {
    code: '参加コードが見つかりません。先生の画面のコードをたしかめてください。',
    no: '出席番号は 1 から 99 の数字で入れてください。',
    taken: 'この番号は、ほかの端末で使われています。番号をたしかめて、合っていたら先生に伝えてください。',
    closed: 'この授業ルームは、もう使えません。',
    broken: 'この番号の記録が読めません。先生に伝えてください。',
    network: '通信できません。つながってから、もう一度ためしてください。'
  };

  function joinInput(codeText, noText) {
    var code = R.normalizeCode(codeText), no = R.parseSeatNo(noText);
    return !code ? { error: 'code' } : !no ? { error: 'no' } : { code: code, no: no };
  }

  function joinMessage(code) {
    return Object.hasOwn(joinMessages, code) ? joinMessages[code] : '参加できません。もう一度ためしてください。';
  }

  function tradeMarks(game, productId) {
    var months = new Map();
    game.trades.forEach(function (t) {
      if (t.productId !== productId) return;
      var index = t.month + C.HISTORY;
      var text = t.side === 'buy' ? '買' : '売';
      months.set(index, months.has(index) && months.get(index) !== text ? '両' : text);
    });
    return Array.from(months, function (entry) { return { index: entry[0], text: entry[1] }; });
  }

  function runOrder(side, game, market, order) {
    return (side === 'sell' ? PF.sell : PF.buy)(game, market, order);
  }

  function checkOrder(input, game, market, productId) {
    var qty = PF.parseQty(input.qtyText);
    var result = runOrder(input.side, game, market, {
      productId: productId, qty: qty, reasons: input.reasons, note: input.note
    });
    return { ok: result.ok, qty: qty, error: result.ok ? null : result.error };
  }

  function newsMonths(game, from) {
    var months = [];
    for (var m = game.month; m >= Math.max(-C.HISTORY, from); m--) months.push(m);
    return months;
  }

  function warnings(valuation, spec) {
    var texts = [];
    if (valuation.maxShare > C.CONCENTRATION_WARN) {
      texts.push('資産の ' + Math.round(valuation.maxShare * 100) + '% が「' + MK.product(valuation.maxProductId, spec).name + '」に集まっています。1 つが下がると、全体が大きく下がります。');
    }
    if (valuation.cashShare < 0.05) {
      texts.push('現金がほとんどありません。本当のくらしでは、急に必要になるお金を残しておくことが大切です。');
    }
    return texts;
  }

  function canStart(broken, clearFailed) {
    return !broken || clearFailed;
  }

  function shouldSave(clearFailed) {
    return !clearFailed;
  }

  function resetOutcome(options) {
    return !options.cleared && options.storageWorking ? 'stay' : 'setup';
  }

  function fontUrls(entries) {
    return Array.from(new Set(entries.map(function (entry) {
      return entry.name;
    }).filter(function (url) {
      return url.includes('assets/fonts/') && url.endsWith('.woff2');
    })));
  }

  function storageAction(event, current) {
    if (!current) return 'ignore';
    if (event.key === R.storeKey(current.room, current.no)) return 'reload';
    if (event.key !== S.currentKey) return 'ignore';
    try {
      var next = JSON.parse(event.newValue);
      if (next && next.room === current.room && next.no === current.no) return 'ignore';
    } catch (error) {
      return 'left';
    }
    return 'left';
  }

  function storageRecordAction(record, current) {
    if (!record) return 'ignore';
    return JSON.stringify(record.state) === JSON.stringify(current) ? 'status' : 'reload';
  }

  function syncNotice(options) {
    if (options.status === 'pending') {
      return options.memoryOnly
        ? '通信できず、この端末にも保存できません。この画面を閉じると、送っていない記録が消えます。つながるまで、この画面を開いたままにしてください。'
        : '通信できません。記録はこの端末に保存しています。つながったら送ります。';
    }
    if (options.status === 'toobig') {
      return options.memoryOnly
        ? '記録が大きくなり、先生に送れなくなりました。この端末にも保存できません。先生に伝えてください。'
        : '記録が大きくなり、先生に送れなくなりました。記録はこの端末に残っています。先生に伝えてください。';
    }
    if (options.status === 'closed') return joinMessage('closed');
    if (options.status === 'lost') return '先生が席を空けました。もう一度、参加してください。';
    if (options.status === 'left') return 'ほかのタブで授業から出ました。読み込み直してください。';
    return null;
  }

  function advanceControl(state, meta) {
    if (state.finished) return 'finished';
    if (!meta || R.canAdvance(state, meta)) return 'button';
    return meta.pace === 'student' ? 'wait-limit' : 'wait-teacher';
  }

  function metaUpdate(state, previous, next, dialogMonth) {
    var count = R.catchUp(state, next);
    var before = R.marketOptions(previous).forced;
    var after = R.marketOptions(next).forced;
    return {
      count: count,
      marketChanged: JSON.stringify(before) !== JSON.stringify(after),
      news: !state.finished && addedNews(before, after, state.month + count),
      closeDialog: !state.finished && dialogMonth != null && state.month + count > dialogMonth
    };
  }

  function addedNews(before, after, month) {
    var current = before[month] || [];
    return (after[month] || []).some(function (id) { return !current.includes(id); });
  }

  function marketBehind(state, meta) {
    return !!meta && meta.pace !== 'student' && state.month > meta.month;
  }

  function metaRetry(read, receive, fail, needed, timers) {
    var timer, reading = false, stopped = false;

    function cancel() {
      if (timer != null) timers.clearTimeout(timer);
      timer = null;
    }

    function schedule() {
      if (stopped || !needed()) cancel();
      else if (timer == null && !reading) timer = timers.setTimeout(run, 5000);
    }

    async function run() {
      cancel();
      if (stopped || reading || !needed()) return;
      reading = true;
      try {
        var meta = await read();
        if (!stopped && needed()) receive(meta);
      } catch (error) {
        if (!stopped && needed()) fail(error);
      } finally {
        reading = false;
        schedule();
      }
    }

    return { schedule: schedule, run: run, stop: function () { stopped = true; cancel(); } };
  }

  function leaveMessage(memoryOnly, pending) {
    return memoryOnly && pending
      ? 'この端末に保存できていないため、まだ送っていない記録は消えます。授業から出ますか？'
      : '授業から出ますか？記録は残り、同じコードと番号でもどれます。';
  }

  function marketProducts(meta, spec) {
    return MK.products(meta ? meta.market : spec).filter(function (p) { return !meta || R.allowed(meta, p.id); });
  }

  function newsMark(spec, news) {
    if (!spec || !spec.start) return null;
    if (news.real === 'event') return '実際のできごと';
    return news.real === 'data' ? '実際の記録から' : '架空';
  }

  function setupMode(mode) {
    var household = LIFE.isLife({ mode: mode });
    return { household: household, cashLabel: household ? 'はじめの貯金' : 'はじめの資金',
      cash: household ? 100000 : C.DEFAULT_CASH };
  }

  function budgetRows(state) {
    var row = state.life.ledger[state.life.ledger.length - 1];
    if (!row) return [];
    var amounts = LIFE.ledgerAmounts(row);
    var style = LIFE.style(state.life.style);
    var parts = style.parts;
    var detail = '家賃 ' + F.cashLabel(parts.rent) + '・食費 ' + F.cashLabel(parts.food) +
      '・光熱通信 ' + F.cashLabel(parts.utility) + '・その他 ' + F.cashLabel(parts.other);
    var rows = [['給料', row.gross]];
    if (row.bonus) rows.push(['ボーナス', row.bonus]);
    rows.push(['税金（所得税・住民税）', -amounts.tax], ['社会保険料', -amounts.insurance],
      ['生活費（' + style.label + '）', -row.living, detail]);
    if (row.event) rows.push(['できごと（' + LIFE.eventDetails(row.event).title + '）', row.event.amount]);
    if (row.interest) rows.push(['借り入れの利子', -row.interest]);
    // 利子による残高の増加も含め、現金の増減と合うようにする。
    if (row.borrowed || row.repaid || row.interest) {
      rows.push(['借り入れの増減', row.borrowed - row.repaid + row.interest]);
    }
    if (amounts.plan) rows.push(['積立で買った分', -amounts.plan]);
    rows.push(['今月の現金の増減', rows.reduce(function (sum, item) { return sum + item[1]; }, 0)]);
    return rows;
  }

  function reflectionSummary(trades) {
    var manual = trades.filter(function (t) { return !t.auto; });
    var written = manual.filter(function (t) { return t.reflection.trim(); });
    return {
      written: written,
      count: manual.length ? written.length + ' / ' + manual.length : '—（手で行った取引はありません）'
    };
  }

  function eventMessages(state) {
    var row = state.life.ledger[state.life.ledger.length - 1];
    var event = row && LIFE.eventDetails(row.event);
    var jobLoss = LIFE.eventDetails({ id: 'jobloss' });
    var start = state.life.ledger.slice(-jobLoss.months).find(function (item) {
      return item.event && item.event.id === jobLoss.id;
    });
    var remaining = start ? jobLoss.months - (state.month - start.month) - 1 : null;
    return {
      title: event ? '今月のできごと：' + event.title : '',
      body: event ? event.body + (row.event.amount ? ' ' + (row.event.amount < 0 ? '出費 ' : '収入 ') +
        F.yen(Math.abs(row.event.amount)) : '') : '',
      jobLoss: remaining === null ? '' : '給付金で、収入はふだんの 60% です（あと ' + remaining + ' か月）'
    };
  }

  function emergency(state) {
    var months = LIFE.emergencyMonths(state);
    return { months: months, width: Math.min(months / 6 * 100, 100),
      label: '生活費の ' + months + ' か月分。目安は 3 か月分' };
  }

  function planChange(state, productId, qty) {
    var plan = state.life.plan.slice();
    var index = plan.findIndex(function (item) { return item.productId === productId; });
    if (qty === 0 && index >= 0) plan.splice(index, 1);
    if (qty > 0) plan[index < 0 ? plan.length : index] = { productId: productId, qty: qty };
    if (plan.length > C.LIFE.PLAN_MAX) return { message: '積立できる商品は ' + C.LIFE.PLAN_MAX + ' つまでです。' };
    var result = LIFE.setPlan(state, plan);
    return result.ok ? result : { message: '積立の数を保存できませんでした。' };
  }

  function planSaveDisabled(qty, blocked) { return qty === 0 || blocked; }

  function saleTaxText(state, market, order, preview) {
    if (!LIFE.isLife(state) || !preview || !preview.ok) return '';
    var gain = LIFE.saleGain(state, market, order);
    if (gain <= 0) return '';
    var trades = preview.state.trades;
    return 'もうけ ' + F.yen(gain) + 'にかかる税金（約 ' + C.LIFE.GAIN_TAX_PCT + '%）: ' + F.yen(trades[trades.length - 1].tax);
  }

  function autoReason(trade) { return trade.auto ? D.AUTO_REASON.label : ''; }

  function lifeAdvanceMessages(before, after) {
    if (!LIFE.isLife(after)) return [];
    return after.life.ledger.slice(before.month).flatMap(function (row) {
      var event = LIFE.eventDetails(row.event);
      return [event ? '今月のできごと：' + event.title : '',
        row.borrowed ? '現金が足りず、' + F.yen(row.borrowed) + 'を借りました。' : ''].filter(Boolean);
    });
  }

  var api = { _test: { tradeMarks: tradeMarks, checkOrder: checkOrder, newsMonths: newsMonths, warnings: warnings,
    canStart: canStart, shouldSave: shouldSave, resetOutcome: resetOutcome, fontUrls: fontUrls, joinInput: joinInput, joinMessage: joinMessage,
    storageAction: storageAction, storageRecordAction: storageRecordAction, syncNotice: syncNotice, advanceControl: advanceControl,
    metaUpdate: metaUpdate, marketBehind: marketBehind, metaRetry: metaRetry, leaveMessage: leaveMessage, marketProducts: marketProducts,
    setupMode: setupMode, budgetRows: budgetRows, planFailures: LIFE.planFailures, reflectionSummary: reflectionSummary, eventMessages: eventMessages,
    emergency: emergency, planChange: planChange, planSaveDisabled: planSaveDisabled, saleTaxText: saleTaxText,
    autoReason: autoReason, seatLossStatus: seatLossStatus } };
  if (node) module.exports = api;
  else root.InvestLab = Object.assign(root.InvestLab || {}, { app: api });
  if (typeof document === 'undefined') return;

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
        await document.fonts.ready;
        var urls = fontUrls(performance.getEntriesByType('resource'));
        registration.active.postMessage({ type: 'cache-fonts', urls: urls });
      } catch {
        // 登録やフォントの保存に失敗しても、アプリはそのまま使える。
      }
    }, { once: true });
  }

  var L = root.InvestLab, CH = L.chart;
  var yen = F.yen, price = F.price, signYen = F.signYen, monthLabel = F.monthLabel;
  var storage;
  try { storage = root.localStorage; } catch (e) { storage = null; }
  var demo = new URLSearchParams(location.search).get('demo') === '1';
  var cloud;
  try {
    if (demo && storage) {
      cloud = L.cloud.createMemory({ storage: storage, authStorage: root.sessionStorage });
    } else if (!demo && L.cloud.configured(L.cloudConfig)) {
      cloud = L.cloud.createFirebase(L.cloudConfig);
    }
  } catch (error) {
    // 授業用の保存領域を開けなくても、1 人ではじめる画面は使える。
  }
  var store, broken, clearFailed, unavailable, hasSavedRecord, soloState;
  var game, market, classroom, sync, syncStatus, stopMeta, stopSeat, retryMeta, metaError, savesPending, newNewsMonth;
  var resumeFailed = false, joinError = '';
  var ui = { tab: 'home', productId: null, lesson: null, summary: false, dialog: null, newsFrom: 0, notice: '' };

  function loadSolo(continueGame) {
    store = L.store.create(storage);
    var loaded = store.load();
    broken = !!loaded.broken;
    clearFailed = false;
    unavailable = !!loaded.unavailable || (!broken && !store.available());
    hasSavedRecord = !!loaded.state;
    soloState = loaded.state || null;
    if (continueGame && soloState) setGame(soloState);
  }

  function setGame(state) {
    game = state;
    buildMarket();
    resetNews();
  }

  function buildMarket() {
    market = classroom
      ? MK.generateMarket(classroom.meta.seed, classroom.meta.months, R.marketOptions(classroom.meta))
      : MK.generateMarket(game.seed, game.months, MK.optionsFor(game));
  }

  function resetNews() { ui.newsFrom = game ? Math.max(0, game.month - 5) : 0; }

  function lostSeat() {
    return !!sync && (syncStatus === 'checking' || syncStatus === 'lost' || syncStatus === 'left' || syncStatus === 'closed');
  }
  function canBuy(id) {
    return classroom ? R.allowed(classroom.meta, id) : !!MK.product(id, game.market);
  }

  function marketWaiting() { return classroom && marketBehind(game, classroom.meta); }

  function stopRoomWatching() {
    if (stopMeta) stopMeta();
    if (retryMeta) retryMeta.stop();
    if (stopSeat) stopSeat();
    stopMeta = stopSeat = retryMeta = null;
  }

  function adoptRecordMeta(record) {
    var next = R.newerMeta(classroom.meta, record.meta);
    if (next === classroom.meta || !sync.setMeta(next)) return;
    classroom.meta = next;
    buildMarket();
  }

  function recordNews(previousMeta) {
    var nextMeta = classroom.meta;
    if (previousMeta === nextMeta) return;
    var update = metaUpdate(game, previousMeta, nextMeta);
    if (update.news) newNewsMonth = game.month + update.count;
  }

  function checkMarket(wasWaiting) {
    var waiting = marketWaiting();
    if (waiting && ui.dialog) ui.dialog.close();
    if (retryMeta) {
      if (waiting && !wasWaiting) void retryMeta.run();
      else retryMeta.schedule();
    }
    return waiting !== wasWaiting;
  }

  function watchRoomMeta(active) {
    var path = R.paths.meta(classroom.room);
    function receive(meta) {
      if (active !== sync) return;
      if (!meta || meta.closed) {
        reportSync(active, 'closed');
        return;
      }
      if (lostSeat()) return;
      if (R.validateMeta(meta).length) {
        fail({ code: 'invalid' });
        return;
      }

      var previous = classroom.meta, before = game, wasWaiting = marketWaiting();
      game = active.latest(game, adoptRecordMeta);
      // 別のタブが先に受け取った月やニュースを、遅れて届いた値で戻さない。
      if (R.newerMeta(meta, classroom.meta) === meta && active.setMeta(meta)) {
        classroom.meta = meta;
      }
      var nextMeta = classroom.meta;
      metaError = '';
      var update = metaUpdate(game, previous, nextMeta, ui.dialog && ui.dialog.month);
      if (update.marketChanged) buildMarket();
      var closedDialog = !!ui.dialog && (update.closeDialog || game.finished || marketWaiting());
      if (closedDialog) ui.dialog.close();
      if (update.count) {
        var next = game;
        for (var i = 0; i < update.count; i++) next = R.advance(next, market, nextMeta);
        save(next);
      }
      if (update.news) newNewsMonth = game.month;
      if (game.month !== before.month) resetNews();
      var waitingChanged = checkMarket(wasWaiting);
      var advanced = game.month > before.month && nextMeta.pace !== 'student';
      if (advanced && game.finished) navigate('home');
      else if (game !== before || update.marketChanged || waitingChanged || previous.month !== nextMeta.month ||
          previous.pace !== nextMeta.pace || previous.name !== nextMeta.name ||
          JSON.stringify(previous.products) !== JSON.stringify(nextMeta.products)) show(closedDialog);
      else updateNotices();
      if (advanced || update.closeDialog) announceTeacherAdvance(closedDialog, before);
    }

    function fail(error) {
      if (active !== sync) return;
      if (error.code === 'permission' || error.code === 'auth') reportSync(active, 'closed');
      else if (!lostSeat()) {
        metaError = joinMessage('network');
        retryMeta.schedule();
        updateNotices();
      }
    }

    retryMeta = metaRetry(function () { return cloud.get(path); }, receive, fail, function () {
      return active === sync && !lostSeat() && (metaError || marketWaiting());
    }, root);
    var stop = S.watchMeta(cloud, classroom.room, receive, fail);
    if (syncStatus === 'closed' || syncStatus === 'left') stop();
    else {
      stopMeta = stop;
      if (!lostSeat()) {
        if (marketWaiting()) void retryMeta.run();
        else retryMeta.schedule();
      }
    }
  }

  function announceTeacherAdvance(closedDialog, before) {
    var message = '先生が月を進めました。' + gameMonth(game.month) + 'です。';
    if (closedDialog) message += '月が進んだので、売買の画面を閉じました。';
    toast([message].concat(lifeAdvanceMessages(before, game)).join(' '));
  }

  async function seatLossStatus(cloud, path) {
    try {
      var meta = await cloud.get(path);
      return !meta || meta.closed ? 'closed' : 'lost';
    } catch (error) {
      return error.code === 'permission' || error.code === 'auth' ? 'closed' : 'lost';
    }
  }

  function reportSync(active, status) {
    if (active !== sync) return;
    if (lostSeat() && !(status === 'closed' && (syncStatus === 'checking' || syncStatus === 'lost'))) return;
    if (status === 'lost') {
      status = 'checking';
    }
    syncStatus = status;
    if (lostSeat()) {
      if (status === 'checking') {
        if (stopSeat) stopSeat();
        stopSeat = null;
        if (retryMeta) retryMeta.stop();
      } else stopRoomWatching();
      if (ui.dialog) ui.dialog.close();
      document.querySelectorAll('[data-room-action]').forEach(function (control) { control.disabled = true; });
    }
    updateNotices();
    if (status === 'checking') {
      seatLossStatus(cloud, R.paths.meta(classroom.room)).then(function (next) {
        if (active !== sync || syncStatus !== 'checking') return;
        if (next === 'closed') reportSync(active, next);
        else {
          // 遅れてルームの削除が届くことがあるので、meta の監視は続ける。
          syncStatus = next;
          updateNotices();
        }
      });
    }
  }

  function flushRoom() {
    var active = sync;
    if (active && !lostSeat() && (syncStatus === 'pending' || active.status() === 'pending')) {
      active.flush().then(function (status) { reportSync(active, status); });
    }
  }

  function enterRoom(result) {
    classroom = result;
    metaError = result.offline ? joinMessage('network') : '';
    savesPending = 0;
    newNewsMonth = null;
    setGame(result.state);
    var options = {
      room: result.room, no: result.no, storage: storage, meta: result.meta, locks: navigator.locks
    };
    if (result.localFailed) {
      options.initial = { state: result.state, pending: result.pending, syncedAt: result.syncedAt };
      options.memoryOnly = true;
    }
    sync = S.createSync(cloud, options);
    syncStatus = result.pending ? sync.status() : '';
    var active = sync;
    navigate(game.tutorialDone ? 'home' : 'learn', game.tutorialDone ? null : { lesson: 0 });
    var user = cloud.currentUser();
    var stop = S.watchSeat(cloud, result.room, result.no, user && user.uid, function () {
      reportSync(active, 'lost');
    });
    if (lostSeat()) stop();
    else stopSeat = stop;
    watchRoomMeta(active);
    if (!lostSeat() && result.pending && !result.offline) {
      active.flush().then(function (status) { reportSync(active, status); });
    }
  }

  function leaveRoom() {
    var status = sync.status();
    if (!root.confirm(leaveMessage(sync.memoryOnly(), savesPending > 0 || status === 'pending' || status === 'toobig'))) return;
    try { L.session.leave(storage); } catch (error) {
      toast('この端末に保存した参加の印を消せませんでした。');
      return;
    }
    stopRoomWatching();
    classroom = sync = game = market = null;
    resumeFailed = false;
    joinError = '';
    loadSolo(false);
    navigate('home');
  }

  function withLatestState(action) {
    var previous = game;
    if (classroom) {
      var previousMeta = classroom.meta, wasWaiting = marketWaiting();
      game = sync.latest(game, adoptRecordMeta);
      if (game.month !== previous.month) resetNews();
      recordNews(previousMeta);
      if (checkMarket(wasWaiting) || classroom.meta !== previousMeta) show(false);
    }
    return action(game !== previous);
  }

  function save(next) {
    if (lostSeat()) return false;
    game = next;
    if (sync) {
      var active = sync;
      savesPending++;
      return active.save(next).then(function (result) {
        if (active === sync) savesPending--;
        reportSync(active, result.status);
        return result.local;
      });
    }
    soloState = next;
    var saved = shouldSave(clearFailed) && store.save(game);
    if (saved) hasSavedRecord = true;
    if (!saved && !unavailable) {
      unavailable = true;
      updateNotices();
    }
    return saved;
  }
  function navigate(tab, options) {
    options = options || {};
    ui.tab = tab;
    ui.productId = options.productId || null;
    ui.lesson = options.lesson == null ? null : options.lesson;
    ui.summary = !!options.summary;
    show(true);
  }
  function clearGame() {
    var cleared = !clearFailed && store.clear();
    if (resetOutcome({ cleared: cleared, storageWorking: hasSavedRecord && shouldSave(clearFailed) }) === 'stay') {
      toast('記録を消せなかったので、やり直せませんでした。');
      return;
    }
    if (cleared) {
      hasSavedRecord = false;
      broken = false;
    } else {
      unavailable = true;
      clearFailed = true;
    }
    game = market = soloState = null;
    navigate('home');
  }
  function restart() {
    if (root.confirm('今の記録は消えます。はじめからやり直しますか？')) clearGame();
  }
  function recordAction(cls) {
    return classroom ? button(cls, '授業から出る', leaveRoom) : button(cls, 'はじめからやり直す', restart);
  }

  function classroomAction(cls, label, click, disabled) {
    var control = button(cls, label, click, disabled || lostSeat());
    if (classroom) control.setAttribute('data-room-action', '');
    return control;
  }

  function finishTutorial(tab) {
    withLatestState(function () {
      if (!game.tutorialDone) save(Object.assign({}, game, { tutorialDone: true }));
    });
    navigate(tab);
  }

  function h(tag, attrs, kids) {
    var el = document.createElement(tag);
    if (tag === 'button') el.type = 'button';
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === 'click') el.addEventListener('click', attrs[k]);
      else if (k === 'class') el.className = attrs[k];
      else if (k === 'text') el.textContent = attrs[k];
      else if (k === 'style') el.style.cssText = attrs[k];
      else if (attrs[k] === true) el.setAttribute(k, '');
      else if (attrs[k] !== false && attrs[k] != null) el.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (c) { if (c != null) el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return el;
  }
  function button(cls, label, click, disabled) {
    return h('button', { class: cls, text: label, click: click, disabled: disabled });
  }
  function openProduct(id) { navigate('market', { productId: id }); }
  function table(headings, rows) {
    return h('table', { class: 'tbl num' }, [
      h('thead', {}, [h('tr', {}, headings.map(function (label) { return h('th', { scope: 'col', text: label }); }))]),
      h('tbody', {}, rows.map(function (row) {
        return h('tr', {}, row.map(function (value) { return h('td', { text: value }); }));
      }))
    ]);
  }
  function dataTable(label, points, display) {
    return h('details', { class: 'tablev' }, [
      h('summary', { class: 'table-toggle', text: '表で見る' }),
      table(['月', label], points.map(function (point) { return [point.label, display(point.value)]; }))
    ]);
  }
  function assetPoints() {
    return game.assetHistory.map(function (v, m) { return { label: gameMonth(m), value: v }; });
  }
  function assetChart(el) {
    CH.renderLine(el, {
      label: '資産の推移', points: assetPoints(), format: yen, minStep: 1,
      baseline: { value: game.startCash, label: setupMode(game.mode).cashLabel }
    });
  }
  function assetParts() {
    return val.byType.concat([{ name: '現金', color: '#b6bfcc', share: val.cashShare }]);
  }
  function chg(pct) {
    var change = F.change(pct);
    return h('span', { class: 'chg num ' + change.cls, text: change.text });
  }
  function risk(n) {
    var box = h('span', { class: 'risk', role: 'img', 'aria-label': 'リスク ' + n + ' / 5' });
    for (var i = 1; i <= 5; i++) box.appendChild(h('i', { class: i <= n ? 'on' : '' }));
    return h('span', {}, [box, ' ', h('span', { class: 'row-sub', text: F.riskWord(n) })]);
  }
  var charts = [];
  function chartBox(fn) { var el = h('div'); charts.push(function () { fn(el); }); return el; }
  function card(title, small, kids) {
    return h('section', { class: 'card' }, [title ? h('h2', {}, [title, small ? h('small', { text: small }) : null]) : null].concat(kids));
  }
  function gameMonth(month) { return F.datedMonth(month, game.market); }

  function sourceNote() {
    return game.market && game.market.start ? h('p', { class: 'source-note', text: F.marketSource(game.market) }) : null;
  }

  function productBadge(product) {
    return product.real ? h('span', { class: 'badge-real', text: '実際の記録' }) : null;
  }

  function productSource(product) {
    if (product.custom) return '先生が用意した価格の記録です。';
    if (product.real) return F.calendarMonth(game.market, game.month) + 'の値（月の最後の営業日）。出どころ: ヨーロッパ中央銀行の参考レート。';
  }

  function newsItem(n) {
    var tags = [];
    if (n.tags.market) tags.push('市場全体');
    n.tags.sectors.forEach(function (s) { tags.push(D.SECTORS[s]); });
    n.tags.types.forEach(function (t) { tags.push(D.type(t).name); });
    if (n.tags.productId) tags.push(MK.product(n.tags.productId, game.market).name);
    var mark = newsMark(game.market, n);
    return h('article', { class: 'news-item' }, [
      h('div', { class: 'news-meta' }, [n.real ? null : h('span', { class: 'chip', text: n.category }), mark ? h('span', { class: n.real ? 'badge-real' : 'badge-fiction', text: mark }) : null,
        h('span', { text: n.ym ? L.dataset.ymLabel(n.ym) : gameMonth(n.month) })]),
      h('h3', { class: 'news-title', text: n.title }),
      h('p', { text: n.body }),
      h('div', { class: 'news-tags', text: '関係しそうな分野：' + tags.join('・') })
    ]);
  }

  // ---- 画面 ----
  var val;

  function ledgerRow(label, amount, detail, total, signed) {
    return h('div', { class: 'ledger-row' + (total ? ' total' : '') }, [
      h('span', {}, [label, detail ? h('br') : null, detail ? h('span', { class: 'ledger-sub', text: detail }) : null]),
      h('span', { class: 'num' + (amount < 0 && !total ? ' minus' : ''), text: amount < 0 || signed ? signYen(amount) : yen(amount) })
    ]);
  }

  function eventBanner(state) {
    var messages = eventMessages(state);
    if (!messages.title && !messages.jobLoss) return null;
    return h('div', { class: 'event' }, [
      messages.title ? h('div', { class: 'event-title', text: messages.title }) : null,
      messages.body ? h('div', { text: messages.body }) : null,
      messages.jobLoss ? h('div', { text: messages.jobLoss }) : null
    ]);
  }

  function householdCards() {
    var rows = budgetRows(game);
    var reserve = emergency(game);
    var plan = game.life.plan;
    var rowsView = rows.map(function (row, index) {
      var total = index === rows.length - 1;
      return ledgerRow(row[0], row[1], row[2], total, total);
    });
    var skipped = LIFE.planFailures(game.life.ledger[game.month - 1], game.market);
    return [
      h('div', { class: 'grid-2' }, [
        card('今月の家計', game.month || (game.market && game.market.start) ? gameMonth(game.month) : null, rows.length ? [
          h('div', { class: 'ledger' }, rowsView),
          skipped.length ? h('div', {}, skipped.map(function (message) { return h('p', { class: 'hint', text: message }); })) : null
        ] : [h('p', { class: 'hint', text: '月を進めると、給料が入り、生活費が出ていきます。' })]),
        h('section', { class: 'card', style: 'display:grid;gap:12px;align-content:start' }, [
          h('h2', {}, ['生活防衛資金', h('small', { text: 'もしものときのお金' })]),
          h('div', { class: 'stat-value num', text: '現金 ' + yen(game.cash) + ' ＝ 生活費の ' + reserve.months + ' か月分' }),
          h('div', { class: 'gauge', role: 'img', 'aria-label': reserve.label }, [h('span', { style: 'width:' + reserve.width + '%' })]),
          h('div', { class: 'gauge-mark' }, ['0', '目安 3 か月分', '6 か月分'].map(function (label) { return h('span', { text: label }); })),
          h('p', { class: 'hint', text: '病気や失業にそなえて、すぐ使えるお金を生活費の 3 か月分ほど持っておくと安心、と言われます。' }),
          h('h2', { style: 'margin-top:8px' }, ['積立', h('small', { text: '毎月、決まった数を買う' })]),
          plan.length ? h('div', { class: 'ledger' }, plan.map(function (item) {
            var p = MK.product(item.productId, game.market);
            return h('div', { class: 'ledger-row' }, [h('span', { text: p.name }),
              h('span', { class: 'num', text: '毎月 ' + item.qty + ' ' + p.unit })]);
          })) : null,
          h('p', { class: 'hint', text: plan.length ? '変えるときは、マーケットで商品をえらびます。' :
            'まだ積立をしていません。マーケットで商品をえらぶと、毎月買う数を決められます。' })
        ])
      ]),
      val.debt ? h('div', { class: 'debt', role: 'status' }, [
        h('strong', { text: '借り入れがあります：' + yen(val.debt) }), '（年 ' + C.LIFE.DEBT_RATE * 100 + '% の利子が付きます）',
        h('br'), '現金が足りない月は、足りない分を借りたことになります。現金が入ると、先に返します。借り入れがある間、積立はお休みします。'
      ]) : null
    ];
  }

  function ledgerHistory(state) {
    var headings = ['月', '手取り', '生活費', 'できごと', '積立', '現金', '借り入れ'];
    return card('家計の記録', '月ごと', [h('div', { class: 'scroll-x', tabindex: '0', role: 'region', 'aria-label': '家計の記録' }, [
      h('table', { class: 'tbl' }, [
        h('thead', {}, [h('tr', {}, headings.map(function (label) { return h('th', { scope: 'col', text: label }); }))]),
        h('tbody', {}, LIFE.ledgerHistory(state).map(function (row) {
          return h('tr', {}, [
            h('td', { text: gameMonth(row.month) }),
            h('td', { class: 'num' }, [yen(row.net), row.bonus ? h('br') : null,
              row.bonus ? h('span', { class: 'ledger-sub', text: 'ボーナスをふくむ' }) : null]),
            h('td', { class: 'num', text: yen(row.living) }),
            h('td', { text: row.event ? row.event.title + (row.eventAmount ? ' ' + signYen(row.eventAmount) : '') : '—' }),
            h('td', { class: 'num', text: yen(row.plan) }),
            h('td', { class: 'num', text: row.cash === undefined ? '—' : yen(row.cash) }),
            h('td', { class: 'num', text: row.debt === undefined ? '—' : yen(row.debt) })
          ]);
        }))
      ])
    ])]);
  }

  function householdSummary() {
    var result = LIFE.summary(game, market);
    var insurance = game.life.ledger.reduce(function (sum, row) { return sum + LIFE.ledgerAmounts(row).insurance; }, 0);
    var rows = [
      ['手取りの合計', result.income],
      ['払った税金・社会保険料', result.taxPaid + result.saleTax + insurance],
      ['生活費の合計', result.living],
      ['できごとの出費', result.eventExpenses]
    ];
    if (result.eventIncome) rows.push(['できごとの収入', result.eventIncome]);
    rows.push(
      ['積立で買った合計', result.planSpent],
      ['積立で買った分の、今の価値', result.planValue]
    );
    if (result.debt) rows.push(['借り入れ', result.debt]);
    return card('お金の流れのまとめ', result.months + ' か月', [
      h('div', { class: 'ledger' }, rows.map(function (row) { return ledgerRow(row[0], row[1]); })
        .concat([ledgerRow('純資産（資産 − 借り入れ）', result.netWorth, null, true)])),
      h('p', { class: 'hint', text: '増えたか減ったかよりも、「生活のお金を確保できたか」「どう分けて、どう続けたか」をふり返りましょう。' })
    ]);
  }

  function planEditor(product, currentPrice) {
    var existing = game.life.plan.find(function (item) { return item.productId === product.id; });
    var qty = existing ? existing.qty : 0;
    var output = h('output');
    var estimate = h('span', { class: 'hint' });
    var error = h('p', { class: 'error', role: 'alert', hidden: true });
    var minus = classroomAction('', '−', function () { qty--; update(); });
    var plus = classroomAction('', '＋', function () { qty++; update(); });
    minus.setAttribute('aria-label', '1 つへらす');
    plus.setAttribute('aria-label', '1 つふやす');
    var apply = classroomAction('btn btn-primary', 'この数で積立する', function () { change(qty); });
    var remove = classroomAction('btn', '積立をやめる', function () { change(0); });

    function update() {
      var blocked = !!(lostSeat() || game.finished || marketWaiting());
      output.textContent = '毎月 ' + qty + ' ' + product.unit;
      estimate.textContent = '今の価格で 月 およそ ' + yen(currentPrice * qty);
      minus.disabled = blocked || qty === 0;
      plus.disabled = blocked || qty >= C.LIFE.PLAN_QTY_MAX;
      apply.disabled = planSaveDisabled(qty, blocked);
      remove.disabled = blocked || !existing;
      error.hidden = true;
    }

    function change(nextQty) {
      withLatestState(function (changed) {
        if (lostSeat() || game.finished || marketWaiting() || !canBuy(product.id)) {
          show(false);
          return;
        }
        var result = planChange(game, product.id, nextQty);
        if (result.ok) {
          save(result.state);
          show(false);
        } else {
          if (changed) show(false);
          var alert = appRoot.querySelector('[data-plan-error]');
          if (alert) {
            alert.hidden = false;
            alert.textContent = result.message;
          }
        }
      });
    }

    error.setAttribute('data-plan-error', '');
    update();
    return h('section', { class: 'card', style: 'display:grid;gap:12px;max-width:640px' }, [
      h('h2', {}, ['積立', h('small', { text: '毎月、決まった数を買う' })]),
      h('div', { class: 'stepper' }, [minus, output, plus, estimate]),
      h('div', { class: 'btn-row' }, [apply, remove]),
      error,
      h('p', { class: 'hint', text: '月が進むたびに、その月の価格で買います。現金が足りない月は買いません。価格が高い月も安い月も同じ数を買います。' })
    ]);
  }

  function home() {
    var parts = assetParts();
    var control = advanceControl(game, classroom && classroom.meta);
    var news = MK.newsAt(market, game.month);
    var household = LIFE.isLife(game);
    return [h('h1', { class: 'sr-only', text: 'ホーム' }),
      household ? eventBanner(game) : null,
      h('section', { class: 'card hero' }, [
        h('div', {}, [
          h('div', { class: 'hero-label', text: household ? '純資産' : '総資産' }),
          h('div', { class: 'hero-value num' }, [(household ? val.netWorth : val.total).toLocaleString('ja-JP'), h('small', { text: '円' })]),
          h('div', { class: 'stats' }, [
            household ? null : h('div', {}, [h('div', { class: 'stat-label', text: 'はじめからの増減' }), h('div', { class: 'stat-value num' }, [signYen(val.pnl) + '　', chg(val.returnPct)])]),
            household && val.debt ? h('div', {}, [h('div', { class: 'stat-label', text: '借り入れ' }), h('div', { class: 'stat-value num', text: yen(val.debt) })]) : null,
            h('div', {}, [h('div', { class: 'stat-label', text: '現金' }), h('div', { class: 'stat-value num', text: yen(val.cash) })])
          ])
        ]),
        h('div', {}, [
          game.finished ? h('p', { class: 'notice finish-notice', text: 'シミュレーションは終わりました。' }) : null,
          game.finished
            ? button('btn btn-primary btn-big', 'まとめを見る', function () { navigate('home', { summary: true }); })
            : control === 'button' ? classroomAction('btn btn-primary btn-big', '次の月へ進む', advance, marketWaiting())
              : h('div', { class: 'wait', text: control === 'wait-teacher'
                ? '先生が月を進めるのを待っています' : '先生が決めた月まで進みました。先生を待っています' })
        ])
      ]),
      household ? householdCards() : [],
      warnings(val, game.market).map(function (message) { return h('p', { class: 'notice', text: message }); }),
      card('今月のニュース', gameMonth(game.month), currentNewsNotice().concat(news.length ? news.map(newsItem) : [h('p', { class: 'empty', text: '今月は大きなニュースはありません。' })])),
      card('資産の推移', null, [
        chartBox(assetChart),
        dataTable(household ? '純資産' : '総資産', assetPoints(), yen)
      ]),
      card('資産の分け方', null, [
        chartBox(function (el) { CH.renderStack(el, parts); })
      ]),
      card('持っている商品', null, val.items.length ? [
        h('div', { class: 'rows' }, val.items.map(function (it) {
          var p = MK.product(it.productId, game.market);
          return h('button', { class: 'row', click: function () { openProduct(p.id); } }, [
            h('div', {}, [
              h('div', { class: 'row-name', text: p.name }),
              h('div', { class: 'row-sub num', text: D.type(p.type).name + '　' + it.qty.toLocaleString('ja-JP') + p.unit })
            ]),
            h('div', { class: 'row-right' }, [
              h('div', { class: 'row-price num', text: yen(it.value) }),
              h('div', { class: 'row-sub num' }, [signYen(it.pnl) + ' ', chg(it.pnlPct)])
            ])
          ]);
        })),
        h('p', { class: 'hint', style: 'margin-top:8px', text: '下の段は、買ったときとくらべた増減です。' })
      ] : [h('p', { class: 'empty', text: 'まだ何も持っていません。「マーケット」で商品を見てみよう。' })]),
      sourceNote(),
      h('div', {}, [recordAction('btn btn-ghost')])
    ].flat();
  }

  function advance() {
    if (lostSeat() || marketWaiting() || (classroom && !R.canAdvance(game, classroom.meta))) return;
    var month = game.month;
    withLatestState(function () {
      if (game.month > month) {
        show(false);
        focusAdvanceControl();
        return;
      }
      if (marketWaiting() || (classroom && !R.canAdvance(game, classroom.meta))) return;
      var before = game;
      var next = classroom ? R.advance(game, market, classroom.meta) : PF.advance(game, market);
      if (next === before) return;
      save(next);
      resetNews();
      show(false);
      focusAdvanceControl();
      toast([gameMonth(game.month) + 'になりました'].concat(lifeAdvanceMessages(before, game)).join(' '));
    });
  }

  function focusAdvanceControl() {
    var control = document.querySelector('.hero button:not(:disabled), .hero .wait');
    if (control && control.matches('.wait')) focusHeading(control, true);
    else if (control) control.focus();
  }

  function marketView() {
    var out = [h('h1', { class: 'page-title', text: 'マーケット' }), h('p', { class: 'lead', text: '商品をえらぶと、説明とグラフが見られます。▲▼ は前の月からの変化です。' })];
    var products = marketProducts(classroom && classroom.meta, game.market);
    D.TYPES.forEach(function (t) {
      var rows = products.filter(function (p) { return p.type === t.id; }).map(function (p) {
        var now = MK.priceAt(market, p.id, game.month);
        var source = productSource(p);
        return h('button', { class: 'row', click: function () { openProduct(p.id); } }, [
          h('div', {}, [
            h('div', { class: 'row-name', text: p.name }),
            productBadge(p),
            source ? h('div', { class: 'row-sub product-source', text: source }) : null,
            p.sector ? h('div', { class: 'row-sub', text: D.SECTORS[p.sector] }) : null
          ]),
          h('div', { class: 'row-right' }, [
            h('div', { class: 'row-price num', text: price(p, now) }),
            h('div', {}, [chg(MK.changePct(market, p.id, game.month - 1, game.month))])
          ])
        ]);
      });
      if (!rows.length) return;
      out.push(h('section', { class: 'card' }, [
        h('h2', { class: 'group-title' }, [h('span', { class: 'dot', style: 'background:' + t.color }), t.name]),
        h('p', { class: 'row-sub', text: t.desc }),
        h('div', { class: 'rows' }, rows)
      ]));
    });
    var note = sourceNote();
    if (note) out.push(note);
    return out;
  }

  function detail() {
    var p = MK.product(ui.productId, game.market);
    var t = D.type(p.type);
    var now = MK.priceAt(market, p.id, game.month);
    var hold = val.items.filter(function (it) { return it.productId === p.id; })[0];
    var points = MK.series(market, p.id, -C.HISTORY, game.month).map(function (s) {
      return { label: monthLabel(s.month), value: s.value };
    });
    var display = function (v) { return price(p, v); };
    var stock = p.type === 'stock';
    var reports = stock ? market.earnings[p.id].filter(function (r) { return r.month <= game.month; }).slice(-4).reverse() : [];
    var description = p.desc;
    if (p.type === 'deposit') {
      description += ' 今の金利は年 ' + (market.rates[game.month + market.history] * 100).toFixed(2) + '% です。';
    }
    var news = MK.newsFor(market, p.id, game.month, game.market).slice(0, 5);
    return [
      h('div', {}, [button('btn btn-ghost', '‹ マーケットにもどる', function () { navigate('market'); })]),
      h('section', { class: 'card' }, [
        h('div', { class: 'detail-head' }, [
          h('div', {}, [
            h('div', { class: 'row-sub', text: t.name + (p.sector ? '・' + D.SECTORS[p.sector] : '') }),
            h('h1', { class: 'page-title', text: p.name }),
            productBadge(p),
            h('div', {}, [h('span', { class: 'detail-price num', text: price(p, now) }), h('span', { class: 'row-sub', text: ' / 1' + p.unit + '　前の月から ' }), chg(MK.changePct(market, p.id, game.month - 1, game.month))])
          ]),
          h('div', { class: 'btn-row' }, [canBuy(p.id) ? classroomAction('btn btn-buy btn-big', '買う', function (e) { trade('buy', p, e.currentTarget); }, game.finished || marketWaiting()) : null,
            classroomAction('btn btn-sell btn-big', '売る', function (e) { trade('sell', p, e.currentTarget); }, game.finished || !hold || marketWaiting())])
        ]),
        p.real ? h('p', { class: 'hint', text: productSource(p) }) : null,
        hold ? h('p', { style: 'margin-top:12px;border-top:1px solid var(--line);padding-top:12px' }, ['持っている数 ' + hold.qty + p.unit + '　平均の買値 ' + price(p, hold.avgCost) + '　増減 ' + signYen(hold.pnl) + ' ', chg(hold.pnlPct)]) : null
      ]),
      LIFE.isLife(game) && canBuy(p.id) ? planEditor(p, now) : null,
      card('価格の推移', '「買」「売」は自分の取引', [
        chartBox(function (el) {
          CH.renderLine(el, { label: p.name + 'の価格', color: t.color, startIndex: C.HISTORY, marks: tradeMarks(game, p.id),
            points: points, format: display });
        }),
        dataTable('価格', game.market && game.market.start ? points.map(function (point, index) {
          return { label: gameMonth(index - C.HISTORY), value: point.value };
        }) : points, display)
      ]),
      h('div', { class: stock ? 'grid-2' : null }, [
        card(stock ? 'どんな会社？' : 'どんな商品？', null, [
          h('dl', { class: 'kv' }, [
            stock ? h('dt', { text: '事業' }) : null, stock ? h('dd', { text: p.business }) : null,
            h('dt', { text: '特徴' }), h('dd', { text: description }),
            h('dt', { text: 'リスク' }), h('dd', {}, [risk(p.risk)])
          ])
        ]),
        stock ? card('業績', '3 か月ごとに発表', [
          h('div', { class: 'earnings-table' }, [
            table(['発表', '売上（前の年とくらべて）', 'ようす'], reports.map(function (r) {
              return [gameMonth(r.month), F.signPct(r.growthPct), r.label];
            }))
          ]),
          h('p', { class: 'row-sub', style: 'margin-top:8px', text: '業績が良くても、株価が上がるとはかぎりません。' })
        ]) : null
      ]),
      card('関係するニュース', null, news.length ? news.map(newsItem) : [h('p', { class: 'empty', text: '関係するニュースはありません。' })])
    ];
  }

  function currentNewsNotice() {
    return classroom && newNewsMonth === game.month
      ? [h('p', { class: 'notice', role: 'status', text: '新しいニュースが出ました。' })] : [];
  }

  function newsView() {
    var out = [h('h1', { class: 'page-title', text: 'ニュース' }), h('p', { class: 'lead', text: 'ニュースを読んで、どの商品に関係しそうか考えてみよう。ニュースのとおりに価格が動くとはかぎりません。' })];
    newsMonths(game, ui.newsFrom).forEach(function (m) {
      var list = MK.newsAt(market, m);
      out.push(h('div', { class: 'month-head', text: gameMonth(m) + (m === game.month ? '（今月）' : '') }));
      var items = list.length ? list.map(newsItem) : [h('p', { class: 'row-sub', text: '大きなニュースはありませんでした。' })];
      out.push(h('section', { class: 'card' }, m === game.month ? currentNewsNotice().concat(items) : items));
    });
    if (ui.newsFrom > -C.HISTORY) {
      out.push(h('div', {}, [button('btn', 'もっと前のニュースを見る', function () {
        ui.newsFrom = Math.max(ui.newsFrom > 0 ? 0 : -C.HISTORY, ui.newsFrom - 6);
        var firstAdded = document.querySelectorAll('.month-head').length;
        show(false);
        focusHeading(document.querySelectorAll('.month-head')[firstAdded]);
      })]));
    }
    return out;
  }

  function journal() {
    var out = [h('h1', { class: 'page-title', text: '記録' }), h('p', { class: 'lead', text: '自分の判断と、そのあとの結果を見くらべよう。うまくいった・いかなかった、の両方から学べます。' })];
    if (LIFE.isLife(game)) out.push(ledgerHistory(game));
    if (!game.trades.length) out.push(h('p', { class: 'empty', text: 'まだ取引がありません。売買をすると、理由と結果がここに残ります。' }));
    game.trades.slice().reverse().forEach(function (t) {
      var p = MK.product(t.productId, game.market);
      var o = PF.tradeOutcome(game, market, t);
      var reflectionId = 'reflection-' + t.no;
      var reasonText = autoReason(t);
      var reflection = reasonText ? null : h('textarea', { id: reflectionId, maxlength: C.NOTE_MAX, placeholder: 'ここに書く' });
      if (reflection) reflection.value = t.reflection;
      var amount = t.price * t.qty;
      out.push(h('section', { class: 'card trade' }, [
        h('div', { class: 'trade-head' }, [
          h('span', { class: 'side ' + t.side, text: t.side === 'buy' ? '買った' : '売った' }),
          h('span', { class: 'trade-what', text: p.name }),
          h('span', { class: 'row-sub num', text: gameMonth(t.month) + '　' + t.qty.toLocaleString('ja-JP') + p.unit + ' × ' + price(p, t.price) + ' = ' + yen(amount) })
        ]),
        reasonText ? h('p', { class: 'row-sub', text: reasonText }) : h('div', {}, [h('div', { class: 'stat-label', text: 'そのときの理由' }), h('div', { class: 'chips', style: 'margin:4px 0' }, t.reasons.map(function (id) {
          var reason = D.REASONS.find(function (r) { return r.id === id; });
          return reason ? h('span', { class: 'chip', text: reason.label }) : null;
        })), t.note ? h('p', { class: 'quote', text: t.note }) : null]),
        h('div', { class: 'outcome num' }, o.monthsPassed === 0 ? [
          h('div', { class: 'stat-label', text: 'そのあとの値動き' }),
          h('div', { text: 'まだ月が進んでいません。' })
        ] : [
          h('div', { class: 'stat-label', text: 'そのあとの値動き（' + o.monthsPassed + 'か月）' }),
          h('div', {}, [price(p, o.thenPrice) + ' → ' + price(p, o.nowPrice) + '　', chg(o.changePct)])
        ]),
        reasonText ? null : h('div', {}, [
          h('label', { class: 'field-label', for: reflectionId, text: 'ふり返り（予想とくらべてどうだった？ 次はどうする？）' }),
          reflection,
          h('div', { class: 'btn-row', style: 'justify-content:flex-end;margin-top:6px' }, [classroomAction('btn', '保存する', async function () {
            var active = sync;
            var saved = await withLatestState(function (changed) {
              var result = save(PF.setReflection(game, t.no, reflection.value));
              if (changed) show(false);
              return result;
            });
            if (active !== sync) return;
            toast(saved ? 'ふり返りを保存しました' : 'この端末には保存できませんでした。画面を閉じると消えます。');
          })])
        ])
      ]));
    });
    return out;
  }

  function lessons() {
    var list = LIFE.isLife(game) ? D.TUTORIAL.concat(D.LIFE_LESSONS) : D.TUTORIAL;
    return game.market && game.market.start ? list.concat(D.RECORDED_LESSON) : list;
  }

  function learn() {
    return [
      h('h1', { class: 'page-title', text: 'まなぶ' }),
      h('p', { class: 'lead', text: 'はじめての人は 1 から順に読もう。いつでも読み直せます。' }),
      h('div', { class: 'lesson-list' }, lessons().map(function (l, i) {
        return h('button', { class: 'lesson-card', click: function () { navigate('learn', { lesson: i }); } }, [h('span', { class: 'lesson-no', text: String(i + 1) }), h('span', {}, [h('span', { class: 'row-name', text: l.title }), h('br'), h('span', { class: 'row-sub', text: l.lead })])]);
      })),
      card('ことばの説明', null, [h('dl', { class: 'glossary' }, [].concat.apply([], D.GLOSSARY.map(function (g) { return [h('dt', { text: g.term }), h('dd', { text: g.desc })]; })))]),
      classroom ? recordAction('btn btn-ghost') : button('btn btn-ghost', 'はじめの画面へ', function () {
        game = market = null;
        navigate('home');
      })
    ];
  }

  function lesson() {
    var i = ui.lesson;
    var list = lessons();
    var l = list[i];
    var last = i === list.length - 1;
    return [
      game.tutorialDone ? null : h('div', {}, [button('btn', 'とばしてホームへ', function () { finishTutorial('home'); })]),
      h('div', {}, [button('btn btn-ghost', '‹ まなぶ にもどる', function () { navigate('learn'); })]),
      h('section', { class: 'card' }, [
        h('div', { class: 'row-sub', text: 'ステップ ' + (i + 1) + ' / ' + list.length }),
        h('h1', { class: 'page-title', text: l.title }),
        h('p', { class: 'lead', style: 'margin-bottom:12px', text: l.lead }),
        h('div', { class: 'lesson-body' }, l.body.map(function (b) { return h('p', { text: b }); }).concat(l.point ? [h('p', { class: 'point', text: l.point })] : [])),
        h('div', { class: 'btn-row', style: 'justify-content:space-between;margin-top:16px' }, [button('btn', '‹ 前へ', function () { navigate('learn', { lesson: i - 1 }); }, i === 0),
          button('btn btn-primary', last ? 'マーケットを見る' : '次へ ›', function () {
            if (last) finishTutorial('market');
            else navigate('learn', { lesson: i + 1 });
          })])
      ])
    ];
  }

  function summary() {
    var household = LIFE.isLife(game);
    var counts = PF.reasonCounts(game);
    var max = Math.max.apply(null, counts.map(function (c) { return c.count; }).concat([1]));
    var parts = assetParts();
    var reflections = reflectionSummary(game.trades);
    var written = reflections.written;
    return [
      h('h1', { class: 'page-title', text: 'まとめ' }),
      game.market && game.market.start ? h('p', { class: 'hint', text: F.marketName(game.market) + '・' + gameMonth(game.month) }) : null,
      sourceNote(),
      h('p', { class: 'lead', text: game.months + ' か月のシミュレーションが終わりました。大切なのは金額の大きさではなく、どう考えて、何を学んだかです。' }),
      h('section', { class: 'card' }, [
        h('h2', { text: 'あなたの取り組み' }),
        h('div', { class: 'stats' }, [
          h('div', {}, [h('div', { class: 'stat-label', text: '取引の回数' }), h('div', { class: 'stat-value num', text: game.trades.length + ' 回' })]),
          h('div', {}, [h('div', { class: 'stat-label', text: '持っている商品の種類' }), h('div', { class: 'stat-value num', text: val.byType.length + ' 種類' })]),
          h('div', {}, [h('div', { class: 'stat-label', text: 'ふり返りを書いた数' }), h('div', { class: 'stat-value num', text: reflections.count })])
        ])
      ]),
      household ? householdSummary() : null,
      card('えらんだ理由', '取引のときにえらんだ回数', [
        h('div', { class: 'bar-list' }, counts.map(function (c) {
          return h('div', { class: 'bar-item' }, [h('span', { text: c.label }), h('span', { class: 'bar-track' }, [h('span', { style: 'width:' + (c.count / max * 100) + '%' })]), h('span', { class: 'num', text: c.count + ' 回' })]);
        }))
      ]),
      card('資産の分け方（最後の月）', null, [chartBox(function (el) { CH.renderStack(el, parts); })]),
      card('資産の推移', (household ? '参考：最後の純資産 ' + yen(val.netWorth) : '参考：最後の総資産 ' + yen(val.total)), [
        chartBox(assetChart),
        dataTable(household ? '純資産' : '総資産', assetPoints(), yen)
      ]),
      card('考えてみよう', null, [h('ul', { class: 'questions' }, [
        'いちばん「予想どおり」だった判断と、「予想とちがった」判断はどれですか。それはなぜですか。',
        'ニュースは価格の動きにどのくらい役に立ちましたか。',
        'もう一度やるなら、資産の分け方をどう変えますか。',
        '本当のお金だったら、生活に必要なお金はどのくらい残しておきますか。'
      ].map(function (q) { return h('li', { text: q }); }))]),
      written.length ? card('書いたふり返り', null, written.slice().reverse().map(function (t) {
        return h('div', { class: 'trade' }, [
          h('div', { class: 'row-sub', text: MK.product(t.productId, game.market).name + '　' + gameMonth(t.month) }),
          h('p', { class: 'quote', text: t.reflection })
        ]);
      })) : null,
      h('div', { class: 'btn-row' }, [
        button('btn', 'ホームにもどる', function () { navigate('home'); }),
        button('btn', '記録を見る', function () { navigate('journal'); }),
        recordAction('btn btn-primary')
      ])
    ];
  }

  function setup() {
    function choice(name, value, label, small, checked) {
      return h('label', { class: 'choice' }, [h('input', { type: 'radio', name: name, value: value, checked: checked }), h('span', {}, [label, small ? h('small', { text: small }) : null])]);
    }
    function field(label, input, hint) {
      return h('label', { class: 'field' }, [h('span', { class: 'field-label', text: label }), input,
        hint ? h('span', { class: 'hint', text: hint }) : null]);
    }
    function styleChoices(name, title) {
      var pay = LIFE.income({ mode: 'saving' }, 1, []);
      return h('div', {}, [
        h('span', { class: 'field-label', text: title }),
        h('div', { class: 'choices' }, C.LIFE.STYLES.map(function (style) {
          return choice(name, style.id, style.label, '月 ' + F.cashLabel(style.living), style.id === C.LIFE.DEFAULT_STYLE);
        })),
        h('p', { class: 'hint', text: '給料は月 ' + F.cashLabel(pay.gross) + 'からはじまります。税金などを引いた手取りは、およそ ' +
          F.cashLabel(Math.round(pay.net / 1000) * 1000) + 'です（学習用の、おおよその数字です）。' })
      ]);
    }

    var locked = !cloud || resumeFailed;
    var code = h('input', { class: 'input input-code', autocapitalize: 'characters', autocomplete: 'off', disabled: locked });
    var no = h('input', { class: 'input input-no num', inputmode: 'numeric', autocomplete: 'off', disabled: locked });
    var submit = h('button', { class: 'btn btn-primary btn-big', type: 'submit', text: '参加する', disabled: locked });
    var errorBox = h('p', { class: 'error', role: 'alert', text: joinError, hidden: !joinError });
    var joining = false;
    function showError(message) {
      joinError = errorBox.textContent = message;
      errorBox.hidden = !message;
    }
    var joinForm = h('form', { class: 'card', style: 'display:grid;gap:16px' }, [
      h('h2', { text: '授業に参加する' }),
      !cloud ? h('p', { class: 'notice', text: '授業ルームは、まだ準備ができていません。' }) : null,
      field('参加コード（先生が見せる 6 文字）', code),
      field('出席番号', no, '名前は入力しません。'),
      errorBox,
      resumeFailed ? button('btn', '授業から出る', leaveRoom) : submit
    ]);
    function chooseStyle() {
      return new Promise(function (resolve) {
        var styles = styleChoices('room-style', 'くらし方（毎月の生活費）');
        function finish(style) {
          styleCard.remove();
          joinForm.style.display = 'grid';
          resolve(style);
        }
        var startRoom = button('btn btn-primary btn-big', 'このくらし方ではじめる', function () {
          finish(styles.querySelector('input:checked').value);
        });
        var back = button('btn', 'もどる', function () { finish(null); });
        var styleCard = card('くらし方をえらぶ', null, [styles, startRoom, back]);
        styleCard.style.cssText = 'display:grid;gap:16px';
        joinForm.style.display = 'none';
        joinForm.after(styleCard);
        styles.querySelector('input:checked').focus();
      });
    }
    joinForm.addEventListener('submit', async function (event) {
      event.preventDefault();
      if (submit.disabled) return;
      var input = joinInput(code.value, no.value);
      if (input.error) {
        showError(joinMessage(input.error));
        (input.error === 'code' ? code : no).focus();
        return;
      }
      showError('');
      joining = true;
      code.disabled = no.disabled = submit.disabled = soloButton.disabled = true;
      var start = joinForm.parentElement.querySelector('[data-solo-start]');
      if (start) start.disabled = true;
      try {
        var result = await L.session.join(cloud, { code: input.code, no: input.no, storage: storage, chooseStyle: chooseStyle });
        if (result) {
          enterRoom(result);
          return;
        }
      } catch (error) {
        showError(joinMessage(error.code));
      }
      joining = false;
      code.disabled = no.disabled = submit.disabled = soloButton.disabled = false;
      if (start) start.disabled = picker.read() === null || !canStart(broken, clearFailed);
      if (result === null) no.focus();
    });

    var soloButton = button('btn', soloState ? '続きから' : '期間と資金をえらぶ', function () {
      if (soloState) {
        setGame(soloState);
        navigate(soloState.tutorialDone ? 'home' : 'learn', soloState.tutorialDone ? null : { lesson: 0 });
        return;
      }
      soloButton.hidden = true;
      soloChoices.hidden = false;
      soloChoices.querySelector('input[name="mode"]:checked').focus();
    }, resumeFailed);
    function soloMonths() { return Number(periodChoices.querySelector('input:checked').value); }
    var intro = h('p', { class: 'notice' });
    var introText = 'これは学習用のシミュレーションです。本物のお金は使いません。';
    var fictionIntro = '出てくる会社や商品は、すべて架空のものです。';
    intro.textContent = introText + fictionIntro;
    var picker = F.marketPicker(h, soloMonths, function (spec) {
      intro.textContent = introText + (spec === undefined ? fictionIntro : '');
      startButton.disabled = joining || spec === null || !canStart(broken, clearFailed);
    });
    var startStatus = h('div', { role: 'status' });
    var startButton = button('btn btn-primary btn-big', 'はじめる', async function () {
      var spec = picker.read();
      if (startButton.disabled || spec === null) return;
      var months = soloMonths();
      var cash = Number(document.querySelector('input[name="cash"]:checked').value);
      var mode = soloChoices.querySelector('input[name="mode"]:checked').value;
      var style = soloStyles.querySelector('input:checked').value;
      if (spec && spec.kind === 'real') {
        var controls = Array.from(soloChoices.querySelectorAll('input')).concat([code, no, submit]);
        var enabled = controls.filter(function (control) { return !control.disabled; });
        enabled.forEach(function (control) { control.disabled = true; });
        startButton.disabled = true;
        startButton.textContent = '記録をたしかめています…';
        startStatus.textContent = startButton.textContent;
        spec = await L.dataset.fetchLatestSpec(root, months);
        if (!startButton.isConnected) return;
        enabled.forEach(function (control) { control.disabled = false; });
      }
      var next = PF.newGame({ seed: L.rng.randomSeed(), months: months, cash: cash, mode: mode, style: style, market: spec });
      setGame(next);
      save(next);
      navigate('learn', { lesson: 0 });
    }, !canStart(broken, clearFailed));
    startButton.setAttribute('data-solo-start', '');
    var cashHeading = h('span', { class: 'field-label', text: 'はじめの資金' });
    var soloStyles = styleChoices('solo-style', 'くらし方（毎月の生活費）');
    soloStyles.hidden = true;
    var modeChoices = h('div', {}, [
      h('span', { class: 'field-label', text: 'なにを体験する？' }),
      h('div', { class: 'choices' }, [
        choice('mode', 'invest', '投資を体験する', 'はじめの資金で売買', true),
        choice('mode', 'saving', '資産形成', '給料から貯金と積立', false),
        choice('mode', 'life', '人生設計', '病気や失業などのできごとも', false)
      ])
    ]);
    modeChoices.addEventListener('change', function () {
      var settings = setupMode(modeChoices.querySelector('input:checked').value);
      var wasHousehold = !soloStyles.hidden;
      soloStyles.hidden = !settings.household;
      cashHeading.textContent = settings.cashLabel;
      if (wasHousehold !== settings.household) {
        soloChoices.querySelector('input[name="cash"][value="' + settings.cash + '"]').checked = true;
      }
    });
    var periodChoices = h('div', {}, [h('span', { class: 'field-label', text: '期間（1 回進めると 1 か月たちます）' }),
      h('div', { class: 'choices' }, C.PERIODS.map(function (months) { return choice('period', months, F.periodLabel(months), months + ' 回', months === C.DEFAULT_PERIOD); }))]);
    periodChoices.addEventListener('change', picker.update);
    var soloChoices = h('div', { class: 'field', hidden: true }, [
      modeChoices, soloStyles, periodChoices, picker.element,
      h('div', {}, [cashHeading, h('div', { class: 'choices' }, C.CASHES.map(function (cash) { return choice('cash', cash, F.cashLabel(cash), null, cash === C.DEFAULT_CASH); }))]),
      startButton, startStatus
    ]);
    return [h('div', { class: 'setup', style: 'display:grid;gap:16px' }, [
      h('h1', { class: 'page-title', text: '投資を体験してみよう' }),
      intro,
      demo ? h('p', { class: 'notice', text: '練習用です。授業の記録は、この端末の中だけに保存されます。' }) : null,
      joinForm,
      h('section', { class: 'card', style: 'display:grid;gap:12px' }, [
        h('h2', { text: '1 人ではじめる' }),
        h('p', { class: 'hint', text: '授業とは別に、この端末だけで練習します。記録はこの端末の中だけに保存されます。' }),
        soloButton, soloChoices
      ]),
      h('p', { style: 'text-align:center' }, [h('a', { class: 'linkish', href: 'teacher.html' + (demo ? '?demo=1' : ''), rel: 'noopener', text: '先生の画面へ' })])
    ])];
  }

  var TABS = [
    ['home', '<path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/>', 'ホーム'],
    ['market', '<path d="M4 19h16M5 15l4-5 4 3 6-8"/>', 'マーケット'],
    ['news', '<path d="M5 5h14v14H5zM8 9h8M8 12.5h8M8 16h5"/>', 'ニュース'],
    ['journal', '<path d="M6 4h9l3 3v13H6zM9 10h6M9 13.5h6M9 17h3"/>', '記録'],
    ['learn', '<path d="M12 6c-2-1.5-5-1.5-8 0v12c3-1.5 6-1.5 8 0 2-1.5 5-1.5 8 0V6c-3-1.5-6-1.5-8 0zM12 6v12"/>', 'まなぶ']
  ];

  function trade(side, p, opener) {
    if (ui.dialog || lostSeat() || marketWaiting() || (side === 'buy' && !canBuy(p.id))) return;
    clearToast();
    var dialog = { side: side, productId: p.id, no: PF.nextNo(game), month: game.month };
    dialog.close = close;
    dialog.update = update;
    ui.dialog = dialog;
    var buying = side === 'buy';
    var verb = buying ? '買う' : '売る';
    var hold = game.holdings[p.id];
    var max = buying ? PF.maxBuy(game, market, p.id) : Math.min(hold.qty, C.MAX_QTY);
    var qtyInput = h('input', { id: 'trade-qty', class: 'qty-input', inputmode: 'numeric', value: '1' });
    var note = h('textarea', { id: 'trade-note', maxlength: C.NOTE_MAX, placeholder: '例：円高のニュースを読んで、原料を安く買えると思ったから。' });
    var checks = D.REASONS.map(function (r) { return h('input', { type: 'checkbox', value: r.id }); });
    var tax = !buying && LIFE.isLife(game) ? h('p', { class: 'hint', hidden: true }) : null;
    var amount = h('span');
    var cash = h('span');
    var counter = h('div', { class: 'counter' });
    var error = h('div', { class: 'error', 'aria-live': 'polite' });
    var confirm = button('btn btn-' + side + ' btn-big', 'この内容で' + verb, submit);
    var minus = h('button', { class: 'btn', text: '−', 'aria-label': '1 へらす', click: function () { step(-1); } });
    var plus = h('button', { class: 'btn', text: '＋', 'aria-label': '1 ふやす', click: function () { step(1); } });
    var sheet = h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'trade-title' }, [
      h('h2', { id: 'trade-title' }, [h('span', { class: 'side ' + side, text: verb }), ' ' + p.name]),
      h('div', {}, [
        h('label', { class: 'field-label', for: 'trade-qty', text: '数量（' + p.unit + '）　最大 ' + max.toLocaleString('ja-JP') + p.unit + (buying ? 'まで買えます' : 'まで売れます') }),
        h('div', { class: 'qty' }, [minus, qtyInput, plus])
      ]),
      h('div', { class: 'calc num' }, [
        calcRow('1' + p.unit + 'の価格', h('span', { text: price(p, MK.priceAt(market, p.id, game.month)) })),
        buying ? null : calcRow('持っている数', h('span', { text: hold.qty.toLocaleString('ja-JP') + p.unit })),
        buying ? null : calcRow('平均の買値', h('span', { text: price(p, hold.cost / hold.qty) })),
        calcRow(verb + '金額', amount, 'total'),
        tax,
        calcRow(buying ? '買ったあとの現金' : '売ったあとの現金', cash)
      ]),
      h('div', {}, [
        h('span', { class: 'field-label', text: (buying ? 'なぜ買いますか？' : 'なぜ売りますか？') + '（1 つ以上えらぶ）' }),
        h('div', { class: 'reasons' }, D.REASONS.map(function (r, i) {
          return h('label', { class: 'reason' }, [checks[i], r.label]);
        }))
      ]),
      h('div', {}, [
        h('label', { class: 'field-label', for: 'trade-note', text: 'くわしい理由（書くと、あとでふり返りやすくなります）' }),
        note, counter
      ]),
      error,
      h('div', { class: 'btn-row', style: 'justify-content:flex-end' }, [button('btn', 'やめる', close), confirm])
    ]);
    var overlay = h('div', { class: 'overlay' }, [sheet]);
    var app = document.querySelector('.app');
    if (classroom) confirm.setAttribute('data-room-action', '');
    overlay.addEventListener('click', function (e) { if (e.target === overlay) close(); });
    overlay.addEventListener('input', update);
    overlay.addEventListener('keydown', handleKeys);
    app.inert = true;
    app.after(overlay);
    update();
    qtyInput.focus();

    function calcRow(label, value, cls) {
      return h('div', { class: cls }, [h('span', { text: label }), value]);
    }
    function input() {
      return {
        side: side, qtyText: qtyInput.value, note: note.value,
        reasons: checks.filter(function (check) { return check.checked; }).map(function (check) { return check.value; })
      };
    }
    function orderErrorText(code) {
      if (code === 'trades') return '取引の数が上限（1,000 件）に達しました。これ以上は売買できません。';
      return F.errorText(code, side);
    }
    function update() {
      var form = input();
      var checked = checkOrder(form, game, market, p.id);
      var qty = checked.qty;
      var preview;
      if (qty !== null) {
        // 理由を入力する前も、売買と同じ関数で現金の変化を確認する。
        preview = runOrder(side, game, market, { productId: p.id, qty: qty, reasons: [D.REASONS[0].id] });
      }
      if (tax) {
        tax.textContent = saleTaxText(game, market, { productId: p.id, qty: qty }, preview);
        tax.hidden = !tax.textContent;
      }
      var validAmount = preview && preview.ok;
      amount.textContent = qty === null ? '―' : yen(MK.priceAt(market, p.id, game.month) * qty);
      cash.textContent = validAmount ? yen(preview.state.cash) : '―';
      counter.textContent = note.value.length + ' / ' + C.NOTE_MAX;
      confirm.disabled = !checked.ok || lostSeat() || marketWaiting() || (buying && !canBuy(p.id));
      error.textContent = checked.ok ? '' : orderErrorText(checked.error);
      minus.disabled = max < 1 || qty === 1;
      plus.disabled = max < 1 || qty >= max;
    }
    function step(delta) {
      var qty = PF.parseQty(qtyInput.value);
      qtyInput.value = String(Math.max(1, Math.min(max, qty === null ? 1 : qty + delta)));
      update();
    }
    function close() {
      ui.dialog = null;
      overlay.remove();
      document.querySelector('.app').inert = false;
      var control = opener.isConnected ? opener : document.querySelector('.detail-head .btn-' + side);
      if (control && !control.disabled) control.focus();
      else focusHeading(document.querySelector('main h1'), true);
    }
    async function submit() {
      if (ui.dialog !== dialog || lostSeat() || marketWaiting() || (buying && !canBuy(p.id))) return;
      var form = input();
      var order;
      var active = sync;
      var saved = withLatestState(function () {
        if (ui.dialog !== dialog || marketWaiting() || (buying && !canBuy(p.id))) return;
        if (classroom && game.month !== dialog.month) {
          close();
          show(false);
          toast('月が変わりました。もう一度たしかめてください。');
          return;
        }
        order = {
          productId: dialog.productId, qty: PF.parseQty(form.qtyText), reasons: form.reasons,
          note: form.note, no: classroom ? PF.nextNo(game) : dialog.no
        };
        var result = runOrder(dialog.side, game, market, order);
        if (!result.ok) {
          error.textContent = orderErrorText(result.error);
          return;
        }
        return save(result.state);
      });
      if (saved === undefined) return;
      close();
      show(false);
      var replacement = document.querySelector('.detail-head .btn-' + side);
      if (!replacement || replacement.disabled) replacement = document.querySelector('.detail-head .btn-buy:not(:disabled)');
      if (replacement) replacement.focus();
      else focusHeading(document.querySelector('main h1'), true);
      var local = await saved;
      if (active !== sync || game.month !== dialog.month) return;
      toast(p.name + 'を ' + order.qty.toLocaleString('ja-JP') + p.unit + (buying ? '買いました。' : '売りました。') +
        (local ? '理由は「記録」に残りました。' : 'この端末には保存できていません。'));
    }
    function handleKeys(e) {
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
      }
      if (e.key !== 'Tab') return;
      var controls = sheet.querySelectorAll('button:not(:disabled), input, textarea');
      var first = controls[0];
      var last = controls[controls.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  }

  function updateNotices() {
    var notices = document.querySelector('.app-notices');
    if (!notices) return;
    notices.replaceChildren();
    if (classroom) {
      var memoryOnly = sync.memoryOnly();
      var message = syncNotice({ status: syncStatus, memoryOnly: memoryOnly });
      if (message) notices.appendChild(h('p', { class: 'notice', role: 'status', text: message }));
      if (metaError && !message) notices.appendChild(h('p', { class: 'notice', role: 'status', text: metaError }));
      if (memoryOnly) notices.appendChild(storageNotice());
      return;
    }
    if (resumeFailed) return;
    if (clearFailed) {
      notices.appendChild(h('p', { class: 'notice', role: 'status', text: '記録を消せませんでした。このまま遊べますが、保存はされません。' }));
    } else if (unavailable) {
      notices.appendChild(storageNotice());
    }
    if (!canStart(broken, clearFailed)) {
      notices.appendChild(h('div', { class: 'notice' }, [
        h('p', { text: '保存されていた記録を読みこめませんでした。' }),
        button('btn', '記録を消して、はじめから', clearGame)
      ]));
    }
  }

  function storageNotice() {
    return h('p', { class: 'notice', role: 'status', text: 'この端末では記録を保存できません。画面を閉じると、最初からになります。' });
  }

  function focusHeading(heading, preventScroll) {
    heading.tabIndex = -1;
    heading.focus({ preventScroll: preventScroll });
  }

  var screens = { home: home, market: marketView, news: newsView, journal: journal, learn: learn };
  var appRoot = document.getElementById('root');
  var toastTimer;
  var toastRegion = h('div', { role: 'status' });
  appRoot.after(toastRegion);
  function clearToast() {
    clearTimeout(toastTimer);
    ui.notice = '';
    toastRegion.replaceChildren();
  }
  function toast(message) {
    clearTimeout(toastTimer);
    ui.notice = message;
    toastRegion.replaceChildren(h('div', { class: 'toast', text: ui.notice }));
    toastTimer = setTimeout(clearToast, 2500);
  }

  function show(moveFocus) {
    charts = [];
    val = game ? PF.valuation(game, market) : null;
    var calendar = game ? F.calendarMonth(game.market, game.month) : '';
    var screen = !game ? setup : ui.summary ? summary : ui.productId ? detail : ui.lesson !== null ? lesson : screens[ui.tab];
    var main = h('main', { class: 'main', style: game ? '' : 'grid-column:1/-1' }, screen());
    var app = h('div', { class: 'app' }, [
      h('header', { class: 'topbar' }, [
        h('span', { class: 'brand', text: 'Investment Lab' }),
        game ? h('span', { class: calendar ? 'clock clock-dated' : 'clock' }, [
          h('strong', { text: game.month + 'か月目' + (calendar ? '・' + calendar : '') }),
          h('span', { class: 'total', text: '/ 全' + game.months + 'か月' }),
          h('span', { class: 'progress' }, [h('span', { style: 'width:' + (game.month / game.months * 100) + '%' })])
        ]) : null
      ]),
      h('div', { class: 'practice-wrap' }, [
        classroom ? h('div', { class: 'room-strip' }, [
          h('span', { text: classroom.meta.name }),
          F.marketName(classroom.meta.market) ? h('span', { text: F.marketName(classroom.meta.market) }) : null,
          h('span', { class: 'num', text: '出席番号 ' + classroom.no + ' 番' })
        ]) : null,
        h('div', { class: 'practice', text: '学習用です。本物のお金は使いません。' }),
        h('div', { class: 'app-notices' })
      ]),
      game ? h('nav', { class: 'nav', 'aria-label': 'メニュー' }, TABS.map(function (t) {
        var ico = h('span', { class: 'ico', 'aria-hidden': 'true' });
        ico.innerHTML = '<svg viewBox="0 0 24 24">' + t[1] + '</svg>';
        return h('button', { 'aria-current': t[0] === ui.tab ? 'page' : null, click: function () { navigate(t[0]); } }, [ico, h('span', { text: t[2] })]);
      })) : null,
      main
    ]);
    app.inert = !!ui.dialog;
    appRoot.replaceChildren(app);
    if (ui.dialog) ui.dialog.update();
    updateNotices();
    drawCharts();
    if (moveFocus) {
      root.scrollTo(0, 0);
      focusHeading(main.querySelector('h1'), true);
    }
  }

  function drawCharts() { charts.forEach(function (draw) { draw(); }); }
  var resizeTimer;
  root.addEventListener('resize', function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(drawCharts, 150);
  });
  root.addEventListener('storage', function (event) {
    if (event.storageArea !== storage || !classroom || lostSeat()) return;
    var action = storageAction(event, classroom);
    if (action === 'left') {
      syncStatus = 'left';
      stopRoomWatching();
      if (ui.dialog) ui.dialog.close();
      show(false);
    } else if (action === 'reload') {
      if (sync.memoryOnly()) {
        updateNotices();
        return;
      }
      var record = S.localRecord(storage, classroom.room, classroom.no, classroom.meta);
      var recordAction = storageRecordAction(record, game);
      if (recordAction === 'ignore') return;
      syncStatus = S.recordStatus(record);
      var previousMeta = classroom.meta, wasWaiting = marketWaiting();
      adoptRecordMeta(record);
      if (recordAction === 'status') {
        recordNews(previousMeta);
        if (checkMarket(wasWaiting) || classroom.meta !== previousMeta) show(false);
        else updateNotices();
        return;
      }
      var closedDialog = !!ui.dialog;
      var before = game;
      var teacherAdvanced = classroom.meta.pace !== 'student' && record.state.month > game.month;
      if (ui.dialog) ui.dialog.close();
      game = record.state;
      recordNews(previousMeta);
      checkMarket(wasWaiting);
      resetNews();
      if (teacherAdvanced) {
        if (game.finished) navigate('home');
        else show(closedDialog);
        announceTeacherAdvance(closedDialog, before);
      } else {
        show(false);
        toast('ほかのタブで記録が変わりました。新しい記録を表示します。');
      }
    }
  });
  root.addEventListener('online', function () {
    flushRoom();
    if (retryMeta) void retryMeta.run();
  });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') flushRoom();
  });
  root.setInterval(flushRoom, 30000);

  async function startApp() {
    try {
      if (cloud) {
        var result = await L.session.resume(cloud, { storage: storage });
        if (result) {
          enterRoom(result);
          return;
        }
      } else if (storage && storage.getItem(S.currentKey)) {
        resumeFailed = true;
      }
    } catch (error) {
      resumeFailed = true;
      joinError = joinMessage(error.code);
    }
    if (!resumeFailed) loadSolo(true);
    show(false);
  }

  void startApp();
})(typeof self !== 'undefined' ? self : this);
