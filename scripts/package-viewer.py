"""Stage offline viewer assets and optionally build a signed Android APK."""
import argparse
from pathlib import Path
import re
import shutil
import subprocess
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parent.parent
ANDROID = ROOT / 'android-viewer'
PDF_CDN = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/'


def stage_viewer(assets, dependencies):
    assets.mkdir(parents=True, exist_ok=True)
    vendor = assets / 'vendor'
    vendor.mkdir(exist_ok=True)
    for name in ('style.css', 'sha256.js', 'dashboard-config.js', 'message-media.js', 'live-session.js', 'manifest.json'):
        shutil.copyfile(ROOT / name, assets / name)
    html = (ROOT / 'index.html').read_text(encoding='utf-8')
    html = re.sub(r'<link[^>]+(?:pretendard|manifest.json)[^>]+>', '', html)
    html = html.replace('https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css',
                        './vendor/fontawesome/css/all.min.css')
    html = html.replace(PDF_CDN, './vendor/').replace(
        'https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/', './vendor/')
    (assets / 'index.html').write_text(html, encoding='utf-8')
    app = (ROOT / 'app.js').read_text(encoding='utf-8').replace(PDF_CDN, './vendor/')
    (assets / 'app.js').write_text(app, encoding='utf-8')
    for package, names in (
        ('pdfjs-dist', ('build/pdf.min.js', 'build/pdf.worker.min.js')),
        ('pdf-lib', ('dist/pdf-lib.min.js',)),
    ):
        for name in names:
            shutil.copyfile(dependencies / package / name, vendor / Path(name).name)
        shutil.copyfile(dependencies / package / 'LICENSE', vendor / (package + '-LICENSE'))
    icons = dependencies / '@fortawesome/fontawesome-free'
    icon_assets = vendor / 'fontawesome'
    (icon_assets / 'css').mkdir(parents=True, exist_ok=True)
    shutil.copyfile(icons / 'css/all.min.css', icon_assets / 'css/all.min.css')
    shutil.copytree(icons / 'webfonts', icon_assets / 'webfonts', dirs_exist_ok=True)
    shutil.copyfile(icons / 'LICENSE.txt', icon_assets / 'LICENSE.txt')


def run(*command):
    subprocess.run(command, check=True)


def build_android(args, assets):
    sdk = args.android_sdk
    platform = sdk / 'platforms/android-35/android.jar'
    tools = sdk / 'build-tools/35.0.0'
    classes = args.output / 'classes'
    dex = args.output / 'dex'
    classes.mkdir(exist_ok=True)
    dex.mkdir(exist_ok=True)
    compiler = ['java', '-jar', args.ecj] if args.ecj else ['javac']
    run(*compiler, '-source', '8', '-target', '8', '-proc:none',
        '-classpath', platform, '-d', classes, ANDROID / 'ViewerActivity.java')
    run(tools / 'd8', '--min-api', '26', '--lib', platform, '--output', dex,
        *sorted(classes.rglob('*.class')))
    unsigned = args.output / 'unsigned.apk'
    aligned = args.output / 'aligned.apk'
    apk = args.output / 'qnadashboard-viewer.apk'
    run(tools / 'aapt2', 'link', '-o', unsigned, '-I', platform,
        '--manifest', ANDROID / 'AndroidManifest.xml', '-A', assets)
    with ZipFile(unsigned, 'a', ZIP_DEFLATED) as archive:
        archive.write(dex / 'classes.dex', 'classes.dex')
    run(tools / 'zipalign', '-f', '4', unsigned, aligned)
    run(tools / 'apksigner', 'sign', '--ks', args.keystore, '--out', apk, aligned)
    run(tools / 'apksigner', 'verify', '--verbose', apk)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dependencies', type=Path, required=True)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--android-sdk', type=Path)
    parser.add_argument('--ecj', type=Path)
    parser.add_argument('--keystore', type=Path)
    args = parser.parse_args()
    if args.android_sdk and not args.keystore:
        parser.error('--android-sdk requires --keystore')
    assets = args.output / 'viewer-assets'
    stage_viewer(assets, args.dependencies)
    with ZipFile(args.output / 'qnadashboard-viewer-windows.zip', 'w', ZIP_DEFLATED) as archive:
        for path in sorted(assets.rglob('*')):
            if path.is_file():
                archive.write(path, path.relative_to(assets))
        archive.write(ROOT / 'run-viewer.bat', 'run-viewer.bat')
    if args.android_sdk:
        build_android(args, assets)


if __name__ == '__main__':
    main()
