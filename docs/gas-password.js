/**
 * docs/gas-password.js — パスワードの保存・照合・閲覧（デプロイ済み GAS の写し）
 *
 * ■ 保存の形
 *   USERS / USERS_TRIAL の B 列には、暗号化して保存する。
 *     e1$<毎回違う乱数>$<暗号文>$<改ざん検知の値>
 *   鍵はシートに置かず、スクリプト プロパティ PASSWORD_KEY に置く。シートの中身や、
 *   ダウンロードしたファイルだけが外に出ても、パスワードは読めない。
 *
 * ■ パスワードを見られる人
 *   スクリプト プロパティ PASSWORD_VIEWERS に載せた ID だけ（カンマ区切り。STAFF_IDS にも必要）。
 *   管理画面の「受講者カルテ」から 1 人ずつ表示する。表示するたびに、だれが・いつ・だれの分を
 *   見たかを PASSWORD_VIEW_LOG シートに残す。1 人あたり 1 時間 20 件まで。
 *   スタッフのアカウントの分は表示しない（許可された人が、ほかのスタッフになりすませてしまうため）。
 *
 * ■ 気をつけること
 *   - PASSWORD_KEY を消したり書き換えたりしない。全員がログインできなくなる。
 *   - 変換後は、この処理が入っていない古いバージョンのデプロイに戻さない。戻したいときは、
 *     先に RUN_passwordUndo でシートを元の形に戻す。
 *   - スタッフが B 列に普通の文字で入力したパスワードは、そのまま使える。
 *     毎日の処理（runDailyBackfill）が、暗号化した形に自動で直す。
 */
var PASSWORD_VIEW_LIMIT = 20;   // 1 時間に表示できる件数
var _passKeys_ = null;

function _passIsEnc_(stored) { return /^e1\$[0-9a-f]{32}\$(?:[0-9a-f]{64})+\$[0-9a-f]{64}$/.test(String(stored)); }

function _passHmac_(text, key) {
  return Utilities.computeHmacSha256Signature(text, key, Utilities.Charset.UTF_8)
    .map(function (x) { return (x + 256) % 256; });
}
function _passHex_(bytes) { return bytes.map(function (x) { return ('0' + x.toString(16)).slice(-2); }).join(''); }

/* 暗号用と改ざん検知用の鍵を、PASSWORD_KEY から別々に作る。 */
function _passGetKeys_() {
  if (_passKeys_) return _passKeys_;
  var k = PropertiesService.getScriptProperties().getProperty('PASSWORD_KEY');
  if (!k) throw new Error('PASSWORD_KEY がありません');
  _passKeys_ = { enc: _passHex_(_passHmac_('encrypt', k)), mac: _passHex_(_passHmac_('verify', k)) };
  return _passKeys_;
}

/* 乱数と鍵から作った列と重ね合わせる（暗号化と復号で同じ処理）。 */
function _passXor_(bytes, salt) {
  var key = _passGetKeys_().enc, out = [];
  for (var i = 0; i < bytes.length; i += 32) {
    var block = _passHmac_(salt + ':' + (i / 32), key);
    for (var j = i; j < i + 32 && j < bytes.length; j++) out.push(bytes[j] ^ block[j - i]);
  }
  return out;
}

function _passSeal_(pass) {
  var raw = unescape(encodeURIComponent(String(pass)));
  var bytes = [raw.length >> 8, raw.length & 255];
  for (var i = 0; i < raw.length; i++) bytes.push(raw.charCodeAt(i));
  while (bytes.length % 32) bytes.push(0);          // 文字数が分からないよう長さをそろえる
  var salt = Utilities.getUuid().replace(/-/g, '');
  var body = 'e1$' + salt + '$' + _passHex_(_passXor_(bytes, salt));
  return body + '$' + _passHex_(_passHmac_(body, _passGetKeys_().mac));
}

/* 保存されている値を元の文字に戻す。変換前の値はそのまま返す。読めない値は null。 */
function _passOpen_(stored) {
  stored = String(stored);
  if (!_passIsEnc_(stored)) return stored;
  var at = stored.lastIndexOf('$'), body = stored.slice(0, at), part = body.split('$');
  if (_passHex_(_passHmac_(body, _passGetKeys_().mac)) !== stored.slice(at + 1)) return null;
  var bytes = _passXor_(part[2].match(/../g).map(function (h) { return parseInt(h, 16); }), part[1]);
  var raw = bytes.slice(2, 2 + bytes[0] * 256 + bytes[1]).map(function (b) { return String.fromCharCode(b); }).join('');
  return decodeURIComponent(escape(raw));
}

function _passMatches_(stored, pass) {
  var real = _passOpen_(stored);
  return real !== null && real !== '' && real === String(pass);
}

function _passOn_() {
  return PropertiesService.getScriptProperties().getProperty('PASSWORD_ENC_ON') === '1';
}

/* 新しいパスワードをセルに入れる値。変換を始める前は、前のバージョンに戻せるよう従来の形のまま。 */
function _passStore_(pass) { return _passOn_() ? _passSeal_(pass) : _asText_(pass); }

/* 本番のログインがこの版で動いた時刻を記録する（RUN_passwordStep2_protect の条件）。
   前のバージョンに戻したあとに古い記録で変換が始まらないよう、直近 1 時間だけ有効とする。 */
function _passIsLive_() {
  var t = Number(PropertiesService.getScriptProperties().getProperty('PASSWORD_LIVE') || 0);
  return Date.now() - t < 3600000;
}
function _passMarkLive_() {
  try {
    var p = PropertiesService.getScriptProperties();
    if (_passOn_() || !p.getProperty('PASSWORD_KEY')) return;   // 変換後は記録しない
    p.setProperty('PASSWORD_LIVE', String(Date.now()));
  } catch (e) { console.error('_passMarkLive_: ' + e); }
}

/* ---- 閲覧 ---- */
function _passCanView_(staff) {
  return !!staff && _propList_('PASSWORD_VIEWERS').indexOf(staff.userId) !== -1;
}

/* 許可された人に、受講者 1 人分のパスワードを返す。記録を残せないときは表示しない。 */
function handleAdminGetPassword_(e, callback) {
  var fail = function (code) { return jsonpResponse_(callback, { success: false, error: code }); };
  var staff = verifyStaff_(e.parameter.id, e.parameter.pass);
  if (!staff) return fail('auth_failed');
  if (!_passCanView_(staff)) return fail('not_allowed');
  var target = String(e.parameter.target || '').replace(/^'(?=[=+@-])/, '');
  var pool = e.parameter.pool === 'trial' ? 'USERS_TRIAL' : 'USERS';
  if (!target) return fail('not_found');
  if (pool === 'USERS' && _propList_('STAFF_IDS').indexOf(target) !== -1) return fail('staff_account');

  var ss = SpreadsheetApp.getActiveSpreadsheet(), sh = ss.getSheetByName(pool), row = null;
  (sh ? sh.getDataRange().getValues() : []).slice(1).some(function (r) {
    if (String(r[0]) !== target) return false;
    row = r; return true;
  });
  if (!row) return fail('not_found');
  if (!_payLinkAllow_(CacheService.getScriptCache(), 'passview:' + staff.userId, PASSWORD_VIEW_LIMIT)) return fail('too_many');

  var log = ss.getSheetByName('PASSWORD_VIEW_LOG');
  if (!log) {
    log = ss.insertSheet('PASSWORD_VIEW_LOG');
    log.appendRow(['見た日時', '見た人の ID', '対象の ID', '対象の一覧']);
  }
  log.appendRow([new Date(), _asText_(staff.userId), _asText_(target), pool]);

  var value = _passOpen_(row[1]);
  if (value === null) return fail('unreadable');
  return jsonpResponse_(callback, { success: true, password: value, temporary: !!row[pool === 'USERS' ? 7 : 6] });
}

/* ---- 変換 ---- */
/* USERS / USERS_TRIAL の全行に fn(セル, 今の値) を呼ぶ。4 分で止まり、続きがあれば true を返す。 */
function _passEach_(want, fn) {
  var stop = Date.now() + 240000, more = false;
  ['USERS', 'USERS_TRIAL'].forEach(function (name) {
    var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
    if (!sh) return;
    var d = sh.getDataRange().getValues();
    for (var r = 1; r < d.length; r++) {
      if (!String(d[r][0] || '').trim() || !want(d[r][1])) continue;
      if (Date.now() > stop) { more = true; return; }
      var cell = sh.getRange(r + 1, 2), now = cell.getValue();   // 途中で変わっていても今の値を使う
      if (want(now)) fn(cell, now);
    }
  });
  return more;
}
/* s1$ は、使わなかった前の案の形。誤って暗号化し直さないよう「判別できない値」とする。 */
function _passIsPlain_(v) {
  return (typeof v === 'number' || (typeof v === 'string' && v !== '')) && !_passIsEnc_(v) && !/^(s1|e1)\$[0-9a-f]{32}\$/.test(String(v));
}

/* 件数だけを数える。値は返さない。 */
function _passCount_() {
  var out = { plain: 0, enc: 0, empty: 0, odd: 0 };
  ['USERS', 'USERS_TRIAL'].forEach(function (name) {
    var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
    (sh ? sh.getDataRange().getValues() : []).slice(1).forEach(function (r) {
      if (!String(r[0] || '').trim()) return;
      out[r[1] === '' || r[1] === null ? 'empty' : _passIsEnc_(r[1]) ? 'enc' : _passIsPlain_(r[1]) ? 'plain' : 'odd']++;
    });
  });
  return out;
}
function _passCountText_(c) {
  return '普通の文字のまま: ' + c.plain + ' 件 ／ 暗号化済み: ' + c.enc + ' 件 ／ 空: ' + c.empty + ' 件 ／ 判別できない値: ' + c.odd + ' 件';
}

/* 普通の文字のままのパスワードを暗号化する。元に戻せることを 1 件ずつ確かめてから書き込む。 */
function _passProtectAll_() {
  var done = 0, failed = 0;
  var more = _passEach_(_passIsPlain_, function (cell, now) {
    var next = _passSeal_(now);
    if (_passOpen_(next) !== String(now)) { failed++; return; }
    cell.setValue(next);
    if (String(cell.getValue()) === next) { done++; return; }
    cell.setValue(_asText_(now));
    failed++;
  });
  return { done: done, failed: failed, more: more };
}

/* 毎日の処理から呼ぶ。スタッフが手で入れたパスワードを暗号化する。 */
function protectNewPasswords() {
  if (!_passOn_()) return;
  var r = _passProtectAll_();
  if (r.done || r.failed) Logger.log('パスワードの暗号化: ' + r.done + ' 件 ／ 失敗 ' + r.failed + ' 件');
}

/* 手順 1：準備と確認。鍵が無ければ作る。シートは書き換えない。 */
function RUN_passwordStep1_check() {
  var p = PropertiesService.getScriptProperties(), c = _passCount_();
  if (!p.getProperty('PASSWORD_KEY')) {
    if (c.enc) {
      Logger.log('❌ 暗号化済みのパスワードがあるのに、鍵（PASSWORD_KEY）がありません。');
      Logger.log('   新しい鍵は作りません。控えておいた鍵を戻すか、何も変えずにご連絡ください。');
      return;
    }
    p.setProperty('PASSWORD_KEY', (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''));
    _passKeys_ = null;
    Logger.log('✅ 鍵を作りました（スクリプト プロパティ PASSWORD_KEY。消さないでください）');
  } else Logger.log('✅ 鍵は設定済みです');
  var t = _passSeal_('テスト-Aa1$');
  var ok = _passIsEnc_(t) && _passOpen_(t) === 'テスト-Aa1$' && _passMatches_(t, 'テスト-Aa1$') && !_passMatches_(t, 'テスト-Aa1') && !_passMatches_(t, t);
  Logger.log((ok ? '✅' : '❌') + ' 暗号化と照合の動作確認');
  var staff = _propList_('STAFF_IDS'), view = _propList_('PASSWORD_VIEWERS');
  if (!view.length) Logger.log('⚠️ PASSWORD_VIEWERS が空なので、だれもパスワードを表示できません。');
  view.forEach(function (id) {
    Logger.log(staff.indexOf(id) !== -1 ? '✅ パスワードを見られる人: ' + id : '⚠️ STAFF_IDS に無いため見られません: ' + id);
  });
  Logger.log(_passCountText_(c));
  Logger.log(!ok || c.odd ? '→ 先へ進まず、このログを貼ってご連絡ください。'
    : _passOn_() ? '→ 変換は始まっています。普通の文字のままの件数が 0 なら完了です。'
    : _passIsLive_() ? '→ 本番での動作を確認済みです。RUN_passwordStep2_protect を実行できます。'
    : '→ 新バージョンでデプロイし、アプリに 1 回ログインしてください。');
}

/* 手順 2：暗号化する。 */
function RUN_passwordStep2_protect() {
  var p = PropertiesService.getScriptProperties();
  if (!p.getProperty('PASSWORD_KEY')) { Logger.log('❌ 先に RUN_passwordStep1_check を実行してください。'); return; }
  if (!_passOn_() && !_passIsLive_()) {
    Logger.log('❌ 本番がまだ古い版で動いている可能性があるため、変換しません。');
    Logger.log('   新バージョンでデプロイし、アプリに 1 回ログインしてから、もう一度実行してください。');
    return;
  }
  p.setProperty('PASSWORD_ENC_ON', '1');
  var r = _passProtectAll_(), c = _passCount_();
  Logger.log('✅ 暗号化しました: ' + r.done + ' 件 ／ 失敗（元のまま）: ' + r.failed + ' 件');
  Logger.log(_passCountText_(c));
  Logger.log(r.more ? '→ 途中です。もう一度 RUN_passwordStep2_protect を実行してください。'
    : c.plain || c.odd ? '→ 残りがあります。このログを貼ってご連絡ください。'
    : '→ 完了です。アプリと管理画面にログインできることを確認してください。');
}

/* 困ったときだけ：シートのパスワードを、暗号化する前の形に戻す。
   誤って実行しないよう、スクリプト プロパティ PASSWORD_UNDO に YES と入れたときだけ動く。 */
function RUN_passwordUndo() {
  var p = PropertiesService.getScriptProperties();
  if (p.getProperty('PASSWORD_UNDO') !== 'YES') {
    Logger.log('何もしていません。元に戻すときは、スクリプト プロパティ PASSWORD_UNDO に YES と入れてから実行してください。');
    return;
  }
  p.setProperty('PASSWORD_ENC_ON', '0');
  var done = 0, failed = 0;
  var more = _passEach_(_passIsEnc_, function (cell, now) {
    var v = _passOpen_(now);
    if (v === null) { failed++; return; }
    cell.setValue(_asText_(v)); done++;
  });
  if (!more) p.setProperty('PASSWORD_UNDO', '');
  Logger.log('元の形に戻しました: ' + done + ' 件 ／ 失敗: ' + failed + ' 件');
  Logger.log(_passCountText_(_passCount_()));
  Logger.log(more ? '→ 途中です。もう一度 RUN_passwordUndo を実行してください。' : '→ 完了です。');
}
