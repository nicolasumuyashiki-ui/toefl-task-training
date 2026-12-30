/**
 * gas-list-users.js — Admin のユーザー一覧（デプロイ済み GAS の写し）
 *
 * internalIds（集計から除く社内・モニター・テスト用の ID）は、スクリプト プロパティ
 * INTERNAL_IDS から読み、スタッフ認証を通った Admin にだけ返す。
 * 実際の ID をこのファイルや公開ページに書かないこと。
 * canViewPasswords は docs/gas-password.js の _passCanView_ で決まる（Admin のボタンの出し分け用）。
 */
function _propList_(name) {
  var raw = PropertiesService.getScriptProperties().getProperty(name) || '';
  return raw.split(/[,\n]/).map(function (x) { return x.trim(); }).filter(function (x) { return x; });
}

function handleListUsers_(e, callback) {
  var staff = verifyStaff_(e.parameter.id, e.parameter.pass);
  if (!staff)
    return jsonpResponse_(callback, { success: false, error: 'auth_failed' });
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('USERS');
  var d = sh.getDataRange().getValues();
  var users = [];
  for (var i = 1; i < d.length; i++) {
    users.push({
      userId: String(d[i][0]),
      userName: String(d[i][2] || ''),
      email: String(d[i][3] || ''),
      createdAt:   d[i][4] ? new Date(d[i][4]).toISOString() : '',
      lastLoginAt: d[i][5] ? new Date(d[i][5]).toISOString() : '',
      lastSeenAt:  d[i][6] ? new Date(d[i][6]).toISOString() : '',
      passTempAt:  d[i][7] ? new Date(d[i][7]).toISOString() : ''
    });
  }
  return jsonpResponse_(callback, { success: true, users: users, internalIds: _propList_('INTERNAL_IDS'),
    canViewPasswords: _passCanView_(staff) });
}
