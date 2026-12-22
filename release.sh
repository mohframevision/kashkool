#!/bin/sh
# Makes release/Kashkool.zip (one file that runs without .NET, its guide, all licences) and release/Kashkool-source.zip.
set -e
cd "$(dirname "$0")"
(cd ui && node build.mjs)
(cd host && dotnet publish -c Release -o ../share --self-contained true -p:PublishSingleFile=true -p:IncludeAllContentForSelfExtract=true -p:EnableCompressionInSingleFile=true -v q --nologo)
rm -rf release && mkdir release
python - <<'PY'
import glob, hashlib, os, pathlib, zipfile
read = lambda f: pathlib.Path(f).read_text('utf-8-sig')
nuget = os.path.expanduser('~/.nuget/packages/')
newest = lambda p: max(glob.glob(nuget + p + '/*/'), key=lambda d: [int(x) for x in os.path.basename(d.rstrip('/\\')).split('-')[0].split('.')])
web, net = newest('microsoft.web.webview2'), newest('microsoft.netcore.app.runtime.win-x64')
line = '\n\n' + '=' * 72 + '\n\n'
parts = ['Kashkool\n\n' + read('LICENSE'), read('ui/dist/licenses.txt'), 'Microsoft Edge WebView2 SDK\n\n' + read(web + 'LICENSE.txt'), read(web + 'NOTICE.txt'), 'Microsoft .NET\n\n' + read(glob.glob(net + 'LICENSE*')[0]), read(glob.glob(net + 'THIRD-PARTY*')[0]),
         'Map pictures and place names: © OpenStreetMap contributors, https://www.openstreetmap.org/copyright']
crlf = lambda s: '\ufeff' + s.replace('\r\n', '\n').replace('\n', '\r\n')
with zipfile.ZipFile('release/Kashkool.zip', 'w', zipfile.ZIP_DEFLATED) as z:
    z.write('share/Kashkool.exe', 'Kashkool/Kashkool.exe')
    z.writestr('Kashkool/README.txt', crlf(read('README.txt')))
    z.writestr('Kashkool/Licenses.txt', crlf(line.join(parts)))
skip = {'node_modules', 'dist', 'bin', 'obj'}
with zipfile.ZipFile('release/Kashkool-source.zip', 'w', zipfile.ZIP_DEFLATED) as z:
    for f in ['.gitignore', 'LICENSE', 'README.md', 'README.txt', 'release.sh', 'REFERENCES.md']: z.write(f, 'kashkool/' + f)
    for top in ('host', 'ui'):
        for d, ds, fs in os.walk(top):
            ds[:] = [x for x in ds if x not in skip]
            for f in fs: z.write(os.path.join(d, f), os.path.join('kashkool', d, f))
for f in glob.glob('release/*'): print(hashlib.sha256(open(f, 'rb').read()).hexdigest(), os.path.getsize(f), os.path.basename(f))
PY
