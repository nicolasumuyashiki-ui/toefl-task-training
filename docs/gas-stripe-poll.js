/**
 * docs/gas-stripe-poll.js — Stripe の通知を定期的に取りに行く処理（pollStripeEvents）
 *
 * GAS の既存の pollStripeEvents を、この版で丸ごと置き換える。
 *
 * ■ 以前の版からの変更（2 点だけ。通知 1 件ごとの処理は変えていない）
 *   1. 処理済み ID の保存を 500 件 → 200 件にした。500 件だと約 15,500 文字になり、
 *      スクリプト プロパティの 1 値の上限（9KB）を超える。
 *      減らしても二重処理は起きない。照会は「最後に処理した時刻の 1 秒後」以降だけなので、
 *      それより前に処理した通知は、もともと届かない。
 *   2. 1 回に 50 件しか取得せず続きを見ていなかったので、最後のページまで取得する。
 *      Stripe は新しい順に返すため、51 件以上たまると古い方が処理されないまま
 *      「処理済み」の時刻だけが進み、その契約がシートに載らないことがあった。
 *
 * 途中のページの取得に失敗したときは何も記録せずに終わり、次回まとめてやり直す。
 */
var STRIPE_SEEN_MAX  = 200;
var STRIPE_PAGE_MAX  = 20;    // 100 件 × 20 ページまで

function pollStripeEvents() {
  var props  = PropertiesService.getScriptProperties();
  var secret = props.getProperty('STRIPE_SECRET_KEY');
  if (!secret) { Logger.log('No STRIPE_SECRET_KEY'); return; }
  var seenIds = JSON.parse(props.getProperty('STRIPE_SEEN_EVENT_IDS') || '[]');
  var lastSync = parseInt(props.getProperty('STRIPE_LAST_SYNC') || '0', 10);
  var lookbackStart = lastSync > 0 ? lastSync : Math.floor(Date.now()/1000) - 3600;

  var events = [], after = '';
  for (var page = 0; ; page++) {
    if (page >= STRIPE_PAGE_MAX) {
      Logger.log('⚠ 通知が多すぎるため中断しました。auditStripeSubscriptionsNotInSheet で取りこぼしを確認してください');
      break;
    }
    var url = 'https://api.stripe.com/v1/events?created[gte]=' + lookbackStart + '&limit=100' +
              (after ? '&starting_after=' + after : '');
    var resp = UrlFetchApp.fetch(url, { method:'get', headers:{'Authorization':'Bearer '+secret}, muteHttpExceptions:true });
    if (resp.getResponseCode() !== 200) { Logger.log('Stripe API error: ' + resp.getContentText()); return; }
    var data = JSON.parse(resp.getContentText());
    var list = data.data || [];
    events = events.concat(list);
    if (!data.has_more || !list.length) break;
    after = list[list.length - 1].id;
  }

  // 古い順に処理する（新しい状態が最後に残るように）
  var processed = 0, maxCreated = lastSync;
  for (var i = events.length - 1; i >= 0; i--) {
    var ev = events[i];
    if (seenIds.indexOf(ev.id) !== -1) continue;
    try {
      processStripeEvent_(ev);
      processed++;
      seenIds.push(ev.id);
      if (ev.created > maxCreated) maxCreated = ev.created;
    } catch (err) {
      Logger.log('❌ Process error for ' + ev.id + ' (' + ev.type + '): ' + err + ' / stack: ' + (err.stack || ''));
    }
  }
  if (seenIds.length > STRIPE_SEEN_MAX) seenIds = seenIds.slice(-STRIPE_SEEN_MAX);
  props.setProperty('STRIPE_SEEN_EVENT_IDS', JSON.stringify(seenIds));
  if (maxCreated > lastSync) props.setProperty('STRIPE_LAST_SYNC', String(maxCreated + 1));
  Logger.log('processed ' + processed + ' events');
}
