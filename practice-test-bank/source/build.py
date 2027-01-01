#!/usr/bin/env python3
"""content.py から模試4の下書き（HTML・台本・解答）を作る。
使い方: python3 build.py <toefl-task-training のフォルダ> <出力フォルダ>
下書き置き場に置くときは最後に --bank を付ける。公開用（practice-test/testN/）は付けない。
ひな形は practice-test/test3（読むだけ）。音声は作らない。"""
import base64, glob, html, json, os, re, shutil, sys
from content import *
REPO, OUT = sys.argv[1], sys.argv[2]
T3, T2 = (os.path.join(REPO, 'practice-test', d) for d in ('test3', 'test2'))
BR = '<break time="500ms"/>'
os.makedirs(OUT + '/scripts', exist_ok=True)
P = {}
for f in glob.glob(T3 + '/*.html'):
    P[os.path.basename(f)] = open(f, encoding='utf8').read()

def sub(f, pat, rep, n=1, flags=re.S):
    new, k = re.subn(pat, lambda m: rep(m) if callable(rep) else rep, P[f], flags=flags)
    if (n is None and k == 0) or (n is not None and k != n):
        sys.exit(f'{f}: 置き換え箇所が {k} 件（想定 {n}）: {pat[:70]}')
    P[f] = new
js = lambda x: json.dumps(x, ensure_ascii=False)
esc = lambda t: html.escape(t, quote=False)

# ── 共通
sub('index.html', r'Full Length Test 3', 'Full Length Test 4')
sub('index.html', r'practice-test/test3/', 'practice-test/test4/')
sub('results.html', r"testId:(\s+)'3'\s+// Test 3", lambda m: f"testId:{m[1]}'4'   // Test 4")
sub('results.html', r'This page is Test 3', 'This page is Test 4')
sub('results.html', r"=== '3'", "=== '4'")

# ── CTW
def blanks(target):
    out = []
    for i, tok in enumerate(target.split()):
        w = re.sub(r'[.,;:!?]+$', '', tok); p = tok[len(w):]
        out.append(dict(w=w, p=p, blank=i % 2 == 0, s=w[:len(w)//2], a=w[len(w)//2:]))
    return out
for k, f in (('m1', 'reading-ctw.html'), ('m2e', 'reading-m2e-ctw.html'), ('m2h', 'reading-m2h-ctw.html')):
    c = CTW[k]; b = blanks(c['target'])
    if k == 'm1':
        tgt = ',\n'.join('    {w:%s, a:%s, s:%s, p:%s}' % (js(x['w']), js(x['a']) if x['blank'] else 'null', js(x['s']) if x['blank'] else 'null', js(x['p'])) for x in b)
        sub(f, r'var D = \{.*?\n\};', 'var D = {\n  intro: %s,\n  conclusion: %s,\n  target: [\n%s\n  ]\n};' % (js(c['intro']), js(c['conclusion']), tgt))
    else:
        assert not any(x['p'] for x in b if x['blank']), '空所の直後に句読点は置けない'
        sub(f, r'var intro = "[^\n]*', 'var intro = %s;' % js(c['intro']))
        sub(f, r'var conclusion = "[^\n]*', 'var conclusion = %s;' % js(c['conclusion']))
        sub(f, r'var blanks = \[[^\]]*\];', 'var blanks = [\n' + ',\n'.join('  {given:%s, answer:%s}' % (js(x['s']), js(x['a'])) for x in b if x['blank']) + '\n];')
        sub(f, r'var fullWords = \[[^\]]*\];', 'var fullWords = [\n' + ',\n'.join('  ' + js(x['w'] + x['p']) for x in b if not x['blank']) + '\n];')
# 旧題材の名残（未使用の断片・コメント）
for f in ('reading-m2e-ctw.html', 'reading-m2h-ctw.html'):
    P[f] = re.sub(r'(?m)^   Topic: .*', '   Topic: ' + CTW['m2e' if 'm2e' in f else 'm2h']['topic'], P[f])
    P[f] = re.sub(r'/\* Surrounding text fragments.*?\*/\s*var fragments = \[.*?\];\s*', '', P[f], flags=re.S)
    P[f] = re.sub(r'/\*(?:(?!\*/).)*10 full words(?:(?!\*/).)*\*/', '/* 10 blanks alternating with 10 full words */', P[f], flags=re.S)

# ── 四択の差し替え
def setq(f, num, q, opts, key):
    sub(f, r'(<span class="question-number">%d\.</span>).*?</p>' % num, lambda m: m[1] + ' ' + esc(q) + '</p>')
    for L, t in zip('ABCD', opts):
        sub(f, r'(data-q="q%d" data-v="%s".*?<span class="option-text">).*?</span>' % (num, L), lambda m: m[1] + esc(t) + '</span>')
    # 正解表はページ内に2か所あることがある（画面用と採点用の var key）。必ず全部直す
    sub(f, r"(var (?:correctAnswers|answers|key) = \{[^}]*?q%d:\s*['\"])[A-D]" % num, lambda m: m[1] + key, n=None)
    P[f] = re.sub(r"(var key = \{[^}]*\};)[^\n]*", r"\1", P[f])
for f, r in RDL.items():
    if r['kind'] == 'notice':
        body = '<div class="notice-container">\n      <div class="notice-header">%s</div>\n      <div class="notice-body">\n%s\n      </div>\n      <div class="notice-footer">%s</div>\n    </div>' % (r['head'], '\n'.join('        <p>%s</p>' % x for x in r['body']), r['foot'])
        start = '<div class="notice-container">'
    else:
        body = '<div class="email-container">\n      <div class="email-subject">Subject: %s</div>\n      <div class="email-meta">\n        <span><strong>From:</strong> %s</span>\n        <span><strong>To:</strong> %s</span>\n        <span><strong>Date:</strong> %s</span>\n      </div>\n      <div class="email-body">\n%s\n      </div>\n    </div>' % (r['subject'], r['frm'], r['to'], r['date'], '\n'.join('        <p>%s</p>' % x for x in r['body']))
        start = '<div class="email-container">'
    sub(f, start + r'.*?(?=\s*<!-- RIGHT: Questions -->)', body + '\n  </div>\n')
    first = 11 if len(r['qs']) == 2 else 13
    for i, (q, o, k, _) in enumerate(r['qs']): setq(f, first + i, q, o, k)
for f, a in ACAD.items():
    paras = ['    <p>%s</p>' % x for x in a['paras']]
    first = 11 if 'academic1' in f else 16
    if 'insert' in a:
        paras.append('    <p id="insertionParagraph">%s</p>' % ' '.join(a['insert']))
        sq = ''.join('%s <span class="insert-square" data-insert="%s">\\u25A0</span> ' % (x, L) for x, L in zip(a['insert'], 'ABCD')).rstrip()
        assert not any("'" in x for x in a['insert'])
        sub(f, r"var normalParagraphHTML = [^\n]*", lambda m: "var normalParagraphHTML = '%s';" % ' '.join(a['insert']))
        sub(f, r"var insertionParagraphHTML = [^\n]*", lambda m: "var insertionParagraphHTML = '%s';" % sq)
        sub(f, r'var insertSentenceText = [^\n]*', 'var insertSentenceText = %s;' % js(a['insert_sentence']))
        sub(f, r'var correctInsertion = "."', 'var correctInsertion = "%s"' % a['insert_key'])
        sub(f, r"var sentences = \[.*?\];", 'var sentences = [\n    ' + ',\n    '.join(map(js, a['insert'])) + '\n  ];')
        sub(f, r'(class="insertion-sentence-display">).*?</p>', lambda m: m[1] + a['insert_sentence'] + '</p>')
    sub(f, r'(<h2 class="passage-title">).*?</h2>', lambda m: m[1] + a['title'] + '</h2>')
    sub(f, r'(<div class="passage-content">).*?</div>', lambda m: m[1] + '\n' + '\n'.join(paras) + '\n  </div>')
    for i, q in enumerate(a['qs']):
        if q: setq(f, first + i, *q[:3])

# ── 見直し画面の一覧の説明（模試1の題材名が残っていたため全部作り直す）
D_TYPE = {'Main Idea': 'Identify the main idea.', 'Purpose': 'Identify the main purpose.', 'Factual': 'Answer a factual question.', 'Negative Factual': 'Find the option that does not fit.', 'Inference': 'Make an inference.', 'Vocabulary': 'Identify the meaning of a word in context.', 'Rhetorical Purpose': "Explain the author's purpose.", 'Organization': 'Identify how paragraphs are related.', "Author's Conclusion": "Identify the author's conclusion.", None: 'Insert a sentence.'}
desc = {}
for k, f in (('m1', 'reading-ctw.html'), ('m2e', 'reading-m2e-ctw.html'), ('m2h', 'reading-m2h-ctw.html')):
    desc[f, '1-10'] = 'Fill in the missing letters in a paragraph about %s.' % CTW[k]['desc']
for f, r in RDL.items():
    n0 = 11 if len(r['qs']) == 2 else 13
    for i, q in enumerate(r['qs']): desc[f, str(n0+i)] = 'Read %s. %s' % ('a notice' if r['kind'] == 'notice' else 'an email', D_TYPE[q[3]])
for f, a in ACAD.items():
    n0 = 11 if 'academic1' in f else 16
    for i, q in enumerate(a['qs']): desc[f, str(n0+i)] = D_TYPE[q[3] if q else None]
for f in P:
    if f.startswith('reading-'):
        P[f] = re.sub(r'(\{no:"([\d-]+)",[^\n]*?desc:)"(?:[^"\\]|\\.)*"([^\n]*?page:"([^"]+)")',
                      lambda m: m[1] + js(desc[m[4], m[2]]) + m[3], P[f])

# ── Listening
ch = lambda o: '[' + ','.join("{letter:'%s',text:%s}" % (L, js(t)) for L, t in zip('ABCD', o)) + ']'
rows = []
for i, (sp, voice, lv, ty, line, o, k, why) in enumerate(LCR):
    rows.append("    {\n        id:%d, speaker:'%s', imageKey:'%s', imageIdx:%d,\n        audio:'lcr-q%d.mp3',\n        choices:%s, answer:'%s'\n    }" % (i+1, sp, 'female' if sp == 'woman' else 'male', i//2, i+1, ch(o), k))
sub('listening-lcr.html', r'const questions = \[.*?\n\];', 'const questions = [\n' + ',\n'.join(rows) + '\n];')
def pages(f, sets, n0, pre):
    r, n = [], n0
    for i, s in enumerate(sets, 1):
        for j, (q, o, k, _) in enumerate(s['qs']):
            r.append("    {audio:%s, image:%s%d_IMAGE, questionNum:%d, questionText:%s, choices:%s, answer:'%s'}" % ("'%s%d.mp3'" % (pre, i) if j == 0 else 'null', pre.upper(), i, n, js(q), ch(o), k)); n += 1
    sub(f, r'const pages = \[.*?\n\];', 'const pages = [\n' + ',\n'.join(r) + '\n];')
pages('listening-conv.html', CONV, 9, 'conv'); pages('listening-announce.html', ANN, 13, 'ann'); pages('listening-academic.html', TALK, 17, 'talk')
P['listening-conv.html'] = re.sub(r'/\* (?:Conv \d: [^\n]*|=+ PLACEHOLDER IMAGES[^\n]*)\*/\n', '', P['listening-conv.html'])

# ── Writing
items = []
for i, (g, a, fs, b, fe, extra, scene, typ) in enumerate(SENT, 1):
    d = dict(id=i, gender=g, prompt=a, fixedStart=fs, fixedEnd=fe, blanks=b, answer=b)
    if extra: d['extra'] = [extra]
    items.append(json.dumps(d, ensure_ascii=False))
sub('writing-sentence.html', r'const questions=\[.*?\n\];', 'const questions=[\n' + ',\n'.join(items) + '\n];')
sub('writing-sentence.html', r'const wb=shuffle\(q\.blanks\);', 'const wb=shuffle(q.blanks.concat(q.extra||[]));  // extra = 使わない語（公式テストと同じ形式）')
f = 'writing-email.html'
sub(f, r'(<strong>Scenario</strong><br><br>\s*).*?(\s*</div>)', lambda m: m[1] + EMAIL['scenario'] + m[2])
sub(f, r'(<p class="task-instruction">).*?</p>', lambda m: m[1] + 'Write an email to %s. In your email, do the following:</p>' % EMAIL['to_name'].split(',')[0])
sub(f, r'(<ul class="task-points">).*?(\s*</ul>)', lambda m: m[1] + ''.join('\n          <li>%s</li>' % t for t in EMAIL['tasks']) + m[2])
sub(f, r'(<strong>To:</strong> ).*?<br>', lambda m: m[1] + EMAIL['to'] + '<br>')
sub(f, r'(<strong>Subject:</strong> )[^\n]*', lambda m: m[1] + EMAIL['subject'])
f = 'writing-discussion.html'
sub(f, r'(Your professor is teaching a class on <strong>).*?</strong>', lambda m: m[1] + DISC['field'] + '</strong>')
def card(cls, name, text): return '<div class="post-card %s">\n        <div class="post-author%s">%s</div>\n        <div class="post-body">%s</div>\n      </div>' % (cls, ' prof' if cls == 'professor' else '', name, text)
sub(f, r'<div class="post-card professor">.*?(?=\n    </div>\n    <div class="right-panel">)', card('professor', DISC['prof'], DISC['text']) + '\n      ' + card('student', *DISC['s1']) + '\n      ' + card('student', *DISC['s2']))

# ── Speaking（LR の絵は仮、TI は模試2の女性面接者の画像）
# 場面の絵：全体は白黒、話題の部分だけカラー＋形に沿った太い枠（音声の開始から復唱が終わるまで）
HERE = os.path.dirname(os.path.abspath(__file__))
LR_IMG = 'data:image/webp;base64,' + base64.b64encode(open(HERE + '/lr-scene.webp', 'rb').read()).decode()
LR_HL = json.load(open(HERE + '/lr-highlight.json'))
assert sorted(LR_HL) == [str(i) for i in range(1, len(LR['lines']) + 1)]
f = 'speaking-lr.html'
sub(f, r'(<div class="scenario-text">).*?</div>', lambda m: m[1] + LR['scenario'] + '</div>')
sub(f, r'(id="scenarioImage" src=")[^"]*(" alt=")[^"]*', lambda m: m[1] + LR_IMG + m[2] + LR['alt'])
sub(f, r'</style>', lambda m: """.image-container{position:relative;width:100%}
.image-container .scenario-image{max-width:min(400px,100%)!important;height:auto;filter:grayscale(1) brightness(1.12) contrast(.86)}
.hl-layer{position:absolute;pointer-events:none;opacity:0;border-radius:8px;overflow:hidden}
.hl-layer.on{opacity:1}
.hl-edge{fill:#00a88f;stroke:#00a88f;stroke-width:22px;stroke-linejoin:round}
</style>""")
sub(f, r'(<img class="scenario-image"[^>]*>)', lambda m: m[1] + '<svg class="hl-layer" id="hlLayer" viewBox="0 0 1024 1024" aria-hidden="true"><defs><clipPath id="hlClip"><path id="hlClipPath"/></clipPath></defs><path class="hl-edge" id="hlEdge"/><image id="hlImage" width="1024" height="1024" clip-path="url(#hlClip)"/></svg>')
sub(f, r'(function playQuestion\(qNum\)\{\s*if\(qNum>totalQuestions\)\{)(showComplete\(\);return;\})', lambda m: """var highlightPaths = """ + json.dumps(LR_HL) + """;
function placeHighlight(){
  var img=document.getElementById('scenarioImage'),svg=document.getElementById('hlLayer');
  svg.style.left=img.offsetLeft+img.clientLeft+'px';svg.style.top=img.offsetTop+img.clientTop+'px';
  svg.style.width=img.clientWidth+'px';svg.style.height=img.clientHeight+'px';
}
function setHighlight(q){
  var svg=document.getElementById('hlLayer'),d=highlightPaths[q];
  if(!d){svg.classList.remove('on');return;}
  placeHighlight();
  document.getElementById('hlEdge').setAttribute('d',d);
  document.getElementById('hlClipPath').setAttribute('d',d);
  document.getElementById('hlImage').setAttribute('href',document.getElementById('scenarioImage').src);
  svg.classList.add('on');
}
window.addEventListener('resize',placeHighlight);
""" + m[1] + 'setHighlight(0);' + m[2] + '\n  setHighlight(qNum);')
f = 'speaking-ti.html'
img = re.search(r'<div class="interviewer-frame">\s*(<img [^>]*>)', open(T2 + '/speaking-ti.html', encoding='utf8').read())[1]
sub(f, r'(<div class="interviewer-frame">\s*)<img [^>]*>', lambda m: m[1] + img)
sub(f, r'(<div class="interviewer-name">).*?</div>', lambda m: m[1] + TI['name'] + '</div>')

if '--bank' in sys.argv:  # 下書き置き場（practice-test-bank/下書き名/）用：共通部品は practice-test/ のものを使う
    for f in P: P[f] = re.sub(r'''(["'(])\.\./(?!\.\./)''', r'\1../../practice-test/', P[f])
for f, s in P.items(): open(os.path.join(OUT, f), 'w', encoding='utf8').write(s)

# ── 音声（source/audio → 各ページが読む場所）
AU = HERE + '/audio/'
for f in glob.glob(AU + '*.mp3'):
    b = os.path.basename(f); m = re.match(r'(lr|ti)-(.+)\.mp3$', b)
    d = OUT + '/' + ('audio/%s/practice-1/%s.mp3' % (m[1], 'audio_' + m[2] if m[2].isdigit() else m[2]) if m else b)
    os.makedirs(os.path.dirname(d), exist_ok=True); shutil.copyfile(f, d)
shutil.copyfile(T3 + '/listening-intro.mp3', OUT + '/listening-intro.mp3')

# ── 台本（音声生成用）
say = lambda t: re.sub(r'(?<=[.?!]) (?=[A-Z])', ' %s ' % BR, t)
L = ['# 模試4 リスニング台本', '', '音声は生成済み（Runway・eleven_v4）。`<break>` は間の目安で、長さは audio_process.py で整えた。**英文を直すときは音声も作り直す。**', '', '## LCR（Q1–8）', '']
for i, (sp, v, lv, ty, line, o, k, why) in enumerate(LCR, 1):
    L += ['### Q%d — lcr-q%d.mp3（%s / %s / %s / 声: %s）' % (i, i, sp, v, lv, LCR_CAST[i-1]), '', '> ' + line, ''] + ['- (%s) %s' % x for x in zip('ABCD', o)] + ['', '正解 **%s**（%s）' % (k, ty), '', '| 誤答 | 理由 |', '|---|---|'] + ['| %s | %s |' % x for x in why.items()] + ['']
def qa(s, n):
    r = []
    for j, (q, o, k, t) in enumerate(s['qs']): r += ['**Q%d** %s（%s）' % (n+j, q, t), ''] + ['- (%s) %s%s' % (l, x, ' ✅' if l == k else '') for l, x in zip('ABCD', o)] + ['']
    return r
n = 9
for i, c in enumerate(CONV, 1):
    L += ['## Conversation %d — conv%d.mp3' % (i, i), '', '場面: %s／声: %s（%s）' % (c['setting'], c['voices'], c['cast']), '', 'Narrator (Leslie): ' + c['narr'], BR]
    L.append(('\n%s\n' % BR).join('%s: %s' % x for x in c['lines'])); L += [''] + qa(c, n); n += 2
for i, a in enumerate(ANN, 1):
    L += ['## Announcement %d — ann%d.mp3' % (i, i), '', '声: %s（%s）' % (a['voice'], a['cast']), '', 'Narrator (Leslie): ' + a['narr'], BR, say(a['text']), ''] + qa(a, n); n += 2
for i, t in enumerate(TALK, 1):
    L += ['## Academic Talk %d — talk%d.mp3（%s）' % (i, i, t['level']), '', 'トピック: %s／声: %s（%s）' % (t['topic'], t['voice'], t['cast']), '', 'Narrator (Leslie): ' + t['narr'], BR, '\n<break time="900ms"/>\n'.join(say(p) for p in t['paras']), ''] + qa(t, n); n += 4
open(OUT + '/scripts/listening.md', 'w', encoding='utf8').write('\n'.join(L))
L = ['# 模試4 スピーキング台本', '', '## Listen and Repeat — ' + LR['topic'], '', '声: ' + LR['voice'] + '（Katie）', '', '- scenario.mp3: ' + say(LR['scenario'])] + ['- audio_%d.mp3: %s（%d語）' % (i, s, len(s.split())) for i, s in enumerate(LR['lines'], 1)]
L += ['', '### 場面の絵の指示文（Runway・1:1・生成済み）', '', LR['image'], '', '## Take an Interview — ' + TI['topic'], '', '- narrator.mp3（%s）: %s' % (TI['narrator_voice'], say(TI['narrator']))] + ['- audio_%d.mp3（%s・%s）: %s' % (i, TI['name'], TI['voice'], re.sub(r'(<break[^>]*>) <break[^>]*>', r'\1', say(q))) for i, q in enumerate(TI['qs'], 1)]
open(OUT + '/scripts/speaking.md', 'w', encoding='utf8').write('\n'.join(L) + '\n')

# ── 確認用（問題・正解・解説を1つに）
A = ['# 模試4 確認用：問題・正解・解説', '', '社内確認用。生徒には見せない。', '']
def rq(n, q, o, k, t, e):
    return ['**Q%d.** %s（%s）' % (n, q, t), ''] + ['- %s(%s) %s%s' % ('**' if l == k else '', l, x, '** ✅' if l == k else '') for l, x in zip('ABCD', o)] + ['', '解説: ' + e, '']
def ctw(k):
    c = CTW[k]; b = blanks(c['target'])
    q = ' '.join((x['s'] + '＿'*len(x['a']) if x['blank'] else x['w']) + x['p'] for x in b)
    return ['### 単語の穴埋め — ' + c['topic'], '', '%s **%s** %s' % (c['intro'], q, c['conclusion']), '', '正解: ' + ' / '.join(x['w'] for x in b if x['blank']), '']
strip = lambda t: re.sub(r'<br>', ' ', re.sub(r'</?(?:strong|span)[^>]*>', '**', t))
def rdl(f, E):
    r = RDL[f]; n0 = 11 if len(r['qs']) == 2 else 13
    o = ['### ' + r['topic'], ''] + sum((['> ' + html.unescape(strip(x)), '>'] for x in ([r.get('head') or 'Subject: ' + r['subject']] + r['body'])), []) + ['']
    for i, q in enumerate(r['qs']): o += rq(n0+i, *q, E[n0+i])
    return o
def ac(f, E):
    a = ACAD[f]; n0 = 11 if 'academic1' in f else 16
    o = ['### 学術文 — ' + a['title'], ''] + sum((['> ' + strip(x), '>'] for x in a['paras']), [])
    if 'insert' in a: o += ['> ' + ' '.join('%s [%s]' % x for x in zip(a['insert'], 'ABCD'))]
    o += ['']
    for i, q in enumerate(a['qs']):
        o += rq(n0+i, *q, E[n0+i]) if q else ['**Q%d.** 文の挿入: “%s” → 正解 **%s**' % (n0+i, a['insert_sentence'], a['insert_key']), '', '解説: ' + E[n0+i], '']
    return o
A += ['## Reading 前半（Module 1）', ''] + ctw('m1') + rdl('reading-rdl1.html', EXP) + rdl('reading-rdl2.html', EXP) + ac('reading-academic.html', EXP)
A += ['## Reading 後半・易しめ（Module 2 Easier）', ''] + ctw('m2e') + rdl('reading-m2e-rdl1.html', EXP_M2E) + rdl('reading-m2e-rdl2.html', EXP_M2E)
A += ['## Reading 後半・難しめ（Module 2 Harder）', ''] + ctw('m2h') + ac('reading-m2h-academic1.html', EXP_M2H) + ac('reading-m2h-academic2.html', EXP_M2H)
A += ['## Listening', '', '### 応答選択（Q1–8）', '']
for i, (sp, v, lv, ty, line, o, k, why) in enumerate(LCR, 1): A += ['**Q%d.** %s' % (i, line), ''] + ['- %s(%s) %s%s' % ('**' if l == k else '', l, x, '** ✅' if l == k else '') for l, x in zip('ABCD', o)] + ['']
n = 9
for s in CONV + ANN + TALK:
    txt = ['> %s: %s  ' % x for x in s['lines']] if 'lines' in s else sum((['> ' + p, '>'] for p in s.get('paras', [s.get('text')])), [])
    A += ['### ' + (s.get('topic') or s['setting']), ''] + txt + ['']
    for q in s['qs']: A += rq(n, *q, EXP_L[n]); n += 1
A += ['## Writing', '', '### 並べ替え（Q1–10）', '', '| # | A | B（正解） | 使わない語 |', '|---|---|---|---|']
for i, (g, a, fs, b, fe, x, sc, ty) in enumerate(SENT, 1): A.append('| %d | %s | %s %s%s | %s |' % (i, a, fs, ' '.join(b), fe if len(fe) == 1 else ' ' + fe, x or '—'))
A += ['', '### 会話の整合チェック', '', '| # | 場面と情報差 | 応答の型 | A と B を1人で続けて言うと不自然か |', '|---|---|---|---|'] + ['| %d | %s | %s | 不自然（＝合格） |' % (i, x[6], x[7]) for i, x in enumerate(SENT, 1)]
A += ['', '### メール', '', EMAIL['scenario'], ''] + ['- ' + t for t in EMAIL['tasks']] + ['', '件名: ' + EMAIL['subject'], '', '### ディスカッション（%s）' % DISC['field'], '', '**%s**: %s' % (DISC['prof'], DISC['text']), '', '**%s**: %s' % DISC['s1'], '', '**%s**: %s' % DISC['s2'], '']
A += ['## Speaking', '', '### 復唱', '', LR['scenario'], ''] + ['%d. %s' % x for x in enumerate(LR['lines'], 1)] + ['', '### 面接（%s）' % TI['topic'], '', TI['narrator'], ''] + ['%d. %s' % (i, re.sub(r' <break[^>]*>', '', q)) for i, q in enumerate(TI['qs'], 1)]
open(OUT + '/review.md', 'w', encoding='utf8').write('\n'.join(A) + '\n')
print('OK', len(P), 'pages')
