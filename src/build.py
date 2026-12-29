# Builds app.html (claude.ai artifact), _test.html and docs/ (home-screen web app) from src/.
#   src/puzzles.json comes from `node tools/gen.js` (graded puzzle bank + lesson examples).
import os, json, hashlib
os.chdir(os.path.dirname(os.path.abspath(__file__)) + '/..')

NAME = 'Sudoku Dojo'          # rename the game here (title, header, home-screen name)
SHORT = 'Sudoku Dojo'         # home-screen label (keep it short)
CACHE_PREFIX = 'sd'

data = open('src/puzzles.json', encoding='utf-8').read()
head = open('src/head.html', encoding='utf-8').read().replace('__NAME__', NAME)
solver = open('src/solver.js', encoding='utf-8').read() + '\n</script>\n<script>\n' + open('src/coach.js', encoding='utf-8').read()
js = open('src/app.js', encoding='utf-8').read().replace('/*@DATA@*/null', data).replace('__NAME__', NAME)
out0 = head + '\n<script>\n' + solver + '\n</script>\n<script>\n' + js + '\n</script>\n'
icons = b''.join(open('docs/' + f, 'rb').read() for f in ('icon-192.png', 'icon-512.png', 'apple-touch-icon.png') if os.path.exists('docs/' + f))
build = hashlib.sha1(out0.encode() + icons).hexdigest()[:7]
out = out0.replace('__BUILD__', build)
open('app.html', 'w', encoding='utf-8').write(out)
open('_test.html', 'w', encoding='utf-8').write('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">\n' + out)
lv = json.loads(data)['levels']
print('built app.html %d bytes | %s puzzles | build %s' % (len(out), '/'.join(str(len(l)) for l in lv), build))

os.makedirs('docs', exist_ok=True)
page = '''<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover">
<meta name="theme-color" content="#f6f1e8">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="default">
<meta name="apple-mobile-web-app-title" content="''' + SHORT + '''">
<link rel="manifest" href="manifest.webmanifest">
<link rel="apple-touch-icon" href="apple-touch-icon.png">
<link rel="icon" href="icon-192.png">
<style>body{margin:0}</style>
''' + out.replace('<div id="app"></div>', '</head><body>\n<div id="app"></div>', 1) + '''
<script>if('serviceWorker' in navigator)addEventListener('load',()=>navigator.serviceWorker.register('sw.js').catch(()=>{}));</script>
</body></html>
'''
open('docs/index.html', 'w', encoding='utf-8').write(page)
json.dump({"name": NAME, "short_name": SHORT, "start_url": ".", "scope": ".", "display": "standalone",
           "orientation": "portrait", "background_color": "#f6f1e8", "theme_color": "#f6f1e8",
           "icons": [{"src": "icon-192.png", "sizes": "192x192", "type": "image/png"},
                     {"src": "icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any maskable"}]},
          open('docs/manifest.webmanifest', 'w'), indent=1)
open('docs/sw.js', 'w').write('''const CACHE='%s-%s';
const CORE=['./','index.html','manifest.webmanifest','icon-192.png','icon-512.png','apple-touch-icon.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(CORE)).then(()=>self.skipWaiting()));});
// Other apps share this web address, so only clear this app's own old caches.
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k.startsWith('%s-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));});
self.addEventListener('fetch',e=>{if(e.request.method!=='GET')return;
 if(e.request.mode==='navigate'){e.respondWith(fetch(e.request).then(r=>{const cp=r.clone();caches.open(CACHE).then(c=>c.put('index.html',cp));return r;}).catch(()=>caches.match('index.html')));return;}
 e.respondWith(caches.match(e.request).then(hit=>{const net=fetch(e.request).then(r=>{if(r&&(r.ok||r.type==='opaque')){const cp=r.clone();caches.open(CACHE).then(c=>c.put(e.request,cp));}return r;}).catch(()=>hit);return hit||net;}));});
''' % (CACHE_PREFIX, build, CACHE_PREFIX))
print('web app built in docs/')
