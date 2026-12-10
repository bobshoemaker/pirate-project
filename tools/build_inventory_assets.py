"""Bake inventory icons from generated four-view sheets using Daniel White's sprite-stacking skill.
Run: python3 tools/build_inventory_assets.py [--prepare-only]
The game uses baked PNGs, not a second runtime renderer.
"""
from pathlib import Path
import importlib.util, json, sys
import numpy as np
from PIL import Image
ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'assets/inventory'
spec = importlib.util.spec_from_file_location('slicer', ROOT / 'tools/sprite-stacking/views_to_slices.py')
slicer = importlib.util.module_from_spec(spec); spec.loader.exec_module(slicer)
source = Image.open(OUT / 'source/items.png').convert('RGBA')
items = [('cannon',32,52,30), ('hull',40,32,6), ('crew',26,22,44), ('jewels',38,42,5), ('fruit',36,36,30), ('repair',36,32,30)]
prepared={}
for row, (name,w,l,h) in enumerate(items):
    views=[]
    for col, size in enumerate([(w,l),(l,h),(w,h),(w,h)]):
        im=source.crop((col*256,row*256,(col+1)*256,(row+1)*256))
        a=np.array(im); a[:,:,3]=np.where(np.min(a[:,:,:3],axis=2)>225,0,255)
        im=Image.fromarray(a); im=im.crop(im.getbbox()).resize(size,Image.Resampling.NEAREST)
        views.append(im)
    if name in ['hull','jewels']:
        # Flat objects need their actual projected edge profiles, not a squeezed face view.
        top=np.array(views[0]); mask=top[:,:,3]>0
        side=np.zeros((h,l,4),dtype=np.uint8); front=np.zeros((h,w,4),dtype=np.uint8)
        for y in range(l):
            xs=np.flatnonzero(mask[y])
            if len(xs): side[:,y]=top[y,xs[len(xs)//2]]
        for x in range(w):
            ys=np.flatnonzero(mask[:,x])
            if len(ys): front[:,x]=top[ys[-1],x]
        views=[views[0],Image.fromarray(side[:,::-1]),Image.fromarray(front),Image.fromarray(front[:,::-1])]
    prepared[name]=[np.array(im) for im in views]
    sheet=Image.new('RGBA',(sum(im.width for im in views)+100,max(l,h)+40),'white')
    x=20
    for im in views: sheet.alpha_composite(im,(x,20)); x+=im.width+20
    sheet=sheet.convert('RGB').resize((sheet.width*4,sheet.height*4),Image.Resampling.NEAREST)
    sheet.save(OUT / 'source' / f'{name}-views.png')
if '--prepare-only' in sys.argv: sys.exit()
manifest={}
for name,w,l,h in items:
    top,side,front,back=slicer.one_palette(prepared[name],32)
    vol=slicer.carve(top,side[:,::-1],front,back[:,::-1],shade=.15)
    if name == 'crew':
        # Preserve readable facial and uniform landmarks instead of blending the hat down every wall.
        for z in range(h):
            occupied=vol[z,:,:,3]>0
            colors=np.broadcast_to(front[h-1-z,None,:,:3],(l,w,3))
            vol[z,:,:,:3][occupied]=colors[occupied]
    if name in ['hull','jewels']:
        for z in range(h):
            occupied=vol[z,:,:,3]>0
            vol[z,:,:,:3][occupied]=top[:,:,:3][occupied]

    Image.fromarray(np.concatenate(list(vol),axis=1)).save(OUT/f'{name}-slices.png')
    slicer.build_preview(vol,prepared[name],OUT/f'{name}-check.png')
    sw=w
    icon=slicer.render_stack_image(vol, -25 if name not in ['crew','jewels'] else 0, squash=.05 if name == 'crew' else .75, shadow=False)
    icon=icon.crop(icon.getbbox()); icon.save(OUT/f'{name}.png')
    manifest[name]={'file':f'assets/inventory/{name}-slices.png','w':sw,'h':l,'count':h,'cols':h,'res':1}
# Bake existing hull strips nose-up as equipment backgrounds, retaining the game's atlas layout.
text=(ROOT/'assets/manifest.js').read_text(); ships=json.loads(text.split('export default ',1)[1].rstrip().rstrip(';'))
for name in ['sloop','brig','frigate']:
    m=ships[name]; strip=Image.open(ROOT/m['file']).convert('RGBA')
    # Keep the deck and hull; tall masts obscure the interactive equipment slots.
    count=min(m['count'],int(min(m['mastBase'].values())*m.get('res',1)+5))
    vol=np.stack([np.array(strip.crop(((z%m['cols'])*m['w'],(z//m['cols'])*m['h'],(z%m['cols']+1)*m['w'],(z//m['cols']+1)*m['h']))) for z in range(count)])
    icon=slicer.render_stack_image(vol,180,squash=1,spacing=.12,shadow=False)
    icon.crop(icon.getbbox()).save(OUT/f'{name}-deck.png')
(OUT/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n')
