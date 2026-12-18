"""Sync revised book diagrams using exact source SVG geometry and existing interactions.

The source PDF supplies every visible element. Existing reviewed interaction
regions and English explanations are retained, with revised panel groupings for
changed layouts. Only attached directional arrows receive moving light cores.
"""
import base64
import copy
import hashlib
import json
import re
from html import escape
from pathlib import Path

import pymupdf as fitz
from lxml import etree, html

from book_source import BOOK, HERE, SITE_ROOT
from figures91_924 import arrow_routes

NS = 'http://www.w3.org/2000/svg'
XLINK = '{http://www.w3.org/1999/xlink}href'
XID = '{http://www.w3.org/XML/1998/namespace}id'
MANIFEST = HERE/'data/figure_updates_20261218.json'

# Fractions of the new source artwork, kept as functional groups, not individual glyphs.
PANELS = {
 'Ch7.F11': [('Rotation-invariant classification',(0,0,.335,.40)),('SE(3)-equivariant grasping',(.335,0,.665,.40)),('Invariant molecular properties',(.665,0,1,.40)),('Learned alignment',(0,.40,.20,1)),('Discrete group convolution',(.20,.40,.40,1)),('Steerable filters',(.40,.40,.60,1)),('Unordered point sets',(.60,.40,.80,1)),('3D equivariant messages',(.80,.40,1,1))],
 'Ch7.F21': [('Inputs and spatial evidence',(0,0,.31,1)),('Pretrained reasoning core',(.31,0,.68,.58)),('Spatial data and model alignment',(.31,.58,.68,1)),('Answers and spatial evaluation',(.68,0,1,1))],
 'Ch7.F22': [('Embodied inputs',(0,0,.33,1)),('Action generators and policy',(.33,0,.67,1)),('Action and environment feedback',(.67,0,1,1))],
 'Ch7.F23': [('Textual spatial deduction',(0,0,.34,.49)),('Visual scene reasoning',(.34,0,.67,.49)),('Embodied planning',(.67,0,1,.49)),('Chain-of-thought trace',(0,.49,.20,1)),('Tree-of-thought branching',(.20,.49,.40,1)),('Graph-of-thought reuse',(.40,.49,.60,1)),('Program-of-thought execution',(.60,.49,.80,1)),('Chain-of-action grounding',(.80,.49,1,1))],
 'Ch7.F24': [('Scene and spatial request',(0,0,.33,1)),('Program synthesis and execution',(.33,0,.67,1)),('Results and execution evidence',(.67,0,1,1))],
 'Ch7.F25': [('Scene and tool catalogue',(0,0,.33,1)),('Tool orchestration',(.33,0,.67,1)),('Inspectable evidence and result',(.67,0,1,1))],
 'Ch7.F26': [('Inputs and memory bank',(0,0,.33,1)),('Retrieval and memory update',(.33,0,.67,1)),('Alternative retrieved outputs',(.67,0,1,1))],
 'Ch7.F27': [('Grounded inputs',(0,0,.29,.66)),('Agentic orchestration',(.29,0,.69,.66)),('Plans and predicted states',(.69,0,1,.66)),('Spatial grounding',(0,.66,.25,1)),('Interactive feedback',(.25,.66,.5,1)),('Multi-agent sharing',(.5,.66,.75,1)),('Action and world models',(.75,.66,1,1))],
 'Ch7.F28': [('Query and spatial context',(0,0,.31,.56)),('World model as a tool',(.31,0,.65,.56)),('Spatial readout',(.65,0,1,.56)),('Future observations',(0,.56,.25,1)),('Future states',(.25,.56,.5,1)),('Action trajectories',(.5,.56,.75,1)),('Predictive latents',(.75,.56,1,1))],
}


DESCRIPTIONS = {'Invariant molecular properties': 'Molecular energy and other invariant properties remain unchanged under a rigid rotation or translation of the molecule.', 'Learned alignment': 'A spatial transformer estimates a canonical alignment before feature extraction, reducing sensitivity to the input pose.', 'Discrete group convolution': 'Group convolution shares filters across discrete rotations and produces features that transform predictably with the input.', 'Unordered point sets': 'Shared pointwise features and symmetric pooling let PointNet process a point cloud independently of point order.', 'Inputs and spatial evidence': 'Spatial relations can be supplied as text or inferred from a visual scene. Graphs, regions of interest and depth provide additional grounding.', 'Pretrained reasoning core': 'The pretrained language or vision-language model connects language with visual features. Prompts and intermediate steps guide its spatial reasoning.', 'Spatial data and model alignment': 'Spatial labels, simulation and visual or geometry encoders adapt the model to grounded tasks. Data, prompts, training and model design are complementary choices.', 'Answers and spatial evaluation': 'Read out the requested relation, distance, navigation instruction or mental rotation result. Evaluation distinguishes spatial attributes, relations and deeper spatial logic.', 'Embodied inputs': 'The policy receives the current observation, task instruction and robot state. Optional depth or keypoints provide additional spatial evidence.', 'Action generators and policy': 'A vision-language-action policy maps grounded inputs to actions using autoregressive tokens, diffusion or a hybrid generator.', 'Action and environment feedback': 'The controller executes the decoded action. New observations and robot state close the interaction loop; optional reward or critic signals support training.', 'Chain-of-thought trace': 'A linear sequence of intermediate statements makes each reasoning step explicit before producing the answer.', 'Tree-of-thought branching': 'Multiple candidate reasoning branches are expanded and evaluated, allowing the model to compare alternatives.', 'Graph-of-thought reuse': 'A graph connects and reuses intermediate results instead of restricting reasoning to one linear trace.', 'Program-of-thought execution': 'The model generates a program, executes it and reads the result to support the spatial answer.', 'Chain-of-action grounding': 'Planning alternates with action and observation, grounding subsequent decisions in the environment.', 'Scene and spatial request': 'The scene and query define the entities, relations and goal that the generated program must address.', 'Program synthesis and execution': 'The model translates the request into executable queries or robot API calls, then runs them against the available spatial representation.', 'Results and execution evidence': 'The answer is supported by program outputs, selected objects, execution status or errors that can be inspected and used for correction.', 'Scene and tool catalogue': 'The request is grounded in the current scene and the available perception, planning, validation and memory tools.', 'Tool orchestration': 'The language or vision-language model selects tools, constructs arguments and combines their returned spatial evidence.', 'Inspectable evidence and result': 'Tool outputs expose action status, spatial artefacts, validation results and retrieved context alongside the answer or plan.', 'Inputs and memory bank': 'The current query and scene access persistent memory such as vector stores, scene graphs and episodic archives.', 'Retrieval and memory update': 'The system retrieves relevant objects, places or experiences, revises spatial relations and consolidates new observations into memory.', 'Alternative retrieved outputs': 'Retrieval can support an action plan, a spatial subgraph, episodic evidence or a strategy selected from previous experience.', 'Grounded inputs': 'The instruction, observation and robot state establish the task. Tools and external memory contribute additional spatial context.', 'Agentic orchestration': 'The agent cycles through perception, reasoning, action and reflection, revising its decisions as observations and feedback arrive.', 'Plans and predicted states': 'The agent produces an action sequence, reusable skills or predicted states. Feedback can correct an inaccurate object location or plan.', 'Query and spatial context': 'An initial observation, scene geometry, task query and optional actions condition predictions about how the world may evolve.', 'World model as a tool': 'A pretrained simulator predicts future observations or states from context and actions, providing evidence for planning and spatial questions.', 'Spatial readout': 'Predicted outcomes support spatial understanding and the selection of a plan or policy.', 'Future states': 'A structured rollout predicts how poses, geometry or other spatial state variables change over time.', 'Action trajectories': 'Action-conditioned predictions connect candidate actions to future paths and outcomes for planning.', 'Predictive latents': 'A world model can predict compact latent representations instead of decoding every future observation.'}

def regions_from_body(body, width, height, figure_id):
    root=html.fromstring(body+'</figure>')
    art=root.xpath('.//*[local-name()="svg"]')[0]
    vb=[float(v) for v in art.get('viewbox').split()]
    infos=root.xpath('.//script[contains(@class,"nf-info")]/text()')
    info=json.loads(infos[0]) if infos else {}
    regions=[]
    for z in root.xpath('.//*[contains(concat(" ",normalize-space(@class)," ")," rl-zone ") or contains(concat(" ",normalize-space(@class)," ")," uf-zone ")]'):
        shape=z if 'uf-zone' in z.get('class','') else next(iter(z.xpath('.//*[contains(@class,"rl-hit")]')),None)
        if shape is None: continue
        if shape.tag.lower()!='rect': continue
        x,y=float(shape.get('x','0')),float(shape.get('y','0'))
        w,h=float(shape.get('width','0')),float(shape.get('height','0'))
        key=z.get('data-k','');metadata=info.get(key,{})
        title=z.get('data-title') or metadata.get('t') or z.get('aria-label') or 'Spatial mechanism'
        desc=z.get('data-body') or metadata.get('b') or f'{title}. Follow the arrows between the source inputs, intermediate states and outputs.'
        regions.append((title,(x/vb[2],y/vb[3],(x+w)/vb[2],(y+h)/vb[3]),desc))
    if figure_id in PANELS:
        previous={title:desc for title,_,desc in regions}
        regions=[(title,box,previous.get(title,f'{title}. This functional group follows the updated book diagram; inspect the connected inputs, intermediate representations and outputs.')) for title,box in PANELS[figure_id]]
    if not regions:
        # Hand-drawn native diagrams keep their approved grouping metadata.
        titles=list(info.values())
        n=max(1,len(titles))
        regions=[(v.get('t','Spatial mechanism'),(i/n,0,(i+1)/n,1),v.get('b','')) for i,v in enumerate(titles)]
    return [(t,tuple(round(v*s,4) for v,s in zip(b,(width,height,width,height))),DESCRIPTIONS.get(t,d)) for t,b,d in regions]



def source_arrow_routes(drawings):
    """Recover directional centerlines from source arrows, never from borders.

    New exports use seven-sided filled arrow polygons and paint dashed stems
    as separate strokes. Validate their symmetry and attachment to a real head.
    """
    def dot(a,b): return a.x*b.x+a.y*b.y
    def unit(a): return a/abs(a) if abs(a)>1e-7 else fitz.Point(0,0)
    def reverse(items):
        return [('l',it[2],it[1]) if it[0]=='l' else ('c',it[4],it[3],it[2],it[1]) for it in reversed(items)]
    def tangent(items,last=False):
        it=items[-1] if last else items[0]
        return unit(it[-1]-it[-2] if last else it[2]-it[1])
    def same_color(a,b): return a is not None and b is not None and max(abs(x-y) for x,y in zip(a,b))<.01
    routes=[r[0] for r in arrow_routes(drawings,strict_dashes=True)]
    for d in drawings:
        its=d['items']
        if d.get('fill') is None or len(its)!=7 or not all(it[0]=='l' for it in its): continue
        if any(abs(a[-1]-b[1])>.02 for a,b in zip(its,its[1:])) or abs(its[-1][-1]-its[0][1])>.02: continue
        points=[it[1] for it in its]
        for shift in range(7):
            v=points[shift:]+points[:shift]
            tail=(v[0]+v[6])/2; neck=(v[1]+v[5])/2; base=(v[2]+v[4])/2; tip=v[3]
            axis=unit(tip-tail); length=abs(tip-tail)
            head=abs(v[2]-v[4]);shaft=abs(v[0]-v[6])
            if not (.05<shaft<head<14 and length>head and abs(base-neck)<.03): continue
            if max(abs(dot(q-tail,fitz.Point(-axis.y,axis.x))) for q in (neck,base,tip))>.03: continue
            if abs(abs(v[1]-v[5])-shaft)>.03 or dot(tip-base,axis)<=0 or dot(base-tail,axis)<=0: continue
            if abs(dot(v[2]-v[4],axis))>.03 or abs(dot(v[0]-v[6],axis))>.03: continue
            routes.append([('l',tail,tip)]);break
    shafts=[]
    for i,d in enumerate(drawings):
        its=d['items']
        if d['type']!='s' or d.get('closePath') or not its or not all(it[0] in ('l','c') for it in its):continue
        if any(abs(a[-1]-b[1])>.03 for a,b in zip(its,its[1:])) or abs(its[0][1]-its[-1][-1])<.03:continue
        shafts.append((i,d))
    for head in drawings:
        its=head['items']
        if head.get('fill') is None or len(its)!=3 or not all(it[0]=='l' for it in its):continue
        if max(head['rect'].width,head['rect'].height)>14:continue
        vertices=[it[1] for it in its]
        for j,tip in enumerate(vertices):
            a,b=vertices[(j+1)%3],vertices[(j+2)%3];base=(a+b)/2;axis=unit(tip-base)
            if abs(abs(a-tip)-abs(b-tip))>.04 or abs(tip-base)<.5:continue
            attached=[]
            for si,shaft in shafts:
                if not same_color(shaft.get('color'),head['fill']):continue
                for items in (list(shaft['items']),reverse(shaft['items'])):
                    end=items[-1][-1];along=dot(tip-end,axis);cross=abs(dot(end-base,fitz.Point(-axis.y,axis.x)))
                    if cross<.06 and -.06<=along<=abs(tip-base)+.12 and dot(tangent(items,True),axis)>.98:
                        attached.append((abs(end-base),si,shaft,items))
            if not attached:continue
            _,si,shaft,items=min(attached,key=lambda c:c[0]);used={si}
            if abs(items[-1][-1]-tip)>.02:items.append(('l',items[-1][-1],tip))
            while True:
                start=items[0][1];incoming=tangent(items);candidates=[]
                for pi,prev in shafts:
                    if pi in used or not same_color(prev.get('color'),shaft.get('color')) or abs(prev['width']-shaft['width'])>.04:continue
                    for oriented in (list(prev['items']),reverse(prev['items'])):
                        pe=oriented[-1][-1];delta=start-pe;gap=abs(delta)
                        # Dashed stems may have several exported gaps. Only join
                        # collinear segments; no branch, border or panel crossing.
                        if gap>.02 and (gap>max(5,shaft['width']*6) or dot(unit(delta),incoming)<.999):continue
                        if dot(tangent(oriented,True),incoming)<.999:continue
                        candidates.append((gap,pi,oriented))
                if not candidates:break
                candidates.sort(key=lambda c:c[0]);gap,pi,prefix=candidates[0]
                if any(c[1]!=pi and abs(c[0]-gap)<.03 for c in candidates[1:]):break
                if gap>.02:prefix.append(('l',prefix[-1][-1],start))
                items=prefix+items;used.add(pi)
            routes.append(items);break
    unique=[]
    for route in sorted(routes,key=len,reverse=True):
        start,end=route[0][1],route[-1][-1]
        if any(abs(end-r[-1][-1])<.1 and (len(route)<=len(r) or abs(start-r[0][1])<.1) for r in unique):continue
        unique.append(route)
    return unique


def path_data(items, scale):
    out=[];last=None
    for item in items:
        if item[0] not in ('l','c'): continue
        start=item[1]
        if last is None or abs(start-last)>.03:
            out.append(f'M{start.x*scale:.4f} {start.y*scale:.4f}')
        if item[0]=='l':
            p=item[2];out.append(f'L{p.x*scale:.4f} {p.y*scale:.4f}');last=p
        else:
            out.append('C'+' '.join(f'{p.x*scale:.4f} {p.y*scale:.4f}' for p in item[2:]));last=item[-1]
    return ' '.join(out)


def rebuild(item, old_body):
    fid=item['id'];prefix='book-'+fid.replace('.','-')+'-20261218'
    path=BOOK/item['source']
    doc=fitz.open(path);page=doc[0];width=1000;scale=width/page.rect.width;height=page.rect.height*scale
    svg=etree.fromstring(page.get_svg_image(text_as_path=True).encode())
    # Prefix every source identifier, including glyphs, clip paths and embedded plates.
    ids={el.get('id'):prefix+'-'+el.get('id') for el in svg.iter() if el.get('id')}
    asset_dir=SITE_ROOT/'assets/figures/updated-20261218';asset_dir.mkdir(parents=True,exist_ok=True)
    images=0
    for el in svg.iter():
        for attr,val in list(el.attrib.items()):
            if attr=='id':el.set(attr,ids[val]);continue
            if attr in ('href',XLINK) and val.startswith('data:image/'):
                media,data=val.split(',',1);raw=base64.b64decode(data)
                ext='jpg' if 'jpeg' in media else 'png'
                file=hashlib.sha256(raw).hexdigest()[:24]+'.'+ext
                (asset_dir/file).write_bytes(raw);el.set(attr,'/assets/figures/updated-20261218/'+file);images+=1
                continue
            val=re.sub(r'url\(#([^)]+)\)',lambda m:'url(#'+ids.get(m[1],m[1])+')',val)
            if val.startswith('#') and val[1:] in ids:val='#'+ids[val[1:]]
            el.set(attr,val)
    defs=svg.find('{'+NS+'}defs');defs_text=etree.tostring(defs,encoding='unicode') if defs is not None else ''
    visible=''.join(etree.tostring(el,encoding='unicode') for el in svg if el is not defs)
    artwork=f'<g id="{prefix}-artwork" transform="scale({scale:.9f})">{visible}</g>'
    regions=regions_from_body(old_body,width,height,fid)
    rects=[]
    for i,(title,box,desc) in enumerate(regions):
        x,y,x1,y1=box
        x=max(0,x);y=max(0,y);x1=min(width,x1);y1=min(height,y1)
        rects.append(f'<rect class="uf-zone" x="{x}" y="{y}" width="{max(.1,x1-x)}" height="{max(.1,y1-y)}" rx="3" tabindex="0" role="button" aria-pressed="false" aria-expanded="false" aria-controls="{prefix}-card" aria-label="{escape(title,quote=True)}" data-key="region-{i}" data-title="{escape(title,quote=True)}" data-body="{escape(desc,quote=True)}"/>')
    routes=[]
    for items in source_arrow_routes(page.get_drawings()):
        d=path_data(items,scale)
        if d:routes.append(f'<path class="uf-route" d="{d}"/>')
    body=f'''<figure id="{fid}" class="ltx_figure native"><div class="uf-stage" data-book-update="20261218" data-pagefind-ignore="all" style="--uf-soften:url(#{prefix}-review-soften);--uf-halo:url(#{prefix}-review-halo)"><svg class="uf-art" xmlns="{NS}" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 {width} {height:.5f}" role="group" aria-label="Figure {escape(item['number'])}: interactive diagram"><defs>{defs_text}<filter id="{prefix}-review-soften"><feGaussianBlur stdDeviation="1.8"/></filter><filter id="{prefix}-review-halo" x="-150%" y="-150%" width="400%" height="400%"><feGaussianBlur stdDeviation="2"/></filter><mask id="{prefix}-review-focus-clip" maskUnits="userSpaceOnUse" x="0" y="0" width="{width}" height="{height}"/></defs><rect width="{width}" height="{height}" fill="white"/><g class="uf-artwork-base">{artwork}</g><g class="uf-artwork-clear" mask="url(#{prefix}-review-focus-clip)"><use href="#{prefix}-artwork" xlink:href="#{prefix}-artwork"/></g><g class="uf-routes">{''.join(routes)}</g><g class="uf-lights"/><g class="uf-zones">{''.join(rects)}</g><g class="uf-outline-layer" aria-hidden="true"/></svg><aside id="{prefix}-card" class="uf-card" role="note" aria-live="polite" hidden><button class="uf-dismiss" type="button" aria-label="Close explanation">×</button><strong></strong><p></p><span class="uf-pin">PINNED</span></aside></div>'''
    native_dir=HERE/'native/updated-20261218';native_dir.mkdir(exist_ok=True)
    (native_dir/(fid+'.html')).write_text(body)
    # Gallery and full-size static source stay synchronized with the new book.
    output=SITE_ROOT/'assets/figures'/Path(item['source']).with_suffix('.webp')
    output.parent.mkdir(parents=True,exist_ok=True)
    pix=page.get_pixmap(matrix=fitz.Matrix(2000/page.rect.width,2000/page.rect.width),alpha=False)
    from PIL import Image
    image=Image.frombytes('RGB',(pix.width,pix.height),pix.samples)
    image.save(output,'WEBP',quality=90,method=6)
    image.thumbnail((640,640));image.save(output.with_name(output.stem+'.thumb.webp'),'WEBP',quality=84,method=6)
    item.update(sha256=hashlib.sha256(path.read_bytes()).hexdigest(),regions=len(regions),arrows=len(routes),embedded_images=images)
    return body


def main():
    approved_path=HERE/'data/approved_figure_bodies.json'
    approved=json.loads(approved_path.read_text())
    items=json.loads(MANIFEST.read_text())
    for item in items:
        approved[item['id']]=rebuild(item,approved[item['id']])
        print(item['id'],item['source'],item['regions'],'regions',item['arrows'],'arrows',flush=True)
    approved_path.write_text(json.dumps(approved,ensure_ascii=False,indent=2))
    MANIFEST.write_text(json.dumps(items,ensure_ascii=False,indent=2))
    # Existing validations track these seven approved figures' interaction counts.
    p=HERE/'data/updated_figures_20261202.json';older=json.loads(p.read_text())
    updates={item['id']:item for item in items}
    for item in older:
        if item['id'] in updates:item['regions']=updates[item['id']]['regions']
    p.write_text(json.dumps(older,indent=2))

if __name__=='__main__':main()
