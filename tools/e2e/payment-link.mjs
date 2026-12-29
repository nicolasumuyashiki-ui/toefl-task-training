// tools/e2e/payment-link.mjs — 「すでにお支払い済みの方」の紐づけを端から端まで確かめる
//
// 本物の billing.html と docs/gas-payment-link.js をつなぎ、決済メールと違うメールで登録した
// 人が、確認コードで自分の契約を紐づけてタスクを開けるようになるまでを通す。
// 使い方は writing-save.mjs と同じ（8777 番で配信してから node tools/e2e/payment-link.mjs）。
// 本番の GAS・シートには一切アクセスしない。
import { chromium } from 'playwright';
import { makeGas } from './fakegas.mjs';

const BASE = 'http://127.0.0.1:8777', SHOTS = process.env.SHOTS || '';
let bad = 0;
const check = (n, ok, d = '') => { if (!ok) bad++; console.log((ok ? '  ✅ ' : '  ❌ ') + n + (d ? '  — ' + d : '')); };
const SUB = ['customer_id', 'user_id', 'email', 'status', 'amount', 'started_at', 'updated_at'];
const seed = () => ({
  USERS: [['id', 'password', 'name', 'email'], ['child', 'pw-child', 'テスト生徒', 'child@example.com'], ['paid', 'pw-paid', '契約中', 'paid@example.com']],
  SUBSCRIPTIONS: [SUB, ['c1', '', 'parent@example.net', 'active', 3980, '2026-12-01', ''], ['c2', 'paid', 'paid@example.com', 'active', 3980, '2026-12-01', '']],
  INVOICES: [['invoice_id', 'customer_id', 'user_id'], ['i1', 'c1', '']],
  ANSWERS: [['timestamp', 'userId', 'userName', 'set', 'answers', 'score', 'hc', 'ht', 'attempt', 'total']],
  PROGRESS: [['updatedAt', 'userId', 'task', 'practice', 'state']],
});
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });

async function open(gas, id, pass, opt = {}) {
  const ctx = await browser.newContext({ viewport: opt.phone ? { width: 390, height: 844 } : { width: 1280, height: 900 } });
  ctx.errors = [];
  await ctx.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.hostname === '127.0.0.1') return route.continue();
    if (url.hostname !== 'script.google.com') return route.abort();
    const q = Object.fromEntries(url.searchParams);
    if (opt.undeployed && /PaymentLink/.test(q.action)) return route.fulfill({ contentType: 'application/javascript', body: q.callback + '({"success":false,"error":"unknown_action"})' });
    const r = gas.handle(req.method(), q);
    return route.fulfill({ contentType: r.contentType, body: r.body });
  });
  const p = await ctx.newPage();
  p.on('pageerror', e => ctx.errors.push(e.message));
  await p.goto(BASE + '/index.html');
  await p.fill('#loginId', id); await p.fill('#loginPass', pass);
  await Promise.all([p.waitForURL(/menu\.html/), p.click('#btnLogin')]);
  if (opt.viaMenu) await p.waitForFunction(() => document.querySelector('.skill-card[aria-disabled="true"]'));
  await p.goto(BASE + '/billing.html?gate=subscribe');
  await p.waitForFunction(() => getComputedStyle(document.getElementById('subChecking')).display === 'none');
  return { ctx, p };
}
const shot = (p, n) => SHOTS ? p.locator('.plan-card').screenshot({ path: `${SHOTS}/${n}.png` }) : null;
const code = gas => gas.mails.at(-1).body.match(/(\d{6})/)[1];

async function full() {
  console.log('[紐づけ] 決済と違うメールで登録した人が、自分で紐づけて使えるようになる');
  const gas = makeGas(seed()), { ctx, p } = await open(gas, 'child', 'pw-child', { viaMenu: true });
  check('未契約の画面に「すでにお支払い済みの方」が出る', await p.isVisible('#payLink'));
  await shot(p, 'link-1');
  await p.click('#subscribeBtn'); await p.click('[data-paid]');
  check('申し込みの確認画面からも紐づけに進める', await p.isVisible('#payLinkEmailForm') && !(await p.$('#tckBuyBd')));
  await p.fill('#payLinkEmail', 'abc'); await p.click('#payLinkSend');
  check('形式の間違いはその場で知らせる', (await p.innerText('#payLinkMsg')).includes('形式') && gas.mails.length === 0);
  await p.fill('#payLinkEmail', 'Parent@example.net'); await p.click('#payLinkSend');
  await p.waitForSelector('#payLinkCodeForm:not([hidden])');
  check('コードは決済メールに届く', gas.mails.length === 1 && gas.mails[0].to === 'parent@example.net');
  await shot(p, 'link-2');
  const c = code(gas);
  await p.fill('#payLinkCode', c === '123456' ? '654321' : '123456'); await p.click('#payLinkConfirm');
  await p.waitForSelector('#payLinkMsg.err');
  check('違うコードでは紐づかない', gas.sheets.SUBSCRIPTIONS.rows[1][1] === '');
  await p.fill('#payLinkCode', c.replace(/\d/g, d => String.fromCharCode(d.charCodeAt(0) + 0xFEE0))); // 全角でも可
  await p.click('#payLinkConfirm');
  await p.waitForSelector('#statusInner.success');
  check('シートの契約に ID が入る', gas.sheets.SUBSCRIPTIONS.rows[1][1] === 'child' && gas.sheets.INVOICES.rows[1][2] === 'child');
  await p.waitForFunction(() => document.querySelector('#planStatus .pill.active'));
  check('契約中の表示に変わり、申し込みと紐づけの欄は消える', !(await p.isVisible('#subscribeBtn')) && !(await p.isVisible('#payLink')));
  await p.goto(BASE + '/menu.html'); await p.waitForTimeout(800);
  check('メニューのロックがすぐ外れる', !(await p.$('.skill-card[aria-disabled="true"]')));
  check('ページエラーなし', ctx.errors.length === 0, ctx.errors.join(' | '));
  await ctx.close();
}
async function active() {
  const gas = makeGas(seed()), { ctx, p } = await open(gas, 'paid', 'pw-paid');
  check('[契約中] 紐づけの欄は出ない', !(await p.isVisible('#payLink')));
  await ctx.close();
}
async function undeployed() {
  const gas = makeGas(seed()), { ctx, p } = await open(gas, 'child', 'pw-child', { undeployed: true, phone: true });
  await p.click('#payLinkOpen'); await p.fill('#payLinkEmail', 'parent@example.net'); await shot(p, 'link-sp'); await p.click('#payLinkSend');
  await p.waitForSelector('#payLinkMsg.err');
  check('[GAS 未反映] 壊れずに問い合わせ先を案内する', (await p.innerText('#payLinkMsg')).includes('reps-support') && await p.isVisible('#subscribeBtn'));
  check('[スマホ] 横にはみ出さない', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await ctx.close();
}
async function menuRefresh() {
  // 「未契約」を覚えたままにせず、スタッフがシートで紐づけたらメニューの再表示だけで使えること
  const gas = makeGas(seed()), { ctx, p } = await open(gas, 'child', 'pw-child', { viaMenu: true });
  const locked = () => p.$('.skill-card[aria-disabled="true"]').then(x => !!x);
  await p.goto(BASE + '/menu.html');
  await p.waitForTimeout(600);
  check('[メニュー] 未契約のうちはロックされたまま', await locked());
  gas.sheets.SUBSCRIPTIONS.rows[1][1] = 'child';
  let loads = 0; p.on('load', () => loads++);
  await p.goto(BASE + '/reading/menu.html');
  await p.waitForFunction(() => !document.querySelector('.practice-btn[aria-disabled="true"]') && /"active":true/.test(sessionStorage.getItem('tck_sub_status_child') || ''), null, { timeout: 10000 });
  await p.waitForTimeout(800);
  check('[メニュー] 紐づけ後は、開き直すだけでロックが外れる', !(await p.$('.practice-btn[aria-disabled="true"]')) && loads <= 2, '読み込み ' + loads + ' 回');
  check('[メニュー] エラーなし', ctx.errors.length === 0, ctx.errors.join(' | '));
  await ctx.close();
}
const r = await Promise.allSettled([full(), active(), undeployed(), menuRefresh()]);
r.forEach(x => { if (x.status === 'rejected') { bad++; console.log('  ❌ 例外 ' + x.reason); } });
await browser.close();
console.log(bad ? `==== 不合格 ${bad}` : '==== すべて合格');
process.exit(bad ? 1 : 0);
