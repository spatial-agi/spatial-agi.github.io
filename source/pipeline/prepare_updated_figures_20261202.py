"""Prepare the asset-review stage for the 16 revised handbook figures.

Usage: PYTHONPATH=/private/tmp/spatial-update-pdf-tools python3 <this script>
Only writes to example/updated-figures-20261202. Reader assets stay untouched.
Crop coordinates use the new PDF rendered at width 1600; source embedded
images are sampled at their native density, with PDF rotation / masks applied.
"""
from pathlib import Path
from html import escape
import hashlib
import json
import math
import subprocess

import fitz
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy import ndimage

ROOT = Path(__file__).resolve().parents[2]
BOOK = ROOT.parent / '68a98c88a08bb7df63ab76fb'
OUT = ROOT / 'example/updated-figures-20261202'
COMMIT = subprocess.check_output(['git', '-C', str(BOOK), 'rev-parse', 'HEAD'], text=True).strip()

# number, PDF source, title, served page, frontend-only note
FIGURES = [
 ('1.2', 'part1/si_evolution_v2', 'Historical evolution of spatial intelligence', '1.2', ''),
 ('4.3', 'part2/3D_representations_2', 'Neural and hybrid 3D representations', '4.2', ''),
 ('4.6', 'part2/audio_representation', 'Acoustic spatial cues', '4.5', ''),
 ('6.1', 'part3/section6/object_detection', 'Object detection', '6.1', ''),
 ('6.3', 'part3/section6/segmentation-method', 'Segmentation methods', '6.1', 'All five method panels consist of vector shapes, labels and connectors. Rebuild them as separate frontend elements; no photographic plates are embedded in this source.'),
 ('6.4', 'part3/section6/keypoint_detection_v2', 'Keypoint and landmark detection', '6.1', ''),
 ('6.7', 'part3/section6/surface_normal_estimation', 'Surface normal estimation', '6.2', ''),
 ('6.9', 'part3/section6/height_estimation_1', 'Height and distance estimation: geometric subtasks', '6.2', ''),
 ('6.11', 'part3/section6/pose_estimation', '6-DoF object pose estimation', '6.2', ''),
 ('6.17', 'part3/section6/action_detection', 'Action detection', '6.3', ''),
 ('7.9', 'part3/section7/explicit_structured_neural_reasoning_task', 'Explicit structured neural reasoning: tasks', '7.2', ''),
 ('7.10', 'part3/section7/explicit_structured_neural_reasoning_method', 'Explicit structured neural reasoning: methods', '7.2', ''),
 ('7.12', 'part3/section7/differentiable_optimization_layers_for_spatial_reasoning', 'Differentiable optimization layers', '7.2', 'The Sudoku cells, robotic linkage, labeled cubes, solver blocks and arrows are vector geometry. They will be rebuilt independently with their source positions and proportions.'),
 ('7.15', 'part3/section7/policy-based-rl', 'Policy-based reinforcement learning', '7.2', 'This source contains only text, formulas, module borders and directional connectors. Rebuild every element in the frontend; there are no pictorial assets to extract.'),
 ('7.18', 'part3/section7/dpo-based-rl', 'Direct preference optimization', '7.2', ''),
 ('8.25', 'part3/section8/programmatic_spatial_generation', 'Programmatic spatial generation', '8.7', ''),
]

# (panel, name, label, embedded occurrence (1-based) or None for vector art,
#  crop in 1600-pixel preview coordinates, remove exterior white)
def a(panel, name, label, occurrence, crop=None, transparent=True):
 return dict(panel=panel, name=name, label=label, occurrence=occurrence, crop=crop, transparent=transparent)

ASSETS = {
 '1.2': [
  a('iii-learning', 'input-room', 'Input room photograph', 1, (715,181,886,295), False),
  a('iii-learning', 'depth-map', 'Predicted depth map', 1, (652,413,787,501), False),
  a('iii-learning', 'detection-room', 'Room before detection annotations', 1, (813,414,947,501), False),
  a('iv-foundation', 'image-condition', 'Image condition', 1, (971,182,1056,243), False),
  a('iv-foundation', 'depth-transfer', 'Depth transfer output', 2, None, False),
  a('iv-foundation', 'object-condition', '3D table condition', 4),
  a('iv-foundation', 'object-output', '3D table transfer output', 5),
  a('v-world', 'robot-room', 'Robot and room world state', 3, None, False),
 ],
 '4.3': [
  a('a-nerf', 'teapot', 'NeRF teapot, without ray or volume annotations', 1),
  a('b-3dgs', 'teapot', 'Gaussian teapot base, without ellipse annotations', 2),
  a('b-3dgs', 'render-output', '3DGS rendered image', 3, (999,405,1063,444)),
  a('c-dmtet', 'teapot-base', 'DMTet teapot base, without triangular mesh lines', 3, (1147,299,1298,391)),
  a('c-dmtet', 'render-output', 'DMTet rendered image', 4),
 ],
 '4.6': [
  a('a-binaural', 'head-top', 'Top-view head for binaural cues', 1, (153,149,402,400)),
  a('b-monaural', 'head-profile', 'Side-view head for monaural cues', 1, (484,136,727,380)),
  a('c-environment', 'listener-head', 'Listener in room', 1, (1350,104,1412,173)),
 ],
 '6.1': [
  a('task', 'street-scene', 'Street scene, without detection boxes or class labels', 1, (25,15,1232,418), False),
  a('pre-dl', 'scene-patch', 'Handcrafted detector input image', 1, (34,591,133,716), False),
  a('one-stage', 'cyclist-patch', 'One-stage detector image, without annotation', 2, None, False),
 ],
 '6.4': [
  a('body-pose', 'body', 'Body silhouette and joint landmarks', None, (135,75,259,379)),
  a('facial-landmarks', 'face', 'Face and facial landmarks', None, (359,82,569,365)),
  a('hand-gesture', 'hand', 'Hand and finger landmarks', None, (653,88,868,377)),
  a('animal-object', 'dog', 'Dog and anatomical landmarks', None, (939,164,1213,371)),
  a('animal-object', 'chair', 'Chair and object landmarks, without inset border', None, (1121,93,1206,216)),
  a('medical-landmarks', 'skull', 'Skull and landmark points, without letter labels', None, (1245,100,1461,350)),
 ],
 '6.7': [
  a('inputs', 'rgb-room', 'RGB room observation', 1, (180,21,317,154), False),
  a('inputs', 'video-01', 'Video frame 1', 1, (99,175,180,255), False),
  a('inputs', 'video-02', 'Video frame 2', 1, (194,175,275,255), False),
  a('inputs', 'video-03', 'Video frame 3', 1, (289,175,370,255), False),
  a('output', 'normal-field', 'Surface normal field', 1, (1063,84,1342,359), False),
 ],
 '6.9': [
  a('a-vanishing-point', 'street', 'Street for vanishing-point estimation, before annotation', 1, None, False),
  a('c-horizon', 'street', 'Street for horizon estimation, before annotation', 2, None, False),
 ],
 '6.11': [
  a('inputs', 'rgb-scene', 'RGB scene before bounding-box annotation', 1, (80,25,380,208), False),
  a('inputs', 'rgbd-color', 'RGB-D color observation', 1, (57,251,222,340), False),
  a('inputs', 'rgbd-depth', 'RGB-D depth observation', 1, (236,251,400,340), False),
  a('references', 'cad-drill', 'CAD drill before coordinate grid', 1, (547,150,649,269)),
  a('references', 'view-01', 'Reference view 1', 1, (839,139,874,177)),
  a('references', 'view-02', 'Reference view 2', 1, (840,184,873,217)),
  a('references', 'view-03', 'Reference view 3', 1, (839,220,874,257)),
  a('outputs', 'localized-scene', 'Localized scene before 3D box annotation', 1, (1006,81,1333,327), False),
  a('outputs', 'drill', 'Output drill before coordinate axes', 1, (1401,88,1559,248)),
  a('instance-level', 'drill-input', 'Instance-level input drill', 1, (213,461,290,539)),
  a('instance-level', 'drill-output', 'Instance-level output drill', 1, (338,463,416,539)),
  a('category-level', 'mug-01', 'Category-level mug 1', 1, (325,584,382,641)),
  a('category-level', 'mug-02', 'Category-level mug 2', 1, (387,584,444,641)),
  a('category-level', 'mug-03', 'Category-level mug 3', 1, (447,584,505,641)),
  a('foundation-era', 'drill', 'Novel-object drill reference', 1, (212,689,264,738)),
  a('foundation-era', 'mug', 'Novel-object mug reference', 1, (269,689,319,738)),
  a('foundation-era', 'chair', 'Novel-object chair reference', 1, (322,689,371,738)),
 ],
 '6.17': [a('classification', 'tennis-serve', 'Trimmed tennis-serve illustration', 1, (89,486,329,632), False)],
 '7.9': [
  a('a-program-vqa', 'compositional-scene', 'Compositional scene', 1, (29,132,469,257), False),
  a('b-scene-graph', 'table-chair-cup-book', 'Table, chair, cup and book, without graph annotations', 1, (511,169,738,386)),
  a('c-visual-program', 'zebra', 'Zebra illustration', 1, (1060,73,1270,225)),
 ],
 '7.10': [a('c-neural-module-network', 'room-input', 'Neural module network room photograph, without CNN connector', 1, (787,229,865,283), False)],
 '7.18': [
  a('prompt', 'document', 'Prompt document icon', 1),
  a('preference', 'thumbs-up', 'Preferred response icon, with source orientation', 2),
  a('preference', 'thumbs-down', 'Dispreferred response icon, with source orientation', 3),
 ],
 '8.25': [
  a('p2-symbolic', 'program-editor', 'Symbolic graphics program editor icon', None, (547,219,626,300)),
  a('p3-neuro-symbolic', 'prompt', 'Neuro-symbolic prompt icon', 2),
  a('outputs', 'raster-image', 'Raster image output, without frame', 3, (1448,119,1574,184)),
  a('outputs', 'svg-canvas-ui', 'SVG, canvas or UI output, without frame', 4, (1448,250,1574,322)),
  a('outputs', 'shape-3d', '3D shape output, without frame', 5, (1448,402,1574,481)),
 ],
}
# Nine untrimmed room frames, plus six tennis frames in each temporal task.
for i,(left,right) in enumerate([(35,165),(172,303),(310,447),(456,587),(595,728),(736,867),(877,1002),(1012,1136),(1143,1258)],1):
 ASSETS['6.17'].append(a('task-video', f'frame-{i:02}', f'Untrimmed room frame {i}', 1, (left,164,right,274), False))
for panel,edges in [('temporal-localization',[433,519,606,691,774,855,932]),('temporal-detection',[996,1084,1174,1263,1350,1439,1524])]:
 for i in range(6):
  ASSETS['6.17'].append(a(panel,f'frame-{i+1:02}',f'Tennis frame {i+1}',1,(edges[i]+4,552,edges[i+1]-4,623),False))


def artwork(doc, info):
 """Read only the underlying image, not the page's overlaid text / vectors."""
 # PyMuPDF can conflate RGB digests when alpha masks differ. Match native
 # dimensions too, so the source's thumbs-up and thumbs-down stay distinct.
 resources=doc[0].get_images()
 candidates=[r for r in resources if r[2]==info['width'] and r[3]==info['height']]
 xref=candidates[0][0] if len(candidates)==1 else info['xref']
 pix = fitz.Pixmap(doc, xref)
 if pix.colorspace and pix.colorspace.n > 3:
  pix = fitz.Pixmap(fitz.csRGB, pix)
 mask = next((im[1] for im in doc[0].get_images() if im[0] == xref), 0)
 if mask:
  pix = fitz.Pixmap(pix, fitz.Pixmap(doc, mask))
 raw = Image.frombytes('RGBA' if pix.alpha else 'RGB', (pix.width, pix.height), pix.samples).convert('RGBA')
 a,b,c,d,e,f = info['transform']; box = info['bbox']
 density = min(raw.width/max(math.hypot(a,b),.01), raw.height/max(math.hypot(c,d),.01))
 w=max(1,round((box[2]-box[0])*density));h=max(1,round((box[3]-box[1])*density))
 det=a*d-b*c;dx=box[0]-e;dy=box[1]-f
 affine=(raw.width*d/det/density,-raw.width*c/det/density,raw.width*(d*dx-c*dy)/det,
         -raw.height*b/det/density,raw.height*a/det/density,raw.height*(-b*dx+a*dy)/det)
 return raw.transform((w,h),Image.Transform.AFFINE,affine,Image.Resampling.BICUBIC)


def clear_white(image):
 """Remove only exterior-connected white; preserve enclosed white and highlights."""
 data=np.asarray(image.convert('RGBA')).copy();rgb=data[:,:,:3].astype(float)
 white=(rgb.min(2)>237)&(data[:,:,3]>0)
 components,_=ndimage.label(white)
 boundary=np.unique(np.concatenate([components[0],components[-1],components[:,0],components[:,-1],components[data[:,:,3]==0]]))
 exterior=np.isin(components,boundary[boundary>0])
 alpha=np.clip((248-rgb.min(2))/10,0,1)*255
 data[:,:,3]=np.where(exterior,np.minimum(data[:,:,3],alpha),data[:,:,3]).astype('uint8')
 return Image.fromarray(data,'RGBA')


IMAGE_CACHE={}

def extract(doc, spec):
 p=doc[0];scale=1600/p.rect.width
 if spec['occurrence']:
  info=p.get_image_info(xrefs=True)[spec['occurrence']-1]
  key=(info['xref'],info['width'],info['height'],tuple(info['transform']))
  if key not in IMAGE_CACHE:IMAGE_CACHE[key]=artwork(doc,info)
  image=IMAGE_CACHE[key];box=fitz.Rect(info['bbox'])
  if spec['crop']:
   desired=fitz.Rect([v/scale for v in spec['crop']]);clip=box & desired
   if clip.is_empty:raise ValueError(f'Crop outside image: {spec}')
   sx=image.width/box.width;sy=image.height/box.height
   pixel=(round((clip.x0-box.x0)*sx),round((clip.y0-box.y0)*sy),round((clip.x1-box.x0)*sx),round((clip.y1-box.y0)*sy))
   image=image.crop(pixel);box=clip
 else:
  # Remove text from the vector pictorial layer; keep line art and joint markers.
  clean=fitz.open(stream=doc.tobytes(),filetype='pdf');page=clean[0]
  for block in page.get_text('dict')['blocks']:
   if block['type']==0:
    for line in block['lines']:
     for span in line['spans']:
      page.add_redact_annot(span['bbox'],fill=False,cross_out=False)
  page.apply_redactions(images=0,graphics=0,text=0)
  box=fitz.Rect([v/scale for v in spec['crop']]);pix=page.get_pixmap(matrix=fitz.Matrix(3,3),clip=box,alpha=True)
  image=Image.frombytes('RGBA',(pix.width,pix.height),pix.samples)
 if spec['name']=='dog' and spec['occurrence'] is None:
  # The adjacent chair inset overlaps this rectangular crop. Clear only the
  # upper-right inset; the dog begins below its bottom edge at this x range.
  data=np.asarray(image).copy();yy,xx=np.indices(data.shape[:2])
  gx=box.x0*scale+xx*box.width*scale/image.width
  gy=box.y0*scale+yy*box.height*scale/image.height
  data[(gx>=1111)&(gy<=225),3]=0;image=Image.fromarray(data,'RGBA')
 if spec['transparent']:image=clear_white(image)
 # Trim transparent padding; update placement so the future layout is exact.
 trim=image.getbbox()
 if not trim:raise ValueError(f'Empty asset: {spec}')
 sx=box.width/image.width;sy=box.height/image.height
 placement=[box.x0+trim[0]*sx,box.y0+trim[1]*sy,box.x0+trim[2]*sx,box.y0+trim[3]*sy]
 return image.crop(trim), placement

STYLE='''
:root{color-scheme:light;--ink:#25374c;--muted:#62758a;--blue:#394ee9;--line:#dfe7ef}
*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;background:#f3f6f9;color:var(--ink);font:15px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI",Arial,sans-serif}main{max-width:1480px;margin:auto;padding:36px 30px 80px}header{padding:18px 0 25px}h1{font-size:34px;letter-spacing:-1px;margin:9px 0}h2{font-size:22px;line-height:1.3;margin:0}h3{font-size:14px;margin:12px 0 4px}p{margin:8px 0}.muted{color:var(--muted)}.eyebrow{font-size:12px;font-weight:700;letter-spacing:1.5px;color:var(--blue)}.note{padding:16px 20px;border:1px solid #d8e1fc;background:#eef2ff;border-radius:12px}.nav{display:flex;flex-wrap:wrap;gap:8px;margin:20px 0}.nav a,.back{color:var(--blue);text-decoration:none;padding:7px 13px;border:1px solid var(--line);background:white;border-radius:30px}section{scroll-margin-top:20px;background:white;padding:26px;margin:24px 0;border:1px solid var(--line);border-radius:16px}.section-head{display:flex;justify-content:space-between;align-items:center;gap:16px}.tag{font-size:12px;white-space:nowrap;border-radius:30px;padding:5px 10px;background:#eef2ff;color:var(--blue)}.comparison{display:grid;grid-template-columns:1fr 1fr;gap:20px;margin:20px 0}.comparison figure{margin:0;background:#f8fafc;border:1px solid var(--line);border-radius:10px;overflow:hidden;display:flex;flex-direction:column}.comparison figcaption{font-size:13px;padding:11px 15px;border-bottom:1px solid var(--line);font-weight:600}.comparison a{flex:1;display:flex;align-items:center;padding:12px;background:white}.comparison img{width:100%;height:auto;max-height:400px;object-fit:contain}details{margin-top:20px}summary{cursor:pointer;font-weight:600;color:var(--blue)}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:16px;margin-top:18px}article{border:1px solid var(--line);border-radius:10px;overflow:hidden;min-width:0}.checker{height:185px;display:flex;align-items:center;justify-content:center;background-color:white;background-image:linear-gradient(45deg,#e7edf3 25%,transparent 25%),linear-gradient(-45deg,#e7edf3 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#e7edf3 75%),linear-gradient(-45deg,transparent 75%,#e7edf3 75%);background-size:20px 20px;background-position:0 0,0 10px,10px -10px,-10px 0}.checker img{max-width:94%;max-height:94%;object-fit:contain}.asset-body{padding:0 13px 12px}.meta{font-size:11px;color:var(--muted);overflow-wrap:anywhere}.empty{margin-top:18px;padding:20px;border:1px dashed #bccce0;border-radius:10px;background:#f8fafc}.overview{width:100%;height:auto}.tools{display:flex;align-items:center;gap:14px;flex-wrap:wrap;margin:15px 0}button{background:white;color:var(--blue);border:1px solid var(--line);border-radius:8px;padding:8px 13px;cursor:pointer}a:focus-visible,button:focus-visible,summary:focus-visible{outline:3px solid #8799ff;outline-offset:3px}.lightbox{max-width:96vw;max-height:95vh;border:1px solid var(--line);border-radius:14px;padding:16px}.lightbox::backdrop{background:rgba(25,39,60,.65)}.lightbox img{display:block;max-width:90vw;max-height:80vh;object-fit:contain}.lightbox button{float:right;margin-bottom:12px}.plate-link{display:flex;width:100%;height:100%;align-items:center;justify-content:center}.review-state{font-size:12px;color:#687b8e}footer{margin-top:30px;color:var(--muted);font-size:13px}@media(max-width:700px){main{padding:18px 12px 40px}h1{font-size:26px}section{padding:16px}.comparison{grid-template-columns:1fr}.grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.checker{height:150px}.section-head{align-items:flex-start}.tag{white-space:normal;max-width:100px}}@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}}
'''
JS='''
const dialog=document.querySelector('dialog'),large=dialog.querySelector('img');
document.addEventListener('click',e=>{const a=e.target.closest('a[data-enlarge]');if(a){e.preventDefault();large.src=a.href;large.alt=a.querySelector('img')?.alt||'';dialog.showModal();}});
dialog.querySelector('button').onclick=()=>dialog.close();dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close()});
document.querySelector('[data-expand]').onclick=()=>document.querySelectorAll('details').forEach(d=>d.open=true);
document.querySelector('[data-collapse]').onclick=()=>document.querySelectorAll('details').forEach(d=>d.open=false);
'''


def main():
 OUT.mkdir(parents=True,exist_ok=True);manifest=[]
 for number,source,title,page,note in FIGURES:
  dirname='figure-'+number.replace('.','-');dest=OUT/dirname;dest.mkdir(exist_ok=True)
  IMAGE_CACHE.clear()
  pdf=BOOK/'figures'/f'{source}.pdf';doc=fitz.open(pdf);p=doc[0]
  pix=p.get_pixmap(matrix=fitz.Matrix(1600/p.rect.width,1600/p.rect.width),alpha=False);pix.save(str(dest/'original.png'))
  old=ROOT/'assets/figures/figures'/f'{source}.webp'
  if old.exists():
   im=Image.open(old).convert('RGB');im.save(dest/'website-original.webp',quality=95)
  row=dict(number=number,title=title,source=str(pdf),source_sha256=hashlib.sha256(pdf.read_bytes()).hexdigest(),source_commit=COMMIT,
           page_size=list(p.rect),directory=dirname,reader_page=page,note=note,assets=[])
  for spec in ASSETS.get(number,[]):
   im,box=extract(doc,spec);file=Path('assets')/spec['panel']/(spec['name']+'.png');(dest/file).parent.mkdir(parents=True,exist_ok=True)
   im.save(dest/file)
   row['assets'].append(dict(panel=spec['panel'],name=spec['name'],label=spec['label'],file=str(file),size=list(im.size),
       page_bbox=box,preview_bbox=[v*1600/p.rect.width for v in box],source_occurrence=spec['occurrence'],
       has_transparency=im.getextrema()[3][0]<255,method='embedded image with PDF transform and alpha mask' if spec['occurrence'] else 'source vector pictorial layer with text removed'))
  (dest/'assets.json').write_text(json.dumps(row,indent=2,ensure_ascii=False))
  manifest.append(row);print(f'{number}: {len(row["assets"])} assets')
 (OUT/'manifest.json').write_text(json.dumps(manifest,indent=2,ensure_ascii=False))
 total=sum(len(r['assets']) for r in manifest)
 parts=['<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>16 张新版图 · 素材审阅</title><link rel="stylesheet" href="review.css"></head><body><main>',
 '<header><div class="eyebrow">SPATIAL INTELLIGENCE · FIGURE UPDATE</div><h1>16 张新版图 · 素材审阅</h1><p class="muted">新版原图与网站当前静态原图对照，并按面板拆出保留原貌的图片素材。</p>',
 f'<p class="review-state">书稿版本 {COMMIT[:7]} · {len(manifest)} 张图 · {total} 个独立 PNG 素材 · 2026-12-02</p></header>',
 '<div class="note">当前为素材审阅阶段。确认裁切和图片完整性后，再组装动态图：文字、公式、线框和箭头分别绘制；只给方向箭头加入白色光芯与柔蓝光晕；悬停、键盘聚焦和固定浮窗使用原网站的白色蒙版效果。</div>',
 '<nav class="nav" aria-label="按图号浏览">']
 for row in manifest:parts.append(f'<a href="#f-{row["number"]}">图 {row["number"]}</a>')
 parts.extend(['</nav><div class="tools"><button type="button" data-expand>展开全部素材</button><button type="button" data-collapse>收起全部素材</button><span class="muted">点击图片可放大，Esc 关闭。</span></div>'])
 for row in manifest:
  d=row['directory'];num=row['number'];assets=row['assets']
  parts.append(f'<section id="f-{num}"><div class="section-head"><div><h2>Figure {num}</h2><p class="muted">{escape(row["title"])}</p></div><span class="tag">{len(assets)} 个图片素材' + (' · 纯前端图形' if not assets else '') + '</span></div><div class="comparison">')
  for filename,label in [('website-original.webp','网站当前静态原图'),('original.png','新版 PDF 原图')]:
   parts.append(f'<figure><figcaption>{label}</figcaption><a href="{d}/{filename}" data-enlarge><img src="{d}/{filename}" alt="Figure {num} · {label}" loading="lazy" width="1600" height="{round(row["page_size"][3]/row["page_size"][2]*1600)}"></a></figure>')
  parts.append('</div>')
  if row['note']:parts.append(f'<div class="empty">{escape(row["note"])}</div>')
  if assets:
   parts.append('<details open><summary>按面板查看拆分素材 · 棋盘格表示透明区域</summary><div class="grid">')
   for asset in assets:
    uri=f'{d}/{asset["file"]}';w,h=asset['size'];parts.append(f'<article><div class="checker"><a class="plate-link" href="{uri}" data-enlarge><img src="{uri}" width="{w}" height="{h}" alt="{escape(asset["label"])}" loading="lazy"></a></div><div class="asset-body"><h3>{escape(asset["label"])}</h3><div class="meta">{escape(asset["panel"])} · {w} × {h} · RGBA PNG</div><div class="meta">{escape(asset["file"])}</div></div></article>')
   parts.append('</div></details>')
  parts.append('</section>')
 parts.append('<footer>图片来自新版 PDF 的原始图片层或原始插画线条。照片保留原场景；独立图标和插画去除外接白底。未覆盖正式网站的原图、交互图或正文。</footer></main><dialog class="lightbox" aria-label="放大素材"><button type="button">关闭 ×</button><img alt=""></dialog><script src="review.js"></script></body></html>')
 (OUT/'index.html').write_text(''.join(parts));(OUT/'review.css').write_text(STYLE);(OUT/'review.js').write_text(JS)
 # One contact sheet of the new originals, for quick visual review.
 sheet=Image.new('RGB',(2000,1720),'#e9edf2');draw=ImageDraw.Draw(sheet);font=ImageFont.truetype('/System/Library/Fonts/Helvetica.ttc',20)
 for i,row in enumerate(manifest):
  im=Image.open(OUT/row['directory']/'original.png');im.thumbnail((480,367));x=i%4*500;y=i//4*430
  sheet.paste(im,(x+(500-im.width)//2,y+45+(370-im.height)//2));draw.text((x+12,y+10),'Figure '+row['number'],fill='#243348',font=font)
 sheet.save(OUT/'originals-overview.jpg')
 print(f'Prepared {len(manifest)} figures and {total} pictorial assets. Await asset review before assembly.')

if __name__=='__main__':main()
