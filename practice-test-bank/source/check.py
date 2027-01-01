#!/usr/bin/env python3
"""仕様チェック。使い方: python3 check.py <toefl-task-training> <下書きフォルダ>"""
import re, sys, os, glob, html
from collections import Counter
from content import *
from build_util import *
REPO, D = sys.argv[1], sys.argv[2]
bad = []
def ck(c, m):
    if not c: bad.append(m)
band = {'m1': (2.3, 3.3, 5), 'm2e': (1.8, 2.6, 4), 'm2h': (2.5, 3.7, 6)}
for k, c in CTW.items():
    t = [re.sub(r'\W+$', '', w) for w in c['target'].split()]; tot = wc(' '.join([c['intro'], c['target'], c['conclusion']]))
    m = [len(w) - len(w)//2 for w in t[::2]]; lo, hi, mx = band[k]
    print('CTW', k, 'words', tot, 'target', len(t), 'avg', sum(m)/10, 'max', max(m))
    ck(70 <= tot <= 100 and len(t) == 20 and lo <= sum(m)/10 <= hi and max(m) <= mx and min(map(len, t[::2])) >= 2, 'CTW ' + k)
    ck(len(set(t[::2])) == 10, 'CTW 重複語 ' + k)
def opts(tag, q, passage, lo, hi):
    ls = [wc(o) for o in q[1]]
    if q[3] != 'Vocabulary':
        ck(lo <= min(ls) and max(ls) <= hi, f'{tag} 選択肢の語数 {ls}')
        key = q[1]['ABCD'.index(q[2])]; r = run(key, passage); ck(r <= 4, f'{tag} 本文と{r}語連続一致: {key}')
        ck(ls['ABCD'.index(q[2])] <= min(max(l for i, l in enumerate(ls) if i != 'ABCD'.index(q[2])) + 2, 99), f'{tag} 正解だけ長い {ls}')
    ck(len(set(q[1])) == 4, tag + ' 選択肢重複')
for f, r in RDL.items():
    p = plain(' '.join(r['body'])); n = wc(p); lim = (50, 110) if len(r['qs']) == 2 else (105, 150)
    print('RDL', f, n, 'FK %.1f' % fk(p)); ck(lim[0] <= n <= lim[1], f'{f} {n}語')
    for q in r['qs']: opts(f, q, p, 4, 12)
for f, a in ACAD.items():
    ps = [plain(x) for x in a['paras']] + ([' '.join(a['insert'])] if 'insert' in a else []); p = ' '.join(ps); s = sents(p)
    print('ACAD', f, wc(p), '文平均 %.1f' % (wc(p)/len(s)), 'FK %.1f' % fk(p), 'keys', ''.join(q[2] if q else a['insert_key'] for q in a['qs']))
    ck(200 <= wc(p) <= 220, f'{f} {wc(p)}語')
    if a['level'] == 'Harder': ck(wc(p)/len(s) >= 17, f + ' 平均文長')
    for q in a['qs']:
        if q: opts(f, q, p, 4, 15)
ck(Counter(x[6] for x in LCR) == Counter('AABBCCDD'), 'LCR 正解の配分'); short = 0
for i, x in enumerate(LCR, 1):
    ls = [wc(o) for o in x[5]]; short += sum(ls)/4 <= 6; ck(min(ls) >= 3 and max(ls) <= 10 and max(ls) - min(ls) <= 4, f'LCR{i} {ls}'); ck(set(x[7]) == set('ABCD') - {x[6]}, f'LCR{i} 理由表')
ck(len({x[3] for x in LCR}) >= 6, 'LCR 型')
for n, S, lo, hi in (('CONV', CONV, 130, 168), ('ANN', ANN, 80, 110), ('TALK', TALK, 225, 262)):
    for i, s in enumerate(S, 1):
        t = ' '.join(l for _, l in s['lines']) if 'lines' in s else s.get('text') or ' '.join(s['paras'])
        print(n, i, wc(t), 'FK %.1f' % fk(t), ''.join(q[2] for q in s['qs'])); ck(lo <= wc(t) <= hi, f'{n}{i} {wc(t)}語')
        for q in s['qs']: opts(f'{n}{i}', q, t, 4, 12)
for i, x in enumerate(SENT, 1):
    print('SENT', i, len(x[3]), x[2], *x[3], x[4], '| extra', x[5]); ck(5 <= len(x[3]) <= 7 and wc(x[2]) <= 2 and wc(x[4]) <= 2, f'SENT{i}'); ck(len(set(x[3])) == len(x[3]) and x[5] not in x[3], f'SENT{i} 重複'); ck(not re.search(r'[.?!]', ''.join(x[3])), f'SENT{i} 句読点')
ck(sum(bool(x[5]) for x in SENT) <= 5, '使わない語は半分以下')
print('DISC', wc(DISC['text']), wc(DISC['s1'][1]), wc(DISC['s2'][1])); ck(60 <= wc(DISC['text']) <= 80 and all(40 <= wc(DISC[k][1]) <= 60 for k in ('s1', 's2')), 'DISC 語数')
L = [wc(s) for s in LR['lines']]; print('LR', L); ck(all(a <= n <= b for n, (a, b) in zip(L, [(5,6),(7,8),(9,11),(11,13),(13,15),(15,17),(18,22)])), f'LR {L}')
alltext = open(D + '/review.md', encoding='utf8').read()
opt_lines = [o for S in (RDL.values(), ACAD.values(), CONV, ANN, TALK) for s in S for q in s['qs'] if q for o in q[1]] + [o for x in LCR for o in x[5]]
ck(not any(re.search('[—;–]', o) for o in opt_lines), '選択肢にダッシュ')
old = r'(?i)lighthouse|mangrove|cryptograph|shuttle|epigenet|linguistic relat|famine|café hours|library hours|volunteer event|solar energy|registrar|carlsbad|aquarium|bennett|test ?3|cherry orchard|counsel'
for f in glob.glob(D + '/*.html'):
    t = re.sub(r'[A-Za-z0-9+/=]{200,}', '', open(f, encoding='utf8').read()); h = set(re.findall(old, t)); ck(not h, f'{os.path.basename(f)} に模試3の名残: {h}')
for src, base in [(RDL, 'qs'), (ACAD, 'qs')]:
    for f, r in src.items():
        n0 = 11 if len(r['qs']) == 2 or 'academic1' in f else 16 if src is ACAD else 13
        want = {f'q{n0+i}': q[2] for i, q in enumerate(r['qs']) if q}
        tabs = [dict(re.findall(r"(q\d+): ?['\"]([A-D])", b)) for b in re.findall(r'var \w+ = \{([^}]*q1\d[^}]*)\}', open(f'{D}/{f}', encoding='utf8').read())]
        ck(tabs and all(t == want for t in tabs), f'{f} 正解表の食い違い {want} {tabs}')
print('\n不合格:', *(bad or ['なし']), sep='\n - '); sys.exit(bool(bad))
