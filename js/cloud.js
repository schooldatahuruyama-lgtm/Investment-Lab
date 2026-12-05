// Firebase と練習用の保存を同じ形で使う。
(function (root) {
  'use strict';
  var node = typeof module !== 'undefined' && module.exports;
  var room = node ? require('./room.js') : root.InvestLab.room;
  var demoKey = 'investlab.demo.v1';
  var demoAuthKey = 'investlab.demo.auth.v1';
  var authKey = 'investlab.auth.v1';
  var roomId = /^[A-Za-z0-9]{20}$/;
  var codePattern = /^[A-HJ-NP-Z2-9]{6}$/;
  var messages = {
    permission: '読み書きが許可されていません', network: '通信できません',
    auth: 'ログインできないか、ログインの期限が切れました',
    invalid: 'データの形がちがいます', config: 'Firebase の設定がありません'
  };

  function failure(code) {
    return Object.assign(new Error(messages[code]), { code: code });
  }

  function readStorage(storage, key) {
    try { return JSON.parse(storage.getItem(key)); } catch (error) { return null; }
  }

  function defaultStorage() {
    if (globalThis.localStorage) return globalThis.localStorage;
    var values = new Map();
    return {
      getItem: function (key) { return values.get(key) || null; },
      setItem: function (key, value) { values.set(key, value); },
      removeItem: function (key) { values.delete(key); }
    };
  }

  function publicUser(auth) {
    return auth ? { uid: auth.uid, teacher: auth.teacher } : null;
  }

  function sameUser(previous, user) {
    return (previous && previous.uid) === (user && user.uid);
  }

  function stopWatches(watches) {
    var active = Array.from(watches);
    active.forEach(function (watcher) { watcher.stop(); });
    active.forEach(function (watcher) {
      if (watcher.onError) watcher.onError(failure('auth'));
    });
  }

  function parts(path) {
    if (typeof path !== 'string') throw failure('invalid');
    return path.split('/').filter(Boolean);
  }
  function object(value) { return value !== null && typeof value === 'object'; }
  function own(value, key) { return Object.prototype.hasOwnProperty.call(value, key); }

  function at(tree, path) {
    return path.reduce(function (value, key) {
      return object(value) && own(value, key) ? value[key] : null;
    }, tree);
  }

  // 空の枝を消し、配列も番号をキーにした枝として扱う。
  var invalidKey = /[.#$\[\]/\u0000-\u001f\u007f]/;

  function tree(value) {
    if (value === null) return null;
    if (object(value)) {
      var result = Object.create(null);
      Object.keys(value).forEach(function (key) {
        if (invalidKey.test(key)) throw failure('invalid');
        var child = tree(value[key]);
        if (child !== null) result[key] = child;
      });
      return Object.keys(result).length ? result : null;
    }
    if (typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value)) return value;
    throw failure('invalid');
  }

  function output(value) {
    if (!object(value)) return value;
    var keys = Object.keys(value).sort();
    var array = keys.every(function (key) { return /^(0|[1-9][0-9]*)$/.test(key) && Number(key) < keys.length * 2; });
    if (array) {
      var result = Array(Math.max.apply(null, keys.map(Number)) + 1).fill(null);
      keys.forEach(function (key) { result[key] = output(value[key]); });
      return result;
    }
    return Object.fromEntries(keys.map(function (key) { return [key, output(value[key])]; }));
  }

  // Firebase は月のキーが並んでいると forced 全体も配列にして返す。
  function metaOutput(path, value) {
    var p = parts(path);
    if (p.length === 3 && p[0] === 'rooms' && p[2] === 'meta' && value && Array.isArray(value.forced)) {
      var forced = {};
      value.forced.forEach(function (ids, month) {
        if (ids !== null) forced[month] = ids;
      });
      return Object.assign({}, value, { forced: forced });
    }
    return value;
  }

  function replace(value, path, next) {
    if (!path.length) return next;
    var key = path[0];
    var child = replace(at(value, [key]), path.slice(1), next);
    if (child === null && !object(value)) return value;
    var branch = Object.assign(Object.create(null), object(value) ? value : null);
    if (child === null) delete branch[key];
    else branch[key] = child;
    return Object.keys(branch).length ? branch : null;
  }

  function canRead(db, auth, path) {
    if (!auth || !auth.uid) return false;
    var p = parts(path);
    var uid = auth.uid;
    if (p[0] === 'teachers' || p[0] === 'teacherRooms') return p[1] === uid;
    if (p[0] === 'codes') return p.length >= 2;
    if (p[0] !== 'rooms' || p.length < 3) return false;
    var base = p.slice(0, 2);
    var owner = at(db, base.concat('meta', 'owner')) === uid;
    var seat = at(db, base.concat('seats', p[3]));
    switch (p[2]) {
      case 'meta': return true;
      case 'seats': return owner || (p.length >= 4 && (seat === null || seat === uid));
      case 'students': return p.length >= 4 && (owner || seat === uid);
      case 'summary': return owner || (p.length >= 4 && seat === uid);
      case 'evals': return owner;
      default: return false;
    }
  }

  function fields(value, required, optional) {
    return object(value) && required.every(function (key) { return own(value, key); }) &&
      Object.keys(value).every(function (key) { return required.includes(key) || optional.includes(key); });
  }

  function validMeta(value, old) {
    var required = ['owner', 'name', 'code', 'seed', 'months', 'cash', 'pace', 'month', 'createdAt', 'expiresAt'];
    if (!fields(value, required, ['products', 'forced', 'closed', 'mode', 'market']) ||
        room.validateMeta(output(value)).some(function (error) { return error !== 'forced'; })) return false;
    if (own(value, 'mode') && !['saving', 'life'].includes(value.mode)) return false;
    if (old && (!room.sameMarket(value.market, old.market) || value.month < old.month || ['code', 'seed', 'months', 'cash', 'mode'].some(function (key) {
      return value[key] !== old[key];
    }))) return false;
    if (!own(value, 'forced')) return true;
    return object(value.forced) && Object.keys(value.forced).every(function (month) {
      var ids = value.forced[month];
      return /^[0-9]{1,2}$/.test(month) && object(ids) && Object.keys(ids).every(function (index) {
        return /^[0-9]$/.test(index) && typeof ids[index] === 'string' && ids[index].length <= 30;
      });
    });
  }

  function validSummary(value) {
    return fields(value, ['month', 'trades', 'reflections', 'updatedAt'], []) &&
      Number.isFinite(value.updatedAt) && ['month', 'trades', 'reflections'].every(function (key) {
        return Number.isFinite(value[key]) && value[key] >= 0 && value[key] <= (key === 'month' ? 60 : 100000);
      });
  }

  // 書く人は変更前の席と持ち主で決め、値の検査は変更後の全体で行う。
  function permits(db, auth, p, next) {
    if (!auth || !auth.uid) return false;
    var uid = auth.uid;
    var teacher = at(db, ['teachers', uid]) === true;
    if (p[0] === 'teacherRooms' && p[1] === uid) {
      var list = at(next, p.slice(0, 2));
      if (list === null) return true;
      if (!object(list)) return false;
      var keys = p.length >= 3 ? [p[2]] : Object.keys(list);
      return keys.every(function (key) { return !own(list, key) || (roomId.test(key) && list[key] === true); });
    }
    if (p[0] === 'codes' && p.length >= 2) {
      var entry = p.slice(0, 2);
      var before = at(db, entry);
      var after = at(next, entry);
      if (after === null) {
        if (!before) return false;
        var previousMeta = at(db, ['rooms', before.room, 'meta']);
        return previousMeta === null || previousMeta.owner === uid;
      }
      if (before !== null || !teacher || !codePattern.test(p[1]) ||
          !fields(after, ['room'], []) || typeof after.room !== 'string' || !roomId.test(after.room)) return false;
      var targetMeta = at(next, ['rooms', after.room, 'meta']);
      return targetMeta !== null && targetMeta.owner === uid && targetMeta.code === p[1];
    }
    if (p[0] !== 'rooms' || p.length < 2) return false;
    var base = p.slice(0, 2);
    var oldMeta = at(db, base.concat('meta'));
    var owner = oldMeta !== null && oldMeta.owner === uid;
    if (owner && p.length === 2 && at(next, base) === null) return true;
    if (p[2] === 'meta') {
      if (owner && at(next, base) === null) return true;
      var meta = at(next, base.concat('meta'));
      return meta !== null && meta.owner === uid && (oldMeta ? owner : teacher && roomId.test(p[1])) &&
        validMeta(meta, oldMeta);
    }
    if (p[2] === 'evals') return owner;
    if (p.length < 4) return false;
    var no = p[3];
    var seat = at(db, base.concat('seats', no));
    var value = at(next, p.slice(0, 4));
    switch (p[2]) {
      case 'seats':
        if (value === null) return owner;
        return /^[1-9][0-9]?$/.test(no) && seat === null && oldMeta !== null && value === uid;
      case 'students':
        if (value === null) return owner;
        return seat === uid && fields(value, ['state', 'updatedAt'], []) &&
          typeof value.state === 'string' && value.state.length <= room.STATE_MAX && Number.isFinite(value.updatedAt);
      case 'summary':
        return value === null ? owner : seat === uid && validSummary(value);
      default: return false;
    }
  }

  function hasProductsArray(path, value) {
    if (path[0] !== 'rooms' || path[2] !== 'meta') return false;
    if (path.length === 3) return object(value) && Array.isArray(value.products);
    return path.length === 4 && path[3] === 'products' && Array.isArray(value);
  }

  function canWrite(db, auth, path, value) {
    try {
      var p = parts(path);
      var current = tree(db == null ? null : db);
      return !hasProductsArray(p, value) && !p.some(function (key) { return invalidKey.test(key); }) &&
        permits(current, auth, p, replace(current, p, tree(value)));
    } catch (error) {
      return false;
    }
  }

  function writePaths(values) {
    if (!object(values) || Array.isArray(values)) throw failure('invalid');
    var entries = Object.keys(values).map(function (path) {
      var p = parts(path);
      if (p.some(function (key) { return invalidKey.test(key); })) throw failure('invalid');
      if (hasProductsArray(p, values[path])) throw failure('permission');
      return { path: p, value: tree(values[path]) };
    });
    var paths = new Set(entries.map(function (entry) { return entry.path.join('/'); }));
    if (paths.size !== entries.length || entries.some(function (entry) {
      return entry.path.some(function (key, i) { return paths.has(entry.path.slice(0, i).join('/')); });
    })) throw failure('invalid');
    return entries;
  }

  function createMemory(options) {
    options = options || {};
    var storage = options.storage || defaultStorage();
    var timers = options.timers || globalThis;
    var events = own(options, 'events') ? options.events : globalThis;
    if (!events || typeof events.addEventListener !== 'function' ||
        typeof events.removeEventListener !== 'function') events = null;
    var authStorage = options.authStorage;
    var random = options.random || room.secureRandom;
    var auth = authStorage ? readStorage(authStorage, demoAuthKey) : null;
    var watches = new Set();
    var loginVersion = 0;
    var interval;
    var listening = false;

    function db() { return readStorage(storage, demoKey); }
    function saveAuth(user) {
      if (authStorage) {
        if (user) authStorage.setItem(demoAuthKey, JSON.stringify(user));
        else authStorage.removeItem(demoAuthKey);
      }
      var previous = auth;
      auth = user;
      if (!sameUser(previous, user)) stopWatches(watches);
      return publicUser(auth);
    }
    function read(current, path) {
      if (!canRead(current, auth, path)) throw failure('permission');
      return metaOutput(path, output(at(current, parts(path))));
    }
    function storageChanged(event) {
      if (!event || event.key == null || event.key === demoKey) notify();
    }
    function stopWatching(watcher) {
      watches.delete(watcher);
      if (watches.size) return;
      if (interval !== undefined) timers.clearInterval(interval);
      interval = undefined;
      if (listening) {
        events.removeEventListener('storage', storageChanged);
        listening = false;
      }
    }
    function check(watcher, current) {
      var value;
      try { value = read(current, watcher.path); } catch (error) {
        stopWatching(watcher);
        if (watcher.onError) watcher.onError(error);
        return;
      }
      var serialized = JSON.stringify(value);
      if (watcher.last === serialized) return;
      watcher.last = serialized;
      watcher.onValue(value);
    }
    function notify() {
      if (!watches.size) return;
      var current = db();
      watches.forEach(function (watcher) { check(watcher, current); });
    }
    function watch(path, onValue, onError) {
      var watcher = { path: path, onValue: onValue, onError: onError };
      watcher.stop = function () { stopWatching(watcher); };
      watches.add(watcher);
      check(watcher, db());
      if (watches.size && interval === undefined) {
        interval = timers.setInterval(notify, 2000);
        if (events && !listening) {
          events.addEventListener('storage', storageChanged);
          listening = true;
        }
      }
      return watcher.stop;
    }
    function locked(write) {
      var locks = globalThis.navigator && globalThis.navigator.locks;
      return locks ? locks.request(demoKey, write) : write();
    }

    function write(values) {
      var entries = writePaths(values);
      var current = db();
      var next = entries.reduce(function (value, entry) {
        return replace(value, entry.path, entry.value);
      }, current);
      if (!entries.every(function (entry) { return permits(current, auth, entry.path, next); })) {
        throw failure('permission');
      }
      storage.setItem(demoKey, JSON.stringify(next));
    }
    async function update(values) {
      await locked(function () { write(values); });
      notify();
    }
    function set(path, value) { return update(Object.fromEntries([[path, value]])); }

    async function change(path, fn) {
      var p = parts(path);
      for (var attempt = 0; attempt < 5; attempt++) {
        var current = db();
        var value = read(current, path);
        var before = JSON.stringify(at(current, p));
        var next = fn(value);
        if (next === undefined) return value;
        if (next === null) throw failure('invalid');
        var written = await locked(function () {
          if (JSON.stringify(at(db(), p)) !== before) return false;
          write(Object.fromEntries([[path, next]]));
          return true;
        });
        if (written) {
          notify();
          return next;
        }
      }
      throw failure('network');
    }

    return {
      signInAnonymously: async function () {
        loginVersion++;
        if (auth && !auth.teacher) return publicUser(auth);
        return saveAuth({ uid: 'demo-' + room.makeRoomId(random), teacher: false });
      },
      signInTeacher: async function (email, password) {
        var version = ++loginVersion;
        if (typeof email !== 'string' || !email.trim() || typeof password !== 'string' || password.length < 6) {
          throw failure('auth');
        }
        var hash = 2166136261;
        var name = email.trim().toLowerCase();
        for (var i = 0; i < name.length; i++) hash = Math.imul(hash ^ name.charCodeAt(i), 16777619);
        var uid = 'teacher-' + (hash >>> 0).toString(16);
        return locked(function () {
          if (version !== loginVersion) throw failure('auth');
          storage.setItem(demoKey, JSON.stringify(replace(db(), ['teachers', uid], true)));
          return saveAuth({ uid: uid, teacher: true });
        });
      },
      signOut: async function () { loginVersion++; saveAuth(null); },
      currentUser: function () { return publicUser(auth); },
      get: async function (path) { return read(db(), path); },
      set: set, change: change, update: update, remove: function (path) { return set(path, null); }, watch: watch
    };
  }

  function configured(config) {
    return !!(config && typeof config.apiKey === 'string' && config.apiKey.trim() &&
      typeof config.databaseURL === 'string' && config.databaseURL.trim());
  }

  function createFirebase(options) {
    options = options || {};
    var storage = options.storage || defaultStorage();
    var now = options.now || Date.now;
    var timers = options.timers || globalThis;
    var fetch = options.fetch || function (url, init) { return globalThis.fetch(url, init); };
    var EventSource = own(options, 'EventSource') ? options.EventSource : globalThis.EventSource;
    var auth = readStorage(storage, authKey);
    var watches = new Set();
    var refreshing;
    var loginVersion = 0;
    var userSession = 0;
    var emailLogin = auth && (auth.teacher || signedInWithPassword(auth.idToken));

    function signedInWithPassword(idToken) {
      try {
        var payload = idToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
        return JSON.parse(globalThis.atob(payload)).firebase.sign_in_provider === 'password';
      } catch (error) {
        return false;
      }
    }

    function checkConfig() { if (!configured(options)) throw failure('config'); }
    function saveAuth(user) {
      if (user) storage.setItem(authKey, JSON.stringify(user));
      else storage.removeItem(authKey);
      var previous = auth;
      auth = user;
      if (!sameUser(previous, user)) {
        userSession++;
        stopWatches(watches);
      }
    }
    function authUrl(host, path) {
      return 'https://' + host + '/v1/' + path + '?key=' + encodeURIComponent(options.apiKey);
    }
    async function request(url, init) {
      try { return await fetch(url, init); } catch (error) { throw failure('network'); }
    }
    async function json(response) {
      try { return await response.json(); } catch (error) { throw failure('invalid'); }
    }
    function post(type, body) { return { method: 'POST', headers: { 'Content-Type': type }, body: body }; }
    function credentials(uid, teacher, idToken, refreshToken, seconds) {
      if (!uid || !idToken || !refreshToken || !Number.isFinite(Number(seconds)) || Number(seconds) <= 0) {
        throw failure('auth');
      }
      return { uid: uid, teacher: teacher, idToken: idToken, refreshToken: refreshToken, expiresAt: now() + Number(seconds) * 1000 };
    }

    async function refresh(user, signal) {
      var init = post('application/x-www-form-urlencoded',
        'grant_type=refresh_token&refresh_token=' + encodeURIComponent(user.refreshToken));
      init.signal = signal;
      var response = await request(authUrl('securetoken.googleapis.com', 'token'), init);
      if (signal.aborted || auth !== user) throw failure('auth');
      if (response.status === 400) {
        saveAuth(null);
        throw failure('auth');
      }
      if (!response.ok) throw failure(response.status >= 500 ? 'network' : 'auth');
      var body = await json(response);
      if (signal.aborted || auth !== user) throw failure('auth');
      saveAuth(credentials(body.user_id, user.teacher, body.id_token, body.refresh_token, body.expires_in));
      return auth.idToken;
    }

    function waitForToken(pending, signal) {
      pending.waiters++;
      return new Promise(function (resolve, reject) {
        function release() {
          if (signal) signal.removeEventListener('abort', abort);
          pending.waiters--;
        }
        function abort() {
          release();
          if (!pending.waiters) pending.controller.abort();
          reject(failure('network'));
        }
        if (signal) signal.addEventListener('abort', abort, { once: true });
        pending.promise.then(function (value) {
          if (signal && signal.aborted) return;
          release();
          resolve(value);
        }, function (error) {
          if (signal && signal.aborted) return;
          release();
          reject(error);
        });
      });
    }

    async function token(rejectedToken, signal) {
      checkConfig();
      if (signal && signal.aborted) throw failure('network');
      if (!auth) throw failure('auth');
      var currentSession = userSession;
      var pending = refreshing;
      if (!pending || pending.user !== auth || pending.controller.signal.aborted) {
        if (rejectedToken === undefined ? now() < auth.expiresAt - 300000 : auth.idToken !== rejectedToken) return auth.idToken;

        pending = { user: auth, controller: new AbortController(), waiters: 0 };
        refreshing = pending;
        pending.promise = refresh(pending.user, pending.controller.signal).finally(function () {
          if (refreshing === pending) refreshing = undefined;
        });
      }
      try {
        return await waitForToken(pending, signal);
      } catch (error) {
        // 同じ利用者がログインし直した場合は新しい認証情報を使う。
        if (error.code === 'auth' && currentSession === userSession && auth !== pending.user) {
          return token(rejectedToken, signal);
        }
        throw error;
      }
    }

    function url(path, idToken) {
      if (typeof path !== 'string') throw failure('invalid');
      return options.databaseURL.replace(/\/+$/, '') + '/' + parts(path).map(encodeURIComponent).join('/') +
        '.json?auth=' + encodeURIComponent(idToken);
    }

    async function database(method, path, value, signal, rejectedToken, loginToken, headers) {
      var currentSession = userSession;
      var idToken = loginToken === undefined ? await token(rejectedToken, signal) : loginToken;
      var init = { method: method };
      if (signal) init.signal = signal;
      if (value !== undefined) {
        try { init.body = JSON.stringify(value); } catch (error) { throw failure('invalid'); }
        if (init.body === undefined) throw failure('invalid');
        init.headers = { 'Content-Type': 'application/json' };
      }

      if (headers) init.headers = Object.assign({}, init.headers, headers);

      for (var attempt = 0; attempt < 2; attempt++) {
        if (currentSession !== userSession) throw failure('auth');
        if (signal && signal.aborted) throw failure('network');
        var response = await request(url(path, idToken), init);
        if (headers && (response.ok || (headers['if-match'] && response.status === 412))) return response;
        if (response.ok) return method === 'GET' ? json(response) : undefined;
        if (response.status === 401 || response.status === 403) {
          var body;
          try { body = await response.json(); } catch (error) { body = null; }
          if (loginToken === undefined && attempt === 0 && body && body.error === 'Auth token is expired') {
            if (currentSession !== userSession) throw failure('auth');
            idToken = await token(idToken, signal);
            continue;
          }
          throw failure('permission');
        }
        throw failure(response.status >= 500 ? 'network' : 'invalid');
      }
    }

    async function change(path, fn) {
      var currentSession = userSession;
      for (var attempt = 0; attempt < 5; attempt++) {
        if (currentSession !== userSession) throw failure('auth');
        var response = await database('GET', path, undefined, undefined, undefined, undefined,
          { 'X-Firebase-ETag': 'true' });
        var etag = response.headers && response.headers.get('ETag');
        if (!etag) throw failure('network');
        var value = metaOutput(path, await json(response));
        if (currentSession !== userSession) throw failure('auth');
        var next = fn(value);
        if (next === undefined) return value;
        if (next === null) throw failure('invalid');
        if (currentSession !== userSession) throw failure('auth');
        var result = await database('PUT', path, next, undefined, undefined, undefined, { 'if-match': etag });
        if (result.ok) return next;
      }
      throw failure('network');
    }

    async function signIn(method, payload, teacher) {
      checkConfig();
      var version = ++loginVersion;
      var response = await request(authUrl('identitytoolkit.googleapis.com', 'accounts:' + method),
        post('application/json', JSON.stringify(payload)));
      if (!response.ok) throw failure(response.status >= 500 ? 'network' : 'auth');
      var body = await json(response);
      if (version !== loginVersion) throw failure('auth');
      var user = credentials(body.localId, false, body.idToken, body.refreshToken, body.expiresIn);
      if (teacher) {
        var allowed = await database('GET', 'teachers/' + user.uid, undefined, undefined, undefined, user.idToken);
        if (version !== loginVersion) throw failure('auth');
        user.teacher = allowed === true;
      }
      emailLogin = teacher;
      saveAuth(user);
      if (version !== loginVersion) throw failure('auth');
      return publicUser(auth);
    }

    function watch(path, onValue, onError) {
      var stopped = false;
      var connection = new AbortController();
      var stream;
      var retry;
      var interval;
      var pollRequest;
      var failures = 0;
      var value = null;
      var last;
      var rejectedForPoll;
      var watcher = { stop: stop, onError: onError };

      function close() {
        var source = stream;
        stream = undefined;
        if (source) source.close();
      }
      function stop() {
        if (stopped) return;
        stopped = true;
        watches.delete(watcher);
        connection.abort();
        close();
        if (retry !== undefined) timers.clearTimeout(retry);
        if (interval !== undefined) timers.clearInterval(interval);
        if (pollRequest) pollRequest.abort();
      }
      function report(error) {
        if (onError) onError(error);
      }
      function end(error) {
        stop();
        report(error);
      }

      async function poll() {
        if (stopped || pollRequest) return;
        var controller = new AbortController();
        pollRequest = controller;
        try {
          var next = metaOutput(path, await database('GET', path, undefined, controller.signal, rejectedForPoll));
          rejectedForPoll = undefined;
          if (stopped) return;
          var serialized = JSON.stringify(next);
          if (serialized !== last) {
            last = serialized;
            onValue(next);
          }
        } catch (error) {
          if (!stopped) {
            if (error.code === 'permission' || error.code === 'auth') end(error);
            else report(error);
          }
        } finally {
          pollRequest = undefined;
        }
      }

      function startPolling() {
        interval = timers.setInterval(poll, 5000);
        if (last === undefined) void poll();
      }

      function reconnect(idToken, revoked) {
        close();
        failures++;
        if (failures >= 3) {
          if (revoked) rejectedForPoll = idToken;
          startPolling();
          return;
        }
        retry = timers.setTimeout(function () {
          retry = undefined;
          void connect(idToken);
        }, Math.min(1000 * Math.pow(2, failures - 1), 30000));
      }

      async function connect(rejectedToken) {
        var idToken;
        try {
          idToken = await token(rejectedToken, connection.signal);
          if (stopped) return;
          var source = new EventSource(url(path, idToken));
          stream = source;
          function receive(event) {
            if (stream !== source) return;
            try {
              var packet = JSON.parse(event.data);
              var p = parts(packet.path);
              if (event.type === 'patch' && packet.data !== null) {
                var next = value;
                Object.keys(packet.data).forEach(function (key) {
                  next = replace(next, p.concat(parts(key)), tree(packet.data[key]));
                });
                value = next;
              } else {
                value = replace(value, p, tree(packet.data));
              }
            } catch (error) {
              reconnect(idToken);
              return;
            }
            failures = 0;
            var nextValue = metaOutput(path, output(value));
            last = JSON.stringify(nextValue);
            onValue(nextValue);
          }
          source.addEventListener('put', receive);
          source.addEventListener('patch', receive);
          source.addEventListener('cancel', function () {
            if (stream === source) end(failure('permission'));
          });
          function lost() { if (stream === source) reconnect(idToken); }
          source.addEventListener('auth_revoked', function () {
            if (stream === source) reconnect(idToken, true);
          });
          source.addEventListener('error', lost);
        } catch (error) {
          if (stopped) return;
          if (['config', 'auth', 'invalid'].includes(error.code)) end(error);
          else reconnect(idToken === undefined ? rejectedToken : idToken, idToken === undefined);
        }
      }

      try {
        checkConfig();
        if (typeof path !== 'string') throw failure('invalid');
        watches.add(watcher);
        if (EventSource) void connect();
        else startPolling();
      } catch (error) {
        end(error);
      }
      return stop;
    }

    return {
      signInAnonymously: async function () {
        checkConfig();
        if (auth && !emailLogin) {
          var version = ++loginVersion;
          await token();
          if (version !== loginVersion) throw failure('auth');
          return publicUser(auth);
        }
        return signIn('signUp', { returnSecureToken: true }, false);
      },
      signInTeacher: function (email, password) {
        return signIn('signInWithPassword', { email: email, password: password, returnSecureToken: true }, true);
      },
      signOut: async function () { checkConfig(); loginVersion++; saveAuth(null); },
      currentUser: function () { checkConfig(); return publicUser(auth); },
      get: async function (path) { return metaOutput(path, await database('GET', path)); },
      set: async function (path, value) {
        checkConfig();
        if (value === undefined) throw failure('invalid');
        return value === null ? database('DELETE', path) : database('PUT', path, value);
      },
      change: change,
      update: async function (values) {
        checkConfig();
        if (!object(values) || Array.isArray(values)) throw failure('invalid');
        return database('PATCH', '', values);
      },
      remove: function (path) { return database('DELETE', path); },
      watch: watch
    };
  }

  var api = {
    configured: configured, createMemory: createMemory, createFirebase: createFirebase,
    rules: { canRead: canRead, canWrite: canWrite }
  };
  if (node) module.exports = api;
  else root.InvestLab.cloud = api;
})(typeof self !== 'undefined' ? self : this);
