// 授業への参加と、端末・サーバー間の記録を扱う。
(function (root) {
  'use strict';
  var node = typeof module !== 'undefined' && module.exports;
  var config = node ? require('./config.js') : root.InvestLab.config;
  var life = node ? require('./life.js') : root.InvestLab.life;
  var R = node ? require('./room.js') : root.InvestLab.room;
  var dataset = node ? require('./dataset.js') : root.InvestLab.dataset;
  var MK = node ? require('./market.js') : root.InvestLab.market;
  var paths = R.paths;
  var currentKey = 'investlab.room.current.v1';
  var sendQueues = new WeakMap();

  function fail(code, reason) {
    var error = Object.assign(new Error(code), { code: code });
    if (reason !== undefined) error.reason = reason;
    throw error;
  }
  function time(now) { return typeof now === 'function' ? now() : now == null ? Date.now() : now; }

  function read(storage, key) {
    try { return JSON.parse(storage.getItem(key)); } catch (error) { return null; }
  }

  function sameRoomMeta(a, b) {
    return R.sameMarket(a.market, b.market) && ['owner', 'code', 'seed', 'months', 'cash', 'createdAt', 'mode'].every(function (field) {
      return a[field] === b[field];
    });
  }

  function parseRecord(storedText, meta) {
    var record;
    try { record = JSON.parse(storedText); } catch (error) { return null; }
    if (!record || R.validateMeta(record.meta).length) return null;
    if (meta && !sameRoomMeta(meta, record.meta)) return null;
    var result = R.unpackState(R.packState(record.state), record.meta);
    return result.state ? {
      meta: record.meta, state: result.state, pending: record.pending === true,
      syncedAt: Number.isFinite(record.syncedAt) ? record.syncedAt : null
    } : null;
  }

  function localRecord(storage, room, no, meta) {
    try { return parseRecord(storage.getItem(R.storeKey(room, no)), meta); } catch (error) { return null; }
  }

  function latestState(storedText, current, meta) {
    var record = parseRecord(storedText, meta);
    return record && JSON.stringify(record.state) !== JSON.stringify(current) ? record.state : current;
  }

  function writeRecord(storage, room, no, record) {
    try {
      storage.setItem(R.storeKey(room, no), JSON.stringify(record));
      return true;
    } catch (error) {
      return false;
    }
  }

  function needsStyle(meta, record) { return life.isLife(meta) && !record; }

  async function join(cloud, options, expectedRoom) {
    var code = R.normalizeCode(options.code);
    var no = R.parseSeatNo(String(options.no));
    if (!code) fail('code');
    if (!no) fail('invalid');
    var user = await cloud.signInAnonymously();
    var entry = await cloud.get(paths.code(code));
    if (!entry || (expectedRoom && entry.room !== expectedRoom)) fail('code');
    var room = entry.room;
    var meta = await cloud.get(paths.meta(room));
    if (!meta) fail('code');
    if (meta.closed || meta.expiresAt < time(options.now)) fail('closed');
    var household = life.isLife(meta);
    var style = household ? options.style : undefined;
    if (style !== undefined && !life.style(style)) fail('invalid');
    if (household && style === undefined && options.chooseStyle &&
        needsStyle(meta, localRecord(options.storage, room, no, meta))) {
      style = await options.chooseStyle();
      if (style === null) return null;
      if (!life.style(style)) fail('invalid');
      // 選択中に、ルームの状態や席の記録が変わることがある。
      return join(cloud, Object.assign({}, options, { style: style }), room);
    }
    var remote;
    try {
      var seat = await cloud.get(paths.seat(room, no));
      if (seat && seat !== user.uid) fail('taken');
      if (!seat) {
        await cloud.set(paths.seat(room, no), user.uid);
      }
      remote = await cloud.get(paths.student(room, no));
    } catch (error) {
      if (error.code === 'permission') fail('taken');
      throw error;
    }

    var local = localRecord(options.storage, room, no, meta);
    var server = remote == null ? {} : R.unpackState(remote, meta);
    if (server.broken && !local) fail('broken');
    var serverRecord = server.state ? { state: server.state, updatedAt: remote.updatedAt } : null;
    var useLocal = local && R.choose(local, serverRecord) === 'local';
    if (useLocal) meta = R.newerMeta(meta, local.meta);
    var state = useLocal ? local.state : server.state || R.newState(meta, household ? { style: style } : undefined);
    var pending = !!(useLocal && (local.pending || server.broken || (!serverRecord && local.syncedAt !== null)));
    var syncedAt = useLocal ? local.syncedAt : serverRecord ? serverRecord.updatedAt : null;
    var saved = writeRecord(options.storage, room, no, { meta: meta, state: state, pending: pending, syncedAt: syncedAt });
    try {
      options.storage.setItem(currentKey, JSON.stringify({ room: room, no: no, code: code }));
    } catch (error) {
      saved = false;
    }
    var result = { room: room, no: no, meta: meta, state: state, pending: pending, syncedAt: syncedAt };
    if (!saved) result.localFailed = true;
    return result;
  }

  async function resume(cloud, options) {
    var current = read(options.storage, currentKey);
    if (!current) return null;
    try {
      return await join(cloud, { code: current.code, no: current.no, storage: options.storage, now: options.now }, current.room);
    } catch (error) {
      if (error.code !== 'network') throw error;
      var local = localRecord(options.storage, current.room, current.no);
      if (!local) throw error;
      return Object.assign({ room: current.room, no: current.no, offline: true }, local);
    }
  }

  function sendQueue(cloud, key) {
    if (!sendQueues.has(cloud)) sendQueues.set(cloud, new Map());
    var queues = sendQueues.get(cloud);
    if (!queues.has(key)) queues.set(key, { tail: Promise.resolve() });
    return queues.get(key);
  }

  function recordStatus(record) {
    if (!record || !record.pending) return 'sent';
    return JSON.stringify(record.state).length > R.STATE_MAX ? 'toobig' : 'pending';
  }

  function createSync(cloud, options) {
    var room = options.room, no = options.no, storage = options.storage;
    var key = R.storeKey(room, no);
    var queue = sendQueue(cloud, key);
    var memoryOnly = options.memoryOnly === true;
    var initial = memoryOnly ? options.initial : localRecord(storage, room, no, options.meta);
    var meta = options.meta || (initial && initial.meta);
    var syncedAt = initial ? initial.syncedAt : null;
    var status = recordStatus(initial);
    var currentRecord = initial;
    var sending;

    function readText() {
      try { return storage.getItem(key); } catch (error) { return undefined; }
    }

    function latest(current, onRecord) {
      var record = memoryOnly ? currentRecord : parseRecord(readText(), meta);
      if (record && onRecord) onRecord(record);
      return record && JSON.stringify(record.state) !== JSON.stringify(current) ? record.state : current;
    }

    async function send() {
      if (status === 'lost') return status;
      var entry = memoryOnly ? currentRecord : parseRecord(readText(), meta);
      status = recordStatus(entry);
      if (status !== 'pending') return status;
      var packed = R.packState(entry.state);
      try {
        packed.updatedAt = time(options.now);
        // 同じミリ秒の保存でも、直前に同期した版と区別する。
        var previous = Math.max(syncedAt === null ? -1 : syncedAt, entry.syncedAt === null ? -1 : entry.syncedAt);
        packed.updatedAt = Math.max(packed.updatedAt, previous + 1);
        var updates = {};
        updates[paths.student(room, no)] = packed;
        updates[paths.summary(room, no)] = R.summarize(entry.state, packed.updatedAt);
        await cloud.update(updates);
      } catch (error) {
        var failed = 'pending';
        if (error.code === 'permission') {
          try {
            var user = cloud.currentUser();
            var seat = await cloud.get(paths.seat(room, no));
            if (!user || seat !== user.uid) failed = 'lost';
          } catch (error) {
            // ほかの人が使っている席は読み出せない。
            if (error.code === 'permission') failed = 'lost';
          }
        }
        return status = failed;
      }

      syncedAt = packed.updatedAt;
      var stored = memoryOnly ? null : parseRecord(readText(), meta);
      if (stored) {
        var sent = JSON.stringify(stored.state) === packed.state;
        if (sent || (stored.pending && stored.syncedAt === entry.syncedAt)) {
          stored.pending = !sent;
          // 次の送信や再参加では、今回の送信時刻を基準にする。
          stored.syncedAt = syncedAt;
          if (!writeRecord(storage, room, no, stored)) {
            currentRecord = stored;
            memoryOnly = true;
          }
        }
      }
      if (currentRecord) {
        if (JSON.stringify(currentRecord.state) === packed.state) currentRecord.pending = false;
        currentRecord.syncedAt = syncedAt;
      }
      return status = recordStatus(memoryOnly ? currentRecord : stored);
    }

    function enqueue() {
      var task = queue.tail.then(function () {
        if (!options.locks) return send();
        return options.locks.request('investlab-sync-' + room + '-' + no, send);
      }).catch(function () {
        return status = 'pending';
      });
      queue.tail = sending = task;
      return task.then(function (result) {
        if (sending !== task) return sending || status;
        sending = null;
        return result;
      });
    }

    function flush() {
      if (status === 'lost') return Promise.resolve(status);
      return sending || enqueue();
    }

    async function save(state) {
      if (status === 'lost') return { local: false, status: status };
      var stored = memoryOnly ? currentRecord : parseRecord(readText(), meta);
      currentRecord = { meta: meta, state: state, pending: true, syncedAt: stored ? stored.syncedAt : syncedAt };
      var local = writeRecord(storage, room, no, currentRecord);
      memoryOnly = !local;
      return { local: local, status: await enqueue() };
    }

    function setMeta(next) {
      if (!meta || R.validateMeta(next).length || !sameRoomMeta(meta, next)) return false;
      var stored = memoryOnly ? null : parseRecord(readText(), meta);
      var record = stored || currentRecord;
      if (!record) return false;
      meta = next;
      currentRecord = Object.assign({}, record, { meta: meta });
      if (!memoryOnly && (!stored || JSON.stringify(stored.meta) !== JSON.stringify(meta)) &&
          !writeRecord(storage, room, no, currentRecord)) memoryOnly = true;
      return true;
    }

    return { save: save, setMeta: setMeta, flush: flush, latest: latest, memoryOnly: function () { return memoryOnly; }, status: function () { return status; } };
  }

  function leave(storage) { if (storage) storage.removeItem(currentKey); }

  function keepUntil(choice, now) {
    now = time(now);
    if (choice === '1m' || choice === '3m') return now + (choice === '1m' ? 31 : 92) * 86400000;
    if (choice !== 'year') fail('invalid');
    var year = new Date(now + 9 * 3600000).getUTCFullYear();
    var cutoff = Date.UTC(year, 2, 31, 14, 59, 59);
    return now <= cutoff ? cutoff : Date.UTC(year + 1, 2, 31, 14, 59, 59);
  }

  function teacher(cloud) {
    var user = cloud.currentUser();
    if (!user || !user.teacher) fail('permission');
    return user.uid;
  }

  async function createRoom(cloud, options) {
    var uid = teacher(cloud);
    var now = time(options.now);
    var random = options.random || R.secureRandom;
    var pace = options.pace === undefined ? 'teacher' : options.pace;
    if (typeof options.name !== 'string' || !['teacher', 'student', 'auto'].includes(pace)) fail('invalid');
    if (options.mode !== undefined && !config.MODES.includes(options.mode)) fail('invalid');
    if (!dataset.validateSpec(options.market, options.months).ok) fail('invalid');
    var products;
    if (options.products !== undefined) {
      var ids = R.productIds({ market: options.market });
      if (!Array.isArray(options.products) || !options.products.length ||
          Array.from(options.products).some(function (id) { return !ids.includes(id); })) fail('invalid');
      var selected = new Set(options.products);
      if (selected.size < ids.length) {
        products = Object.fromEntries(Array.from(selected, function (id) { return [id, true]; }));
      }
    }
    for (var i = 0; i < 5; i++) {
      var code = R.makeCode(random);
      if (await cloud.get(paths.code(code))) continue;
      var room = R.makeRoomId(random);
      if (await cloud.get(paths.meta(room))) continue;
      var meta = R.newMeta({
        owner: uid, name: options.name, code: code, seed: Math.floor(random() * 4294967296),
        months: options.months, cash: options.cash, pace: pace, products: products, mode: options.mode, market: options.market,
        now: now, keepUntil: keepUntil(options.keep, now)
      });
      if (R.validateMeta(meta).length) fail('invalid');
      var updates = {};
      updates[paths.code(code)] = { room: room };
      updates[paths.meta(room)] = meta;
      updates[paths.teacherRoom(uid, room)] = true;
      try {
        await cloud.update(updates);
        return { room: room, meta: meta };
      } catch (error) {
        if (error.code !== 'permission') throw error;
        if (await cloud.get(paths.code(code))) continue;
        if (meta.mode || meta.market) error.message = 'ルームを作れませんでした。先生の権限と Firebase の決まりを確認してください。';
        throw error;
      }
    }
    fail('invalid');
  }

  function validateTeacherMeta(meta, uid) {
    if (!meta) fail('code');
    if (meta.owner !== uid) fail('permission');
    if (R.validateMeta(meta).length) fail('invalid');
  }

  async function advanceTo(cloud, room, month, options) {
    var uid = teacher(cloud);
    return cloud.change(paths.meta(room), function (meta) {
      if (options && options.cancelled && options.cancelled()) fail('cancelled');
      validateTeacherMeta(meta, uid);
      if (!Number.isInteger(month) || month > meta.months) fail('invalid');
      if (month <= meta.month) return undefined;
      return Object.assign({}, meta, { month: month });
    });
  }

  async function forceNews(cloud, room, month, newsId) {
    var uid = teacher(cloud);
    return cloud.change(paths.meta(room), function (meta) {
      validateTeacherMeta(meta, uid);
      if (meta.month !== month) fail('stale');
      var result = R.addForced(meta, newsId, MK.generateMarket(meta.seed, meta.months, R.marketOptions(meta)));
      if (!result.ok) fail('invalid', result.reason);
      return Object.assign({}, meta, { forced: result.forced });
    });
  }

  function watchMeta(cloud, room, onMeta, onError) {
    return cloud.watch(paths.meta(room), function (meta) {
      if (meta === null || !R.validateMeta(meta).length) onMeta(meta);
      else if (onError) onError({ code: 'invalid' });
    }, onError);
  }

  function watchSeat(cloud, room, no, uid, onLost, onError) {
    var stopped = false;
    var unwatch = cloud.watch(paths.seat(room, no), function (value) {
      if (!stopped && (value === null || value !== uid)) onLost();
    }, function (error) {
      if (stopped) return;
      if (error.code === 'permission') onLost();
      else if (onError) onError(error);
    });
    return function () {
      stopped = true;
      unwatch();
    };
  }

  async function listRooms(cloud, now) {
    var uid = teacher(cloud);
    var index = await cloud.get(paths.teacherRooms(uid));
    var cutoff = time(now);
    var rooms = await Promise.all(Object.keys(index || {}).map(async function (room) {
      var meta = await cloud.get(paths.meta(room));
      if (!meta) {
        await cloud.remove(paths.teacherRoom(uid, room));
        return null;
      }
      return { room: room, meta: meta, expired: meta.expiresAt < cutoff };
    }));
    return rooms.filter(Boolean).sort(function (a, b) { return b.meta.createdAt - a.meta.createdAt; });
  }

  async function deleteRoom(cloud, room) {
    var uid = teacher(cloud);
    var meta = await cloud.get(paths.meta(room));
    if (!meta) fail('code');
    if (meta.owner !== uid) fail('permission');
    var updates = {};
    updates[paths.room(room)] = null;
    updates[paths.code(meta.code)] = null;
    updates[paths.teacherRoom(uid, room)] = null;
    await cloud.update(updates);
  }

  function watchRoom(cloud, room, onChange, onError) {
    var values = {};
    var watchers = [
      ['meta', paths.meta(room)], ['seats', paths.seats(room)], ['summary', paths.summaries(room)]
    ].map(function (entry) {
      return cloud.watch(entry[1], function (value) {
        values[entry[0]] = value;
        if (Object.keys(values).length !== 3) return;
        var seats = {};
        Object.keys(values.seats || {}).forEach(function (no) {
          if (values.seats[no]) seats[no] = true;
        });
        onChange({ meta: values.meta, seats: seats, summary: values.summary || {} });
      }, onError);
    });
    return function () { watchers.forEach(function (stop) { stop(); }); };
  }

  async function loadStudent(cloud, room, no, meta) {
    var record = await cloud.get(paths.student(room, no));
    return record == null ? { empty: true } : R.unpackState(record, meta);
  }

  async function loadClass(cloud, room, meta, numbers) {
    var results = new Array(numbers.length);
    var next = 0;
    async function readStudents() {
      while (next < numbers.length) {
        var index = next++;
        var no = numbers[index];
        try {
          var record = await loadStudent(cloud, room, no, meta);
          results[index] = { no: no, state: record.state || null, error: record.state ? null : record.empty ? 'empty' : 'broken' };
        } catch (error) {
          results[index] = { no: no, state: null, error: (error && error.code) || 'network' };
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(6, numbers.length) }, readStudents));
    return results;
  }

  function evalObject(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }

  function validEval(value, assess) {
    if (!evalObject(value) || !Number.isInteger(value.updatedAt) || value.updatedAt < 0 ||
        (value.comment !== undefined && typeof value.comment !== 'string')) return false;
    // Firebase は空の views を省くため、全体のメモだけの保存も受け取る。
    if (value.views === undefined) return !!value.comment;
    if (!evalObject(value.views)) return false;
    var ids = Object.keys(value.views);
    return (ids.length > 0 || !!value.comment) && ids.every(function (id) {
      var edit = value.views[id];
      return assess.VIEWS.some(function (view) { return view.id === id; }) && evalObject(edit) &&
        (edit.level !== undefined || typeof edit.memo === 'string') &&
        (edit.level === undefined || assess.LEVELS.includes(edit.level)) &&
        (edit.memo === undefined || typeof edit.memo === 'string');
    });
  }

  async function loadEvals(cloud, room) {
    var stored = await cloud.get(paths.evals(room));
    var assess = node ? require('./assess.js') : root.InvestLab.assess;
    var result = {};
    if (!stored || typeof stored !== 'object') return result;
    Object.keys(stored).forEach(function (key) {
      if (/^[1-9][0-9]?$/.test(key) && validEval(stored[key], assess)) result[key] = stored[key];
    });
    return result;
  }

  async function saveEval(cloud, room, no, value) {
    if (!Number.isInteger(no) || no < 1 || no > 99) fail('invalid');
    var uid = teacher(cloud);
    var meta = await cloud.get(paths.meta(room));
    if (!meta || meta.owner !== uid) fail('permission');
    var path = paths.eval(room, no);
    return value === null ? cloud.remove(path) : cloud.set(path, value);
  }

  function releaseSeat(cloud, room, no) { return cloud.remove(paths.seat(room, no)); }

  var api = {
    currentKey: currentKey, localRecord: localRecord, latestState: latestState, recordStatus: recordStatus, needsStyle: needsStyle, join: join, resume: resume, createSync: createSync, leave: leave, keepUntil: keepUntil,
    createRoom: createRoom, listRooms: listRooms, deleteRoom: deleteRoom, watchRoom: watchRoom,
    advanceTo: advanceTo, forceNews: forceNews, watchMeta: watchMeta, watchSeat: watchSeat,
    loadStudent: loadStudent, loadClass: loadClass, loadEvals: loadEvals, saveEval: saveEval, releaseSeat: releaseSeat
  };
  if (node) module.exports = api;
  else root.InvestLab.session = api;
})(typeof self !== 'undefined' ? self : this);
