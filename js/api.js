/**
 * api.js — GAS API通信モジュール (JSONP方式)
 * Google Workspace アカウントのGASはCORS制約があるため、
 * scriptタグ注入 (JSONP) でリダイレクト問題を回避する。
 * GAS側の doGet に callback パラメータ対応が必要。
 */
var API_URL = 'https://script.google.com/macros/s/AKfycbwjI8n86Cu1ar1IsPffyq9mboDrUNpG-SsVpFtURjP6AmCFHD3Zbw5_qcJJUksz_UDyyw/exec';

/* Same-origin SAVE RELAY (root fix for environments that block the direct
   request to script.google.com — privacy extensions, corporate/VPN filters).
   When set to your Cloudflare Worker URL (see docs/cloudflare-save-proxy.js),
   writes (saveAnswers / uploadRecording) are sent to YOUR domain, which the
   Worker forwards to GAS server-to-server — defeating domain-based blockers.
   EMPTY = disabled → behavior is 100% unchanged (direct GAS as before).
   Saves always FALL BACK to the direct method if the proxy errors, so flipping
   this on can never make saving worse than today. */
var SAVE_PROXY_URL = 'https://tck-save.nicolas-umuyashiki.workers.dev/';

var _jsonpCounter = 0;

/* POST a params object to the save relay and resolve with the parsed JSON
   response. Rejects on network error / non-2xx / unparseable body so the
   caller can fall back to the direct transport. */
function _proxyPost(params) {
  if (!SAVE_PROXY_URL || typeof fetch !== 'function') return Promise.reject(new Error('no_proxy'));
  var body = Object.keys(params).map(function (k) {
    return encodeURIComponent(k) + '=' + encodeURIComponent(params[k] == null ? '' : params[k]);
  }).join('&');
  return fetch(SAVE_PROXY_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
    body: body
  }).then(function (r) {
    if (!r.ok) throw new Error('proxy_http_' + r.status);
    return r.text();
  }).then(function (txt) {
    // GAS answers with a JSON object. Parse it; if the body is NOT a JSON
    // object (e.g. a misconfigured Worker still returning "Hello World!", or
    // an HTML error page), REJECT so the caller falls back to the direct
    // transport — never report a false success that would drop the save.
    try { var o = JSON.parse(txt); if (o && typeof o === 'object') return o; } catch (e) {}
    var m = txt && txt.match(/\{[\s\S]*\}/);
    if (m) { try { var o2 = JSON.parse(m[0]); if (o2 && typeof o2 === 'object') return o2; } catch (e2) {} }
    throw new Error('proxy_bad_response');
  });
}

/* GET via the same-origin relay (fetch → Worker → GAS). Used so LOGIN and
   READS also survive an environment that blocks script.google.com directly
   (e.g. McAfee WebAdvisor / privacy extensions — the same block that stops
   saves). Resolves with the parsed JSON; rejects on any failure so the caller
   falls back to the classic JSONP <script> request. */
function _proxyGet(url) {
  if (!SAVE_PROXY_URL || typeof fetch !== 'function') return Promise.reject(new Error('no_proxy'));
  var qIndex = url.indexOf('?');
  var qs = qIndex >= 0 ? url.slice(qIndex) : '';
  var target = SAVE_PROXY_URL.replace(/\/$/, '') + '/' + qs;
  var fetchP = fetch(target, { method: 'GET' }).then(function (r) {
    if (!r.ok) throw new Error('proxy_http_' + r.status);
    return r.text();
  }).then(function (txt) {
    // GAS returns a JSON object (plain, or — if it wraps — extractable).
    try { var o = JSON.parse(txt); if (o && typeof o === 'object') return o; } catch (e) {}
    var m = txt && txt.match(/\{[\s\S]*\}/);
    if (m) { try { var o2 = JSON.parse(m[0]); if (o2 && typeof o2 === 'object') return o2; } catch (e2) {} }
    throw new Error('proxy_bad_response');
  });
  // Bound the wait so a hung relay falls back to JSONP rather than hanging.
  var timeoutP = new Promise(function (_, reject) { setTimeout(function () { reject(new Error('proxy_timeout')); }, 12000); });
  return Promise.race([fetchP, timeoutP]);
}

// Once we detect (this session) that direct calls to script.google.com are
// blocked — a security product / extension / network filter — remember it, so
// every subsequent request goes RELAY-FIRST and the user (e.g. a McAfee user)
// isn't slowed by a doomed direct attempt on each call. Normal users never set
// this flag, so their path stays 100% unchanged.
function _relayPref() { try { return sessionStorage.getItem('tck_relay_pref') === '1'; } catch (e) { return false; } }
function _setRelayPref() { try { sessionStorage.setItem('tck_relay_pref', '1'); } catch (e) {} }

function _jsonpRequest(url) {
  if (!SAVE_PROXY_URL) return _jsonpDirect(url);
  if (_relayPref()) {
    // Known-blocked environment this session → relay first (fast), JSONP fallback.
    return _proxyGet(url).catch(function () { return _jsonpDirect(url); });
  }
  // Normal: direct first (unchanged for the 99%). If it fails — the security-
  // software case — use the relay AND remember it for the rest of the session
  // so the user gets full speed from then on.
  return _jsonpDirect(url, 9000).catch(function () {
    return _proxyGet(url).then(function (res) { _setRelayPref(); return res; });
  });
}

function _jsonpDirect(url, timeoutMs) {
  return new Promise(function(resolve, reject) {
    var cbName = '_gasCallback_' + (++_jsonpCounter) + '_' + Date.now();
    var timeout = setTimeout(function() {
      delete window[cbName];
      if (script.parentNode) script.parentNode.removeChild(script);
      reject(new Error('Request timeout'));
    }, timeoutMs || 15000);

    window[cbName] = function(data) {
      clearTimeout(timeout);
      delete window[cbName];
      if (script.parentNode) script.parentNode.removeChild(script);
      resolve(data);
    };

    var script = document.createElement('script');
    script.src = url + '&callback=' + cbName;
    script.onerror = function() {
      clearTimeout(timeout);
      delete window[cbName];
      if (script.parentNode) script.parentNode.removeChild(script);
      reject(new Error('Network error'));
    };
    document.head.appendChild(script);
  });
}

/* ============================================================
   Durable save OUTBOX — every saveAnswers payload is written to a
   localStorage queue FIRST, then transmitted. On a confirmed server
   response the item is removed; otherwise it stays and is re-sent on the
   next page load / login (flushOutbox). This guarantees a completed
   attempt is NEVER silently lost to a network blip, GAS congestion, an
   immediate page navigation, or the tab closing. Add-only — it never
   deletes history; it only ensures saves actually reach the server.
   ============================================================ */
var _OUTBOX_KEY = 'tck_outbox';
var _OUTBOX_MAX = 500;
var _flushingOutbox = false;

function _outboxRead() {
  try { return JSON.parse(localStorage.getItem(_OUTBOX_KEY) || '[]') || []; } catch (e) { return []; }
}
function _outboxWrite(arr) {
  try {
    if (arr.length > _OUTBOX_MAX) arr = arr.slice(arr.length - _OUTBOX_MAX);
    localStorage.setItem(_OUTBOX_KEY, JSON.stringify(arr));
  } catch (e) {}
}
function _outboxAdd(item) { var a = _outboxRead(); a.push(item); _outboxWrite(a); }
function _outboxRemove(id) {
  var a = _outboxRead();
  var n = a.filter(function (it) { return it && it.id !== id; });
  if (n.length !== a.length) _outboxWrite(n);
}
function _outboxUpdate(item) {
  var a = _outboxRead();
  for (var i = 0; i < a.length; i++) { if (a[i] && a[i].id === item.id) { a[i] = item; _outboxWrite(a); return; } }
}
/* Session user MAY be gone by send time (iOS suspends tabs and drops
   sessionStorage) — that used to produce unattributable empty-userId rows.
   Prefer the owner captured at ENQUEUE time. */
function _itemUser(item) {
  var u = (item && item.user && item.user.userId) ? item.user : null;
  if (!u) { try { var s = JSON.parse(sessionStorage.getItem('kickstart_user') || '{}'); if (s.userId) u = { userId: s.userId, userName: s.userName || s.name || '' }; } catch (e) {} }
  return u || { userId: '', userName: '' };
}
function _genSaveId() { return 's_' + Date.now() + '_' + Math.random().toString(36).slice(2, 9); }

/* Build + transmit ONE save payload (hybrid GET / hidden-iframe POST).
   Resolves with the server response on success; rejects on network
   failure/timeout. clientSaveId lets the server dedupe retries (optional
   GAS-side; without it a rare lost-response retry just adds a duplicate
   row, which the menu/predicted view already collapse per set). */
/* Build the saveAnswers params object (shared by the proxy + POST paths). */
function _saveParams(item) {
  var user = _itemUser(item);
  var meta = item.meta || {};
  return {
    action: 'saveAnswers',
    userId: user.userId || '', userName: user.userName || '',
    set: item.setName || '', answers: JSON.stringify(item.answers == null ? '' : item.answers),
    score: String(item.score == null ? '' : item.score),
    harderCorrect: String(meta.harderCorrect || 0),
    harderTotal: String(meta.harderTotal || 0),
    attemptNumber: String(meta.attemptNumber || 1),
    total: String(meta.total || 0),
    clientSaveId: String(item.id || '')
  };
}

/* Try the same-origin relay first (if configured), then fall back to the
   direct GET/iframe transport. The relay defeats domain-based blockers; the
   fallback guarantees we never do WORSE than today's direct method. */
function _sendSavePayload(item) {
  // Never transmit an unattributable save — without a userId the row can
  // reach the sheet but belongs to no one (empty-userId rows existed in
  // production). Keep it queued; the next flush runs with a live session.
  if (!_itemUser(item).userId) return Promise.reject(new Error('no_user'));
  if (SAVE_PROXY_URL) {
    return _proxyPost(_saveParams(item)).then(function (res) {
      if (res && res.success !== false) return res;
      return _sendSaveDirect(item);   // relay reachable but GAS said no → retry direct
    }, function () {
      return _sendSaveDirect(item);   // relay blocked/errored → direct
    });
  }
  return _sendSaveDirect(item);
}

function _sendSaveDirect(item) {
  var user = _itemUser(item);
  var meta = item.meta || {};
  var answersStr = JSON.stringify(item.answers == null ? '' : item.answers);
  var getUrl = API_URL + '?action=saveAnswers'
    + '&userId=' + encodeURIComponent(user.userId || '')
    + '&userName=' + encodeURIComponent(user.userName || '')
    + '&set=' + encodeURIComponent(item.setName || '')
    + '&answers=' + encodeURIComponent(answersStr)
    + '&score=' + encodeURIComponent(item.score == null ? '' : item.score)
    + '&harderCorrect=' + encodeURIComponent(meta.harderCorrect || 0)
    + '&harderTotal=' + encodeURIComponent(meta.harderTotal || 0)
    + '&attemptNumber=' + encodeURIComponent(meta.attemptNumber || 1)
    + '&total=' + encodeURIComponent(meta.total || 0)
    + '&clientSaveId=' + encodeURIComponent(item.id || '');
  if (getUrl.length <= 1500) return _jsonpRequest(getUrl);
  var data = {
    action: 'saveAnswers',
    userId: user.userId || '', userName: user.userName || '',
    set: item.setName || '', answers: answersStr,
    score: String(item.score == null ? '' : item.score),
    harderCorrect: String(meta.harderCorrect || 0),
    harderTotal: String(meta.harderTotal || 0),
    attemptNumber: String(meta.attemptNumber || 1),
    total: String(meta.total || 0),
    clientSaveId: String(item.id || '')
  };
  return new Promise(function (resolve, reject) {
    var name = 'gasSave_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
    var iframe = document.createElement('iframe');
    iframe.name = name; iframe.style.display = 'none';
    document.body.appendChild(iframe);
    var form = document.createElement('form');
    form.method = 'POST'; form.action = API_URL; form.target = name;
    form.enctype = 'application/x-www-form-urlencoded'; form.acceptCharset = 'UTF-8';
    form.style.display = 'none';
    Object.keys(data).forEach(function (k) {
      var inp = document.createElement('input');
      inp.type = 'hidden'; inp.name = k; inp.value = data[k];
      form.appendChild(inp);
    });
    document.body.appendChild(form);
    var done = false;
    function cleanup(result, ok) {
      if (done) return; done = true;
      setTimeout(function () {
        try { form.parentNode && form.parentNode.removeChild(form); } catch (e) {}
        try { iframe.parentNode && iframe.parentNode.removeChild(iframe); } catch (e) {}
      }, 250);
      ok ? resolve(result) : reject(new Error((result && result.error) || 'post_failed'));
    }
    // The iframe response is cross-origin and unreadable: onload proves a
    // page loaded, NOT that GAS accepted the save (a captive portal / block
    // page also fires onload). Report it as UNVERIFIED so the outbox keeps
    // the item until a verifiable channel (proxy / JSONP) confirms it —
    // clientSaveId lets the server dedupe the re-sends. A TIMEOUT is a
    // failure, not a success (it used to delete the receipt on a save that
    // may never have arrived).
    iframe.onload = function () { cleanup({ success: true, unverified: true }, true); };
    setTimeout(function () { cleanup({ success: false, error: 'post_timeout' }, false); }, 30000);
    try { form.submit(); } catch (e) { cleanup({ success: false, error: String(e) }, false); }
  });
}

/* Confirm from the SERVER that a queued save actually landed.

   Why this exists: `_sendSaveDirect` can only use the verifiable JSONP GET
   while the URL fits in 1500 chars. A long answer — an Academic Discussion or
   Email of roughly 130 words or more — exceeds that and falls back to the
   hidden-iframe POST, whose cross-origin response is unreadable. GAS receives
   and stores that save, but the client can only report it as UNVERIFIED, so
   the item stays queued. If the learner's browser also cannot reach
   SAVE_PROXY_URL (ad blockers and corporate/school filters commonly block
   *.workers.dev), NO verifiable channel exists and the item is pinned in the
   outbox forever: 保存ヘルス then flags that account permanently even though
   every answer is safely on the server, and the all-clear can never fire
   because the outbox never empties.

   So instead of trusting the transport, read the record back: if the server's
   own history already holds an attempt for this set at or after the moment
   this item was queued, the save demonstrably landed and the item can go.
   This is the same evidence `reconcileSaveHealth()` uses server-side.

   Fail-safe: when the history cannot be read we return false, so an
   unconfirmed record is still never dropped. */
var _landedAttempts = null;   // one getMyHistory read per flush run
function _confirmLanded(item) {
  if (!item || !item.setName || !item.enqueuedAt) return Promise.resolve(false);
  var queuedAt = Date.parse(item.enqueuedAt);
  if (isNaN(queuedAt)) return Promise.resolve(false);
  if (!_landedAttempts) {
    _landedAttempts = (Api && Api.getMyHistory ? Api.getMyHistory() : Promise.reject(new Error('no_api')))
      .then(function (r) { return (r && r.success && r.attempts) ? r.attempts : null; })
      .catch(function () { return null; });   // null = 確認できなかった（≠ 未保存）
  }
  return _landedAttempts.then(function (attempts) {
    if (!attempts) return false;              // 確認できない → 消さない
    var floor = queuedAt - 60000;             // 端末時計のズレを 1 分だけ許容
    for (var n = 0; n < attempts.length; n++) {
      var a = attempts[n];
      if (!a || String(a.set) !== String(item.setName)) continue;
      var t = Date.parse(a.timestamp);
      if (!isNaN(t) && t >= floor) return true;
    }
    return false;
  });
}

/* Re-send every pending save until the server confirms. Safe to call on
   every page load — staggered, guarded against concurrent runs. */
function _flushOutbox() {
  if (_flushingOutbox) return Promise.resolve();
  var u = JSON.parse(sessionStorage.getItem('kickstart_user') || '{}');
  if (!u.userId) return Promise.resolve();
  var arr = _outboxRead();
  if (!arr.length) return Promise.resolve();
  _flushingOutbox = true;
  _landedAttempts = null;   // re-read the server history on every flush run
  var i = 0;
  function step() {
    if (i >= arr.length) {
      _flushingOutbox = false;
      /* The outbox just emptied — send the all-clear NOW so 保存ヘルス stops
         showing this account. It used to wait for the load+12s / 10-min timer,
         so closing the tab before the next tick left a red row behind for
         weeks. reportSaveHealth() is a no-op unless this device had flagged. */
      if (!_outboxRead().length) { try { if (Api.reportSaveHealth) Api.reportSaveHealth(); } catch (e) {} }
      return Promise.resolve();
    }
    var item = arr[i++];
    // Legacy items predate the enqueue-time owner capture. The outbox is NEVER
    // purged on account switch (auth.js) — instead, any owner-less item is
    // stamped there with the LEAVING account. So an item still owner-less here
    // was enqueued in the current session — attach the current user so the row
    // is attributed correctly.
    if ((!item.user || !item.user.userId) && u.userId) {
      item.user = { userId: u.userId, userName: u.userName || u.name || '' };
      _outboxUpdate(item);
    }
    item.tries = (item.tries || 0) + 1;
    _outboxUpdate(item);
    return _sendSavePayload(item).then(function (res) {
      var okVerified = res && res.success !== false && !res.unverified;
      // Remove ONLY on a VERIFIED server ack. An UNVERIFIED (iframe) ack keeps
      // the item queued for a verifiable re-send — clientSaveId dedupes on the
      // server. We NEVER drop an unconfirmed record on a try-count: a completed
      // record must never be discarded while it might still be unsaved (owner
      // requirement). It simply keeps retrying on every load until the server
      // confirms it — idempotent, so re-sends can't create duplicates.
      if (okVerified) { _outboxRemove(item.id); return; }
      // Only an UNVERIFIED ack got through (long answer → iframe POST, and no
      // usable proxy). Ask the server whether the record is already there; if
      // it is, this item is a ghost and keeping it would flag the account in
      // 保存ヘルス forever. See _confirmLanded above.
      return _confirmLanded(item).then(function (landed) {
        if (landed) _outboxRemove(item.id);
      });
    }, function () {}).then(function () {
      return new Promise(function (r) { setTimeout(r, 500); }).then(step);
    });
  }
  return step().then(null, function () { _flushingOutbox = false; });
}

/* Send one SAVE_HEALTH report. Relay-first so it still lands when direct GAS
   is blocked — which is exactly the situation being reported. Counts of 0 are
   a valid, meaningful payload: they are the "this account is fine now" signal
   that clears the admin panel. */
function _sendSaveHealth(u, stuck, ptStuck, ageMin, maxTries) {
  var params = {
    action: 'reportSaveHealth',
    userId: u.userId,
    userName: u.userName || u.name || '',
    stuck: String(stuck),
    ptStuck: String(ptStuck),
    oldestAgeMin: String(ageMin),
    maxTries: String(maxTries),
    ua: String((typeof navigator !== 'undefined' && navigator.userAgent) || '').slice(0, 180)
  };
  var qs = Object.keys(params).map(function (k) {
    return encodeURIComponent(k) + '=' + encodeURIComponent(params[k]);
  }).join('&');
  var direct = function () { return _jsonpRequest(API_URL + '?' + qs); };
  var send = SAVE_PROXY_URL ? _proxyPost(params).catch(direct) : direct();
  return send.then(function (r) { return r; }, function () { return null; });
}

var Api = {
  login: function(id, pass) {
    return _jsonpRequest(API_URL + '?action=login&id=' + encodeURIComponent(id) + '&pass=' + encodeURIComponent(pass));
  },

  register: function(id, pass, name, email) {
    var url = API_URL + '?action=register&id=' + encodeURIComponent(id)
      + '&pass=' + encodeURIComponent(pass)
      + '&name=' + encodeURIComponent(name)
      + '&email=' + encodeURIComponent(email || '');
    return _jsonpRequest(url);
  },

  recover: function(email) {
    return _jsonpRequest(API_URL + '?action=recover&email=' + encodeURIComponent(email));
  },

  /* Change password — used by the forced password-change flow after a
     temp-password login, and also available for self-service later.
     Verifies `current` against col B; on success writes `newPass` and
     clears col H (pass_temp_at). */
  changePassword: function(id, current, newPass) {
    return _jsonpRequest(API_URL + '?action=changePassword'
      + '&id=' + encodeURIComponent(id)
      + '&current=' + encodeURIComponent(current)
      + '&newPass=' + encodeURIComponent(newPass));
  },

  /* Heartbeat — fire-and-forget ping that updates the user's
     last_seen_at on the USERS sheet so admin can show "active now". */
  heartbeat: function() {
    var u = JSON.parse(sessionStorage.getItem('kickstart_user') || '{}');
    if (!u.userId) return Promise.resolve(null);
    return _jsonpRequest(API_URL + '?action=heartbeat&id=' + encodeURIComponent(u.userId));
  },

  /**
   * Save a completed practice attempt.
   *   setName  — e.g. "CTW P1 Set 1", "LCR P3"
   *   answers  — per-question answer payload
   *   score    — total correct count (raw, unweighted)
   *   meta     — optional { harderCorrect, harderTotal, attemptNumber }
   *
   * `meta` is added so admin's Predicted Score can apply 1.5× Harder
   * weighting and dedupe to first-attempt only. When omitted (legacy
   * callers / pages not yet updated), GAS defaults to 0/0/1.
   */
  /**
   * Save a completed practice attempt — now OUTBOX-backed so it can never
   * be silently lost. The payload is written to a durable localStorage
   * queue FIRST, then sent; on a confirmed response it's removed, otherwise
   * it's re-sent on the next page load / login. Callers are unchanged.
   */
  saveAnswers: function(setName, answers, score, meta) {
    // Capture the owner NOW, while the session is certainly alive — by
    // send/retry time iOS may have dropped sessionStorage.
    var owner = null;
    try { var s = JSON.parse(sessionStorage.getItem('kickstart_user') || '{}'); if (s.userId) owner = { userId: s.userId, userName: s.userName || s.name || '' }; } catch (e) {}
    var item = { id: _genSaveId(), user: owner, setName: setName, answers: answers, score: score, meta: meta || {}, tries: 1, enqueuedAt: new Date().toISOString() };
    _outboxAdd(item);   // durable FIRST — survives navigation / offline / crash
    return _sendSavePayload(item).then(function (res) {
      // Only a VERIFIED ack (proxy / JSONP — readable response) clears the
      // receipt. An iframe onload is unverifiable: keep it queued for a
      // verifiable re-send (clientSaveId dedupes server-side).
      if (res && res.success !== false && !res.unverified) _outboxRemove(item.id);
      return res;
    }, function (err) {
      return { success: false, queued: true, error: String((err && err.message) || err) };
    });
  },

  /* Re-send any saves the server hasn't confirmed yet. Idempotent + guarded. */
  flushOutbox: function() { return _flushOutbox(); },
  outboxPending: function() { return _outboxRead().length; },

  /* PREFLIGHT — test the REAL save transports from this device/network so a
     hostile environment (extension / corporate filter / VPN dropping either
     the relay or script.google.com) is detected at LOGIN TIME, not after a
     practice's save silently fails. Probes are ?action=heartbeat GETs — they
     write no ANSWERS rows (heartbeat only bumps last_seen_at). A parsed JSON
     response through a channel proves that channel delivers, regardless of
     the action's own result. Cached per session; pass force=true to re-test. */
  savePathPreflight: function(force) {
    var u = JSON.parse(sessionStorage.getItem('kickstart_user') || '{}');
    if (!u.userId) return Promise.resolve(null);
    if (!force) {
      try {
        var c = JSON.parse(sessionStorage.getItem('tck_preflight') || 'null');
        if (c && typeof c.ok === 'boolean') return Promise.resolve(c);
      } catch (e) {}
    }
    var url = API_URL + '?action=heartbeat&id=' + encodeURIComponent(u.userId);
    var reached = function (r) { return !!(r && typeof r === 'object'); };
    var no = function () { return false; };
    var pProxy  = _proxyGet(url).then(reached, no);
    var pDirect = _jsonpDirect(url, 9000).then(reached, no);
    return Promise.all([pProxy, pDirect]).then(function (r) {
      var res = { ok: r[0] || r[1], proxy: r[0], direct: r[1], at: new Date().toISOString() };
      try { sessionStorage.setItem('tck_preflight', JSON.stringify(res)); } catch (e) {}
      return res;
    });
  },

  /* ---- SAVE-HEALTH telemetry (admin visibility) ----
     When a learner has saves stuck in the outbox (task and/or practice-test)
     that keep failing, report a lightweight summary to the server so ADMIN
     can proactively see "this account's results aren't reaching us" instead
     of finding out only via a complaint. Sent relay-first (works even when
     direct GAS is blocked — the very situation we're reporting). No answer
     content is sent — only counts / age / UA. Throttled to once per 30 min
     per session. Server body: docs/gas-save-health.js (SAVE_HEALTH sheet). */
  reportSaveHealth: function (force) {
    var u = JSON.parse(sessionStorage.getItem('kickstart_user') || '{}');
    if (!u.userId) return Promise.resolve(null);
    var task = _outboxRead();
    var pt = []; try { pt = JSON.parse(localStorage.getItem('tck_pt_outbox') || '[]') || []; } catch (e) {}
    var stuck = task.length, ptStuck = pt.length;

    /* Outbox is empty. If this device previously reported a stuck save we MUST
       say so, otherwise the SAVE_HEALTH row keeps the last non-zero counts
       forever and admin sees a red row for an account whose saves have long
       since gone through (rows were sitting at 2 weeks old before this fix).
       The all-clear ignores the 30-min throttle — it is rare and important. */
    if (stuck + ptStuck === 0) {
      var wasFlagged = false;
      try { wasFlagged = localStorage.getItem('tck_health_flagged') === '1'; } catch (e) {}
      if (!wasFlagged) return Promise.resolve(null);
      try { localStorage.removeItem('tck_health_flagged'); } catch (e) {}
      return _sendSaveHealth(u, 0, 0, 0, 0);
    }

    var now = Date.now(), oldest = now, maxTries = 0;
    task.concat(pt).forEach(function (it) {
      var t = Date.parse((it && it.enqueuedAt) || ''); if (!isNaN(t) && t < oldest) oldest = t;
      if (it && (it.tries || 0) > maxTries) maxTries = it.tries;
    });
    var ageMin = Math.round((now - oldest) / 60000);
    // Only report genuinely-stuck saves (aged ≥3 min OR retried ≥3×), and only
    // once per 30 min per session, unless forced.
    if (!force) {
      if (ageMin < 3 && maxTries < 3) return Promise.resolve(null);
      try { var last = Number(sessionStorage.getItem('tck_health_reported') || 0); if (now - last < 30 * 60 * 1000) return Promise.resolve(null); } catch (e) {}
    }
    try { sessionStorage.setItem('tck_health_reported', String(now)); } catch (e) {}
    /* Remember that this device has an outstanding flag, so the next flush that
       empties the outbox knows to send the all-clear. localStorage (not
       session) because the save may only succeed in a later visit. */
    try { localStorage.setItem('tck_health_flagged', '1'); } catch (e) {}
    return _sendSaveHealth(u, stuck, ptStuck, ageMin, maxTries);
  },

  /* Admin read — flagged accounts whose saves aren't reaching the server.
     Degrades to null if the GAS endpoint isn't deployed. */
  listSaveHealth: function (id, pass) {
    var u = JSON.parse(sessionStorage.getItem('kickstart_user') || '{}');
    var p = pass || sessionStorage.getItem('kickstart_staff_pass') || '';
    return _jsonpRequest(API_URL + '?action=listSaveHealth'
      + '&id=' + encodeURIComponent(id || u.userId || '')
      + '&pass=' + encodeURIComponent(p)).catch(function () { return null; });
  },

  /* ---- Admin: Practice Test (模試) across ALL students ----------------
     Prefers the staff-authed admin endpoints (docs/gas-pt-admin.js); if those
     aren't deployed yet, falls back to the existing single-endpoint listing
     (listPtResults with no userId already returns every row) so the admin tab
     works immediately. Returns { success, results:[...] }. */
  ptResultsAll: function (id, pass) {
    var u = JSON.parse(sessionStorage.getItem('kickstart_user') || '{}');
    var p = pass || sessionStorage.getItem('kickstart_staff_pass') || '';
    var open = function () { return _jsonpRequest(API_URL + '?action=listPtResults'); }; // no userId → all rows
    return _jsonpRequest(API_URL + '?action=adminListPtResults'
      + '&id=' + encodeURIComponent(id || u.userId || '')
      + '&pass=' + encodeURIComponent(p)
    ).then(function (r) {
      if (r && r.success && Array.isArray(r.results)) return r;
      return open();
    }, open);
  },

  /* Admin: a student's Practice Test speaking recordings (RECORDINGS_PT).
     Staff-authed; resolves null if the endpoint isn't deployed. */
  ptRecordings: function (userId, id, pass) {
    var u = JSON.parse(sessionStorage.getItem('kickstart_user') || '{}');
    var p = pass || sessionStorage.getItem('kickstart_staff_pass') || '';
    return _jsonpRequest(API_URL + '?action=adminListPtRecordings'
      + '&id=' + encodeURIComponent(id || u.userId || '')
      + '&pass=' + encodeURIComponent(p)
      + '&userId=' + encodeURIComponent(userId || '')).catch(function () { return null; });
  },

  /* Answer snapshot for ONE attempt (userId + sessionId). Prefers the
     staff-authed admin endpoint; falls back to the existing getPtAnswers. */
  ptAnswers: function (userId, sessionId, id, pass) {
    var u = JSON.parse(sessionStorage.getItem('kickstart_user') || '{}');
    var p = pass || sessionStorage.getItem('kickstart_staff_pass') || '';
    var open = function () {
      return _jsonpRequest(API_URL + '?action=getPtAnswers'
        + '&userId=' + encodeURIComponent(userId || '')
        + '&sessionId=' + encodeURIComponent(sessionId || ''));
    };
    return _jsonpRequest(API_URL + '?action=adminGetPtAnswers'
      + '&id=' + encodeURIComponent(id || u.userId || '')
      + '&pass=' + encodeURIComponent(p)
      + '&userId=' + encodeURIComponent(userId || '')
      + '&sessionId=' + encodeURIComponent(sessionId || '')
    ).then(function (r) {
      if (r && r.success && (r.answersJson !== undefined)) return r;
      return open();
    }, open);
  },

  /* Practice Test answer-key bank for the Admin viewer's Reading ✓/✗ marks.
     Staff-authed only (docs/gas-pt-keys.js). There is deliberately NO fallback
     to a bundled file: the keys used to live at admin/pt-keys.json, which
     GitHub Pages served to anyone who knew the URL. If the endpoint isn't
     deployed yet this resolves {} and the viewer simply shows the student's
     answers without ✓/✗ — never by re-exposing the keys. */
  ptKeys: function (id, pass) {
    var u = JSON.parse(sessionStorage.getItem('kickstart_user') || '{}');
    var p = pass || sessionStorage.getItem('kickstart_staff_pass') || '';
    return _jsonpRequest(API_URL + '?action=adminGetPtKeys'
      + '&id=' + encodeURIComponent(id || u.userId || '')
      + '&pass=' + encodeURIComponent(p)
    ).then(function (r) {
      return (r && r.success && r.keys) ? r.keys : {};
    }, function () { return {}; });
  },

  /* ---- Cross-device band HIGH-WATER-MARK (see docs/gas-band-hwm.js) ----
     Persists the HIGHEST section bands / total a learner has ever reached so
     the predicted score is IDENTICAL on every device and can never "reset" on
     a new device or after a partial sync. The server stores the MAX of each
     field (only ever raises — never lowers). Degrades gracefully: if the GAS
     endpoint isn't deployed yet, these resolve null and the page just uses the
     per-device localStorage high-water-mark. */
  getBands: function(id, pass) {
    var u = JSON.parse(sessionStorage.getItem('kickstart_user') || '{}');
    var p = pass || sessionStorage.getItem('kickstart_pass') || sessionStorage.getItem('kickstart_staff_pass') || '';
    return _jsonpRequest(API_URL + '?action=getBands'
      + '&id=' + encodeURIComponent(id || u.userId || '')
      + '&pass=' + encodeURIComponent(p)).catch(function () { return null; });
  },
  saveBands: function(bands, id, pass) {
    var u = JSON.parse(sessionStorage.getItem('kickstart_user') || '{}');
    if (!u.userId && !id) return Promise.resolve(null);
    var p = pass || sessionStorage.getItem('kickstart_pass') || sessionStorage.getItem('kickstart_staff_pass') || '';
    return _jsonpRequest(API_URL + '?action=saveBands'
      + '&id=' + encodeURIComponent(id || u.userId || '')
      + '&pass=' + encodeURIComponent(p)
      + '&bands=' + encodeURIComponent(JSON.stringify(bands || {}))).catch(function () { return null; });
  },

  /* Admin endpoints — require staff id/pass.
     Pass is read from sessionStorage.kickstart_staff_pass (set on
     admin login) or can be provided explicitly. */
  listUsers: function(id, pass) {
    var u = JSON.parse(sessionStorage.getItem('kickstart_user') || '{}');
    var p = pass || sessionStorage.getItem('kickstart_staff_pass') || '';
    return _jsonpRequest(API_URL + '?action=listUsers'
      + '&id=' + encodeURIComponent(id || u.userId || '')
      + '&pass=' + encodeURIComponent(p));
  },

  /* 受講者 1 人分のパスワード。サーバの PASSWORD_VIEWERS に載っている人だけが受け取れ、
     表示した記録がサーバに残る。値は端末に保存しないこと。 */
  adminGetPassword: function(target, pool) {
    var u = JSON.parse(sessionStorage.getItem('kickstart_user') || '{}');
    return _jsonpRequest(API_URL + '?action=adminGetPassword'
      + '&id=' + encodeURIComponent(u.userId || '')
      + '&pass=' + encodeURIComponent(sessionStorage.getItem('kickstart_staff_pass') || '')
      + '&pool=' + (pool === 'trial' ? 'trial' : 'users')
      + '&target=' + encodeURIComponent(target));
  },

  listAttempts: function(id, pass) {
    var u = JSON.parse(sessionStorage.getItem('kickstart_user') || '{}');
    var p = pass || sessionStorage.getItem('kickstart_staff_pass') || '';
    return _jsonpRequest(API_URL + '?action=listAttempts'
      + '&id=' + encodeURIComponent(id || u.userId || '')
      + '&pass=' + encodeURIComponent(p));
  },

  /* Demo (USERS_TRIAL) admin listings — show free-trial signups and
     their saved answers in admin. Speaking recordings are not in the
     demo product, so no listTrialRecordings is provided. */
  listTrialUsers: function(id, pass) {
    var u = JSON.parse(sessionStorage.getItem('kickstart_user') || '{}');
    var p = pass || sessionStorage.getItem('kickstart_staff_pass') || '';
    return _jsonpRequest(API_URL + '?action=listTrialUsers'
      + '&id=' + encodeURIComponent(id || u.userId || '')
      + '&pass=' + encodeURIComponent(p));
  },

  listTrialAttempts: function(id, pass) {
    var u = JSON.parse(sessionStorage.getItem('kickstart_user') || '{}');
    var p = pass || sessionStorage.getItem('kickstart_staff_pass') || '';
    return _jsonpRequest(API_URL + '?action=listTrialAttempts'
      + '&id=' + encodeURIComponent(id || u.userId || '')
      + '&pass=' + encodeURIComponent(p));
  },

  listRecordings: function(id, pass) {
    var u = JSON.parse(sessionStorage.getItem('kickstart_user') || '{}');
    var p = pass || sessionStorage.getItem('kickstart_staff_pass') || '';
    return _jsonpRequest(API_URL + '?action=listRecordings'
      + '&id=' + encodeURIComponent(id || u.userId || '')
      + '&pass=' + encodeURIComponent(p));
  },

  /* Student self-recordings — returns ONLY the caller's own LR/TI
     recordings, authenticated with the student pass. Used by my-score.html
     and student-history.js so learners can review their own audio without
     staff privileges. */
  listMyRecordings: function(id, pass) {
    var u = JSON.parse(sessionStorage.getItem('kickstart_user') || '{}');
    var p = pass || sessionStorage.getItem('kickstart_pass') || '';
    return _jsonpRequest(API_URL + '?action=listMyRecordings'
      + '&id=' + encodeURIComponent(id || u.userId || '')
      + '&pass=' + encodeURIComponent(p));
  },

  /* Student-side: fetch the logged-in user's own past attempts for a
     specific (task, practice [, set]). GAS forces userId == verified
     user so callers can't read someone else's data. Used by
     js/student-history.js on each answer / tips page. */
  getMyAnswers: function(task, practice, set, id, pass) {
    var u = JSON.parse(sessionStorage.getItem('kickstart_user') || '{}');
    var p = pass || sessionStorage.getItem('kickstart_pass') || sessionStorage.getItem('kickstart_staff_pass') || '';
    return _jsonpRequest(API_URL + '?action=getMyAnswers'
      + '&id='       + encodeURIComponent(id || u.userId || '')
      + '&pass='     + encodeURIComponent(p)
      + '&task='     + encodeURIComponent(task)
      + '&practice=' + encodeURIComponent(practice)
      + '&set='      + encodeURIComponent(set || ''));
  },

  /* Student-side BULK history — returns a COMPACT list of EVERY attempt the
     logged-in user has saved (all tasks/practices) in one JSONP call:
     [{ set, score, total, timestamp }]. GAS forces userId == verified user.
     Used by js/history-sync.js to hydrate menu / my-score badges from the
     server so history follows the account across browsers and devices
     (localStorage / sessionStorage are per-browser and can't do that).
     Backed by handleGetMyHistory_ — see docs/gas-my-history.js. */
  getMyHistory: function(id, pass) {
    var u = JSON.parse(sessionStorage.getItem('kickstart_user') || '{}');
    var p = pass || sessionStorage.getItem('kickstart_pass') || sessionStorage.getItem('kickstart_staff_pass') || '';
    return _jsonpRequest(API_URL + '?action=getMyHistory'
      + '&id='   + encodeURIComponent(id || u.userId || '')
      + '&pass=' + encodeURIComponent(p));
  },

  /* ---- Cross-device "中断 / Resume" sync (see docs/gas-progress-sync.js) ----
     The in-progress snapshot a learner leaves mid-practice is mirrored to the
     server so it can be resumed on another device. saveProgress uses the same
     small->GET / large->POST hybrid as saveAnswers (Discussion snapshots carry
     the essay text). Best-effort: if the GAS endpoints aren't deployed yet the
     client just falls back to the local snapshot. */
  saveProgress: function(task, practice, state) {
    var u = JSON.parse(sessionStorage.getItem('kickstart_user') || '{}');
    if (!u.userId) return Promise.resolve(null);
    var stateStr = JSON.stringify(state == null ? {} : state);
    var getUrl = API_URL + '?action=saveProgress'
      + '&userId=' + encodeURIComponent(u.userId)
      + '&task=' + encodeURIComponent(task)
      + '&practice=' + encodeURIComponent(practice)
      + '&state=' + encodeURIComponent(stateStr);
    if (getUrl.length <= 1500) return _jsonpRequest(getUrl).catch(function(){ return null; });
    var data = { action:'saveProgress', userId:u.userId, task:String(task), practice:String(practice), state:stateStr };
    return new Promise(function(resolve){
      var name = 'gasProg_' + Date.now() + '_' + Math.random().toString(36).slice(2,7);
      var iframe = document.createElement('iframe'); iframe.name = name; iframe.style.display = 'none'; document.body.appendChild(iframe);
      var form = document.createElement('form');
      form.method = 'POST'; form.action = API_URL; form.target = name;
      form.enctype = 'application/x-www-form-urlencoded'; form.acceptCharset = 'UTF-8'; form.style.display = 'none';
      Object.keys(data).forEach(function(k){ var i = document.createElement('input'); i.type='hidden'; i.name=k; i.value=data[k]; form.appendChild(i); });
      document.body.appendChild(form);
      var done = false;
      function cleanup(r){ if(done) return; done = true; setTimeout(function(){ try{form.parentNode&&form.parentNode.removeChild(form);}catch(e){} try{iframe.parentNode&&iframe.parentNode.removeChild(iframe);}catch(e){} }, 250); resolve(r); }
      iframe.onload = function(){ cleanup({ success:true }); };
      setTimeout(function(){ cleanup({ success:true, timeout:true }); }, 30000);
      try { form.submit(); } catch(e){ cleanup({ success:false }); }
    });
  },

  getProgress: function(id, pass) {
    var u = JSON.parse(sessionStorage.getItem('kickstart_user') || '{}');
    var p = pass || sessionStorage.getItem('kickstart_pass') || sessionStorage.getItem('kickstart_staff_pass') || '';
    return _jsonpRequest(API_URL + '?action=getProgress'
      + '&id='   + encodeURIComponent(id || u.userId || '')
      + '&pass=' + encodeURIComponent(p));
  },

  clearProgress: function(task, practice, id, pass) {
    var u = JSON.parse(sessionStorage.getItem('kickstart_user') || '{}');
    var p = pass || sessionStorage.getItem('kickstart_pass') || sessionStorage.getItem('kickstart_staff_pass') || '';
    return _jsonpRequest(API_URL + '?action=clearProgress'
      + '&id='   + encodeURIComponent(id || u.userId || '')
      + '&pass=' + encodeURIComponent(p)
      + '&task=' + encodeURIComponent(task)
      + '&practice=' + encodeURIComponent(practice)).catch(function(){ return null; });
  },

  /* Fetch the saved `answers` JSON for a specific attempt (admin only).
     Used by the answer pages when opened with ?fromAdmin=1 to overlay
     the student's actual submission on top of the answer key. */
  getAttemptAnswers: function(userId, task, practice, set, id, pass) {
    var u = JSON.parse(sessionStorage.getItem('kickstart_user') || '{}');
    var p = pass || sessionStorage.getItem('kickstart_staff_pass') || '';
    return _jsonpRequest(API_URL + '?action=getAttemptAnswers'
      + '&id='       + encodeURIComponent(id || u.userId || '')
      + '&pass='     + encodeURIComponent(p)
      + '&userId='   + encodeURIComponent(userId)
      + '&task='     + encodeURIComponent(task)
      + '&practice=' + encodeURIComponent(practice)
      + '&set='      + encodeURIComponent(set || ''));
  },

  /* Student self-data — billing. Uses kickstart_pass
     (set on student login) or kickstart_staff_pass (set on admin login). */
  getSubscription: function(id, pass) {
    var u = JSON.parse(sessionStorage.getItem('kickstart_user') || '{}');
    var p = pass || sessionStorage.getItem('kickstart_pass') || sessionStorage.getItem('kickstart_staff_pass') || '';
    return _jsonpRequest(API_URL + '?action=getSubscription'
      + '&id=' + encodeURIComponent(id || u.userId || '')
      + '&pass=' + encodeURIComponent(p));
  },

  /* 「すでにお支払い済みの方」— 決済メールに確認コードを送り、合えば契約を
     ログイン中のアカウントに紐づける（docs/gas-payment-link.js）。 */
  requestPaymentLink: function(payEmail) {
    var u = JSON.parse(sessionStorage.getItem('kickstart_user') || '{}');
    var p = sessionStorage.getItem('kickstart_pass') || '';
    return _jsonpRequest(API_URL + '?action=requestPaymentLink'
      + '&id=' + encodeURIComponent(u.userId || '')
      + '&pass=' + encodeURIComponent(p)
      + '&payEmail=' + encodeURIComponent(payEmail));
  },
  confirmPaymentLink: function(code) {
    var u = JSON.parse(sessionStorage.getItem('kickstart_user') || '{}');
    var p = sessionStorage.getItem('kickstart_pass') || '';
    return _jsonpRequest(API_URL + '?action=confirmPaymentLink'
      + '&id=' + encodeURIComponent(u.userId || '')
      + '&pass=' + encodeURIComponent(p)
      + '&code=' + encodeURIComponent(code));
  },

  /* Admin (staff-auth) — every student's Stripe subscription status in one call,
     so the karte can show 課金状態 without an N-call sweep. Reads the
     SUBSCRIPTIONS sheet server-side (handleAdminListSubscriptions_). Degrades to
     a rejected promise if the endpoint isn't deployed — the admin UI then shows
     "情報なし" rather than breaking. */
  adminListSubscriptions: function(id, pass) {
    var u = JSON.parse(sessionStorage.getItem('kickstart_user') || '{}');
    var p = pass || sessionStorage.getItem('kickstart_staff_pass') || sessionStorage.getItem('kickstart_pass') || '';
    return _jsonpRequest(API_URL + '?action=adminListSubscriptions'
      + '&id=' + encodeURIComponent(id || u.userId || '')
      + '&pass=' + encodeURIComponent(p));
  },

  listInvoices: function(id, pass) {
    var u = JSON.parse(sessionStorage.getItem('kickstart_user') || '{}');
    var p = pass || sessionStorage.getItem('kickstart_pass') || sessionStorage.getItem('kickstart_staff_pass') || '';
    return _jsonpRequest(API_URL + '?action=listInvoices'
      + '&id=' + encodeURIComponent(id || u.userId || '')
      + '&pass=' + encodeURIComponent(p));
  },

  /* Stripe Customer Portal — returns { success, url } so the page can
     redirect the user to Stripe's hosted portal for payment-method
     updates, cancellation, and invoice history. */
  /* Upload a Speaking recording (LR / TI) to GAS, which writes the audio
     to a Drive folder and appends a row to the RECORDINGS sheet.

     Why hidden-iframe form submit instead of fetch?
     GAS Web App POST returns a 302 redirect to script.googleusercontent.com.
     Browser fetch (per RFC ambiguity) demotes 302 POST to GET on follow,
     so the request body never reaches doPost — we'd see 401 at the redirect
     target. HTML form submission to a same-name iframe target follows the
     redirect with the POST body intact. We can't read the response (the
     iframe is cross-origin), but recording uploads are fire-and-forget
     anyway: success is verified server-side via the RECORDINGS sheet.

     Returns a Promise that resolves once the iframe finishes loading. */
  uploadRecording: function(meta, base64Audio) {
    var u = JSON.parse(sessionStorage.getItem('kickstart_user') || '{}');
    var data = {
      action:        'uploadRecording',
      userId:        u.userId   || '',
      userName:      u.userName || '',
      task:          meta.task          || '',
      practiceSet:   String(meta.practiceSet || ''),
      questionIndex: String(meta.questionIndex || 0),
      mime:          meta.mime || 'audio/webm',
      ext:           meta.ext  || 'webm',
      durationSec:   String(meta.durationSec || 0),
      attemptNumber: String(meta.attemptNumber || 1),
      audioB64:      base64Audio || ''
    };
    // Same-origin relay first (defeats domain blockers that drop the large
    // cross-origin recording POST), then fall back to the iframe POST.
    var _direct = function(){ return Api._uploadRecordingDirect(data); };
    if (SAVE_PROXY_URL) {
      return _proxyPost(data).then(function(res){
        return (res && res.success !== false) ? res : _direct();
      }, _direct);
    }
    return _direct();
  },

  _uploadRecordingDirect: function(data) {
    return new Promise(function(resolve){
      var name = 'gasUpload_' + Date.now() + '_' + Math.random().toString(36).slice(2,7);
      var iframe = document.createElement('iframe');
      iframe.name = name;
      iframe.style.display = 'none';
      document.body.appendChild(iframe);

      var form = document.createElement('form');
      form.method = 'POST';
      form.action = API_URL;
      form.target = name;
      form.enctype = 'application/x-www-form-urlencoded';
      form.acceptCharset = 'UTF-8';
      form.style.display = 'none';

      Object.keys(data).forEach(function(k){
        var inp = document.createElement('input');
        inp.type = 'hidden';
        inp.name = k;
        inp.value = data[k];
        form.appendChild(inp);
      });
      document.body.appendChild(form);

      var done = false;
      function cleanup(result){
        if (done) return; done = true;
        setTimeout(function(){
          try { form.parentNode && form.parentNode.removeChild(form); } catch(e){}
          try { iframe.parentNode && iframe.parentNode.removeChild(iframe); } catch(e){}
        }, 250);
        resolve(result);
      }
      iframe.onload = function(){ cleanup({ success: true, transparent: true }); };
      // Safety timeout — cross-origin onload sometimes doesn't fire.
      setTimeout(function(){ cleanup({ success: true, timeout: true }); }, 30000);
      form.submit();
    });
  },

  createPortalSession: function(id, pass) {
    var u = JSON.parse(sessionStorage.getItem('kickstart_user') || '{}');
    var p = pass || sessionStorage.getItem('kickstart_pass') || sessionStorage.getItem('kickstart_staff_pass') || '';
    return _jsonpRequest(API_URL + '?action=createPortalSession'
      + '&id=' + encodeURIComponent(id || u.userId || '')
      + '&pass=' + encodeURIComponent(p));
  },

  /* Private Coaching request — submits selected skills, triggering a
     bilingual auto-reply email to the user and a notification to the
     instructor. Backed by handleRequestCoaching_ on the GAS side, which
     also appends a row to the COACHING_REQUESTS sheet. */
  requestCoaching: function(skills) {
    var u = JSON.parse(sessionStorage.getItem('kickstart_user') || '{}');
    var lang = (typeof localStorage !== 'undefined' && localStorage.getItem('tck_lang')) || 'jp';
    return _jsonpRequest(API_URL + '?action=requestCoaching'
      + '&userId='   + encodeURIComponent(u.userId   || '')
      + '&userName=' + encodeURIComponent(u.userName || '')
      + '&email='    + encodeURIComponent(u.email    || '')
      + '&skills='   + encodeURIComponent(skills)
      + '&lang='     + encodeURIComponent(lang));
  },

  /* Consultation booking status — reads CONSULTATION_BOOKINGS sheet (which
     Zapier populates from eeasy webhook events) and returns whether the
     user is currently locked out (already booked this calendar month).
     Backed by handleGetConsultationStatus_ on the GAS side. */
  getConsultationStatus: function() {
    var u = JSON.parse(sessionStorage.getItem('kickstart_user') || '{}');
    var p = sessionStorage.getItem('kickstart_pass') || sessionStorage.getItem('kickstart_staff_pass') || '';
    return _jsonpRequest(API_URL + '?action=getConsultationStatus'
      + '&id='   + encodeURIComponent(u.userId || '')
      + '&pass=' + encodeURIComponent(p));
  }
};

/* On every load, retry any saves the server hasn't confirmed yet, so a
   completed attempt eventually reaches the server even if the original
   send failed (offline / GAS congestion / tab closed mid-send). */
try { setTimeout(function () { try { _flushOutbox(); } catch (e) {} }, 1500); } catch (e) {}
/* A bit later, after the flush has had a chance to clear transient failures,
   report save-health to admin if anything is still stuck (throttled). */
try { setTimeout(function () { try { if (Api.reportSaveHealth) Api.reportSaveHealth(); } catch (e) {} }, 12000); } catch (e) {}
try { setInterval(function () { try { if (Api.reportSaveHealth) Api.reportSaveHealth(); } catch (e) {} }, 10 * 60 * 1000); } catch (e) {}
/* Mobile browsers park tabs for days — flush whenever the tab comes back
   to the foreground (or is restored from the back/forward cache), so a
   pending save doesn't wait for a full page reload that may never come. */
try {
  var _lastVisFlush = 0;
  function _visFlush() {
    var now = Date.now();
    if (now - _lastVisFlush < 10000) return;   // throttle
    _lastVisFlush = now;
    try { _flushOutbox(); } catch (e) {}
  }
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') _visFlush();
  });
  window.addEventListener('pageshow', _visFlush);
} catch (e) {}

/* LAST-CHANCE flush — the one residual hole in the outbox was the tab being
   force-closed in the ~seconds between enqueue and the async transmit
   completing. `sendBeacon` is built for exactly this: the browser guarantees
   delivery of the POST even after the page is gone. Fired on pagehide /
   tab-hidden for any still-pending items, via the same-origin relay (the
   Worker forwards the form body to GAS unchanged). Fire-and-forget: the
   response is unreadable, so items are NOT removed from the outbox — the
   next verifiable flush confirms and clears them, and clientSaveId dedupes
   the extra delivery server-side. Per-item 5-min throttle so background/
   foreground churn doesn't spray repeats of a permanently-stuck item. */
try {
  function _beaconFlush() {
    try {
      if (!navigator.sendBeacon || !SAVE_PROXY_URL) return;
      var arr = _outboxRead();
      if (!arr.length) return;
      var now = Date.now(), sent = 0;
      for (var i = 0; i < arr.length && sent < 3; i++) {
        var item = arr[i];
        if (!item || !_itemUser(item).userId) continue;
        if (item.beaconAt && now - item.beaconAt < 300000) continue;
        var params = _saveParams(item);
        var body = Object.keys(params).map(function (k) {
          return encodeURIComponent(k) + '=' + encodeURIComponent(params[k] == null ? '' : params[k]);
        }).join('&');
        if (body.length > 60000) continue;  // beacon payload cap ~64KB
        var blob = new Blob([body], { type: 'application/x-www-form-urlencoded;charset=UTF-8' });
        if (navigator.sendBeacon(SAVE_PROXY_URL, blob)) {
          item.beaconAt = now;
          _outboxUpdate(item);
          sent++;
        }
      }
    } catch (e) {}
  }
  window.addEventListener('pagehide', _beaconFlush);
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') _beaconFlush();
  });
} catch (e) {}
