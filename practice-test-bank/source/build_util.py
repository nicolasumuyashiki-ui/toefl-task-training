import re, html
plain = lambda t: html.unescape(re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', ' ', t))).replace(' ,', ',').strip()
words = lambda t: re.findall(r"[A-Za-z0-9][A-Za-z0-9'’:-]*", t)
wc = lambda t: len(words(t))
sents = lambda t: [s for s in re.split(r'(?<=[.?!])["”]?\s+(?=[A-Z"“])', re.sub(r'\b(Mr|Ms|Dr|a|p)\.(m\.)?', r'\1', t)) if wc(s)]
def syl(w):
    w = re.sub(r'[^a-z]', '', w.lower()); w = re.sub(r'(?:[^laeiouy]es|[^td]ed|[^laeiouy]e)$', '', w) if len(w) > 3 else w
    return max(1, len(re.findall(r'[aeiouy]{1,2}', w)))
def fk(t):
    w = words(t); return .39*len(w)/len(sents(t)) + 11.8*sum(map(syl, w))/len(w) - 15.59
def run(a, b):
    a = [x.lower() for x in words(a)]; b = ' ' + ' '.join(x.lower() for x in words(b)) + ' '
    return max([n for n in range(1, len(a)+1) for i in range(len(a)-n+1) if ' ' + ' '.join(a[i:i+n]) + ' ' in b] or [0])
