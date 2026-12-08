"""Regenerate the redistributable Chinese UI subset with fontTools and Brotli."""
import pathlib
import tempfile
import urllib.request
from fontTools import subset

ROOT = pathlib.Path(__file__).resolve().parents[1]
FAMILY = 'https://raw.githubusercontent.com/notofonts/noto-cjk/f8d157532fbfaeda587e826d4cd5b21a49186f7c/Serif/'
out = ROOT / 'public/fonts'
out.mkdir(parents=True, exist_ok=True)
sources = [ROOT / 'index.html', *(ROOT / 'src').rglob('*.ts')]
characters = ''.join(sorted({c for path in sources for c in path.read_text() if ord(c) > 127}))
with tempfile.TemporaryDirectory() as tmp:
    original = pathlib.Path(tmp) / 'NotoSerifCJKsc-Regular.otf'
    urllib.request.urlretrieve(FAMILY + 'OTF/SimplifiedChinese/NotoSerifCJKsc-Regular.otf', original)
    subset.main([str(original), '--text='+characters, '--flavor=woff2',
                 '--output-file='+str(out/'windtrace-cjk.woff2')])
urllib.request.urlretrieve(FAMILY+'LICENSE', out/'OFL.txt')
