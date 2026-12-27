"""Build renamed offline UI fonts from the original design families.
Requires fonttools[woff]==4.68.0. Supply upstream TTFs and OFLs in --source-dir.
The repository ships generated assets; normal app builds do not need Python.
"""
import argparse, hashlib, json, shutil, tempfile
from pathlib import Path
from fontTools.ttLib import TTFont
from fontTools.subset import Options, Subsetter
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.merge import Merger
from fontTools.ttLib.scaleUpem import scale_upem

parser = argparse.ArgumentParser()
parser.add_argument('--source-dir', type=Path, required=True)
args = parser.parse_args()
root = Path(__file__).resolve().parent.parent
out = root / 'assets/fonts'
out.mkdir(parents=True, exist_ok=True)
latin_path, chinese_path = args.source_dir / 'DM-Sans.ttf', args.source_dir / 'Noto-Sans-SC.ttf'
latin = TTFont(latin_path)
chinese = TTFont(chinese_path)
# Keep the standard GB2312 repertoire and every character currently used by the UI.
# Characters outside this subset retain the platform's normal font fallback.
unicodes = set(range(0x20, 0x300)) | set(range(0x2000, 0x3100)) | set(range(0xff00, 0xfff0))
for first in range(0xa1, 0xf8):
    for second in range(0xa1, 0xff):
        try: unicodes.update(map(ord, bytes([first, second]).decode('gb2312')))
        except UnicodeDecodeError: pass
for file in (root / 'src').rglob('*'):
    if file.suffix in ('.tsx', '.ts') and 'generated' not in file.parts:
        unicodes.update(map(ord, file.read_text()))
latin_unicodes = set(latin.getBestCmap())
options = Options()
options.layout_features = ['*']
options.recalc_timestamp = False
subsetter = Subsetter(options=options)
subsetter.populate(unicodes=unicodes - latin_unicodes)
subsetter.subset(chinese)
manifest = {'families': ['DM Sans', 'Noto Sans SC'], 'coverage': 'Latin plus GB2312 and all current UI characters; platform fallback for other characters', 'sources': [], 'files': []}
for name, file, url in [('DM Sans', latin_path, 'https://github.com/google/fonts/tree/main/ofl/dmsans'), ('Noto Sans SC', chinese_path, 'https://github.com/google/fonts/tree/main/ofl/notosanssc')]:
    manifest['sources'].append({'family': name, 'url': url, 'sha256': hashlib.sha256(file.read_bytes()).hexdigest()})
for weight, label in [(400, 'Regular'), (500, 'Medium'), (600, 'SemiBold'), (700, 'Bold')]:
    print(f'Building {label}…', flush=True)
    a = instantiateVariableFont(latin, {'wght': weight, 'opsz': 14}, inplace=False)
    b = instantiateVariableFont(chinese, {'wght': weight}, inplace=False)
    if a['head'].unitsPerEm != b['head'].unitsPerEm: scale_upem(a, b['head'].unitsPerEm)
    for font in [a, b]:
        for tag in ['STAT', 'vhea', 'vmtx', 'VORG', 'BASE', 'DSIG']:
            if tag in font: del font[tag]
    with tempfile.TemporaryDirectory() as folder:
        paths = [str(Path(folder) / 'latin.ttf'), str(Path(folder) / 'chinese.ttf')]
        a.save(paths[0]); b.save(paths[1])
        merged = Merger().merge(paths)
    merged['OS/2'].usWeightClass = weight
    for record in list(merged['name'].names):
        if record.nameID in [1, 2, 3, 4, 6, 16, 17]: merged['name'].names.remove(record)
    for platform, encoding, language in [(3, 1, 0x409), (1, 0, 0)]:
        for name_id, text in {1: 'Shiye Sans', 2: label, 3: f'ShiyeSans-{label}', 4: f'Shiye Sans {label}', 6: f'ShiyeSans-{label}', 16: 'Shiye Sans', 17: label}.items():
            merged['name'].setName(text, name_id, platform, encoding, language)
    file = out / f'ShiyeSans-{label}.ttf'
    merged.save(file)
    merged.flavor = 'woff2'
    merged.save(file.with_suffix('.woff2'))
    manifest['files'].append({'weight': weight, 'file': file.name, 'sha256': hashlib.sha256(file.read_bytes()).hexdigest(), 'glyphs': len(merged.getBestCmap())})
for file in ['DM-Sans-OFL.txt', 'Noto-Sans-SC-OFL.txt']: shutil.copyfile(args.source_dir / file, out / file)
(out / 'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n')
css = '\n'.join(f"@font-face{{font-family:'Shiye Sans';font-style:normal;font-weight:{weight};font-display:swap;src:url('../assets/fonts/ShiyeSans-{label}.woff2') format('woff2')}}" for weight, label in [(400, 'Regular'), (500, 'Medium'), (600, 'SemiBold'), (700, 'Bold')])
(root / 'editor-web/font-faces.css').write_text(css + '\n')
print('Offline font assets generated.', flush=True)
