from pathlib import Path
import json,zipfile,os
os.chdir(Path(__file__).resolve().parent)
read=lambda p:Path(p).read_text(encoding='utf8')
d=json.loads(read('Charterlands.marinara.json'))['data']
lore=[dict(name=e['name'],content=e['content'],keys=e['keys'],constant=False,book=d['lorebook']['name']) for e in d['entries']]
src='\n'.join(line for p in ['service.js','engine.js','campaign.js','map.js','ui.js'] for line in read(p).splitlines() if not line.startswith('if(typeof module'))
js="(()=>{\n'use strict';\n"+src+"\ninstall(typeof marinara==='undefined'?null:marinara,"+json.dumps(read('style.css'))+','+json.dumps(lore)+");\n})();"
manifest=dict(kind='marinara.personal-extension',version=1,config=dict(name='Meridian Campaign Room',description='Offline hex campaigns, faction simulation, map workshop and lore briefs.',version='1.1.0',runtime='client',enabled=False,capabilities=['full_page_access'],jsPath='extension.js'))
Path('build').mkdir(exist_ok=True)
os.chdir('build')
Path('manifest.json').write_text(json.dumps(manifest,indent=2))
Path('extension.js').write_text(js)
with zipfile.ZipFile('Meridian.personal-extension.zip','w',zipfile.ZIP_DEFLATED) as z:
 for p in ['manifest.json','extension.js']:z.writestr(zipfile.ZipInfo(p),Path(p).read_bytes(),compress_type=zipfile.ZIP_DEFLATED)
Path('Meridian.html').write_text('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>Meridian Campaign Room</title></head><body style="margin:0;background:#10212b"><script>'+js+'</script></body></html>')
