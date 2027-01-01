# 模試の下書き置き場
公開前の模試を置くフォルダ。アプリのどの画面からもリンクしない。公開するときに practice-test/testN/ へ移す。
※ このリポジトリは公開なので、ここに置いた問題と正解は GitHub 上で誰でも読める。

- progress.md … 進行表 ／ test-draft-*/review.md … 問題・正解・解説
- source/content.py … 問題の正本
- 直したら build.py（組み立て）→ check.py（検査）の順に実行する
- build.py は、ここに置くとき --bank を付ける。practice-test/testN/ に公開するときは付けずに作り直す
- 英文を直したら、その音声も作り直し、audio_process.py（間・音量の調整と台本との照合）を通して source/audio に置く
