"""Install the seven approved December previews without their review-page chrome.

The preview's pose-estimation artwork was labelled 6.11; the TeX label resolves
it to Figure 6.12. Match source labels, never preview numbering, to the reader.
Approved bodies plus source CSS/JS are used by every subsequent content build.
"""
import json
import re
from pathlib import Path
from lxml import etree

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
PREVIEW = ROOT / 'example/updated-figures-20261202'
ASSETS = ['css/updated-figures-20261202.css', 'js/updated-figures-20261202.js']
LABELS = {
 '4.3': 'fig:p2_s4_2_3d_representations',
 '4.6': 'fig:p2_s4_5_audio',
 '6.1': 'fig:p3_s6_1_2_objdet_overview',
 '6.3': 'fig:p3_s6_1_3_segmentation_overview',
 '6.4': 'fig:p3_s6_1_1_keypoint_overview',
 '6.7': 'fig:p3_s6_2_3_normal_overview',
 '6.11': 'fig:p3_s6_2_5_pose_overview',
}
CLASSES = ['stage','art','artwork-base','artwork-clear','zone','line-zone',
 'focus-outline','routes','lights','route','pulse','pulse-halo','pulse-aura',
 'pulse-core','card','dismiss','pin','pinned','inspecting','motion-off',
 'hotspots','outline-layer']


def scope_classes(text):
    # Match complete tokens so art does not replace the start of artwork-base.
    return re.sub(r'(?<![\w-])('+'|'.join(sorted(CLASSES,key=len,reverse=True))+r')(?![\w-])',lambda m:'uf-'+m[0],text)


def install():
    tree = etree.parse(str(HERE/'build/book.xml'))
    ns={'l':'http://dlmf.nist.gov/LaTeXML'}
    figures=tree.xpath('//l:figure',namespaces=ns)
    mapping={}
    # Chapter 4 labels are discovered by source filename, since historic labels
    # differ between book snapshots. All other artwork is matched by TeX label.
    sources={'4.3':'3D_representations_2','4.6':'audio_representation'}
    for number,label in LABELS.items():
        matches=[f for f in figures if 'LABEL:'+label in (f.get('labels') or '').split()]
        if number in sources:
            matches=[f for f in figures if any(sources[number] in g.get('graphic','') for g in f.xpath('.//l:graphics',namespaces=ns))]
        if len(matches)!=1:raise ValueError((number,'ambiguous source figure',len(matches)))
        mapping[number]=matches[0].get('{http://www.w3.org/XML/1998/namespace}id')
    approved_path=HERE/'data/approved_figure_bodies.json'
    approved=json.loads(approved_path.read_text())
    records=[]
    for number,xid in mapping.items():
        preview=(PREVIEW/f"figure-{number.replace('.','-')}/interactive.html").read_text()
        start=preview.index('<div class="stage">')
        end=preview.index('</div></section></div>',start)+len('</div>')
        fragment=preview[start:end]
        prefix='uf-'+xid.replace('.','-')+'-'
        ids=re.findall(r'\bid="([^"]+)"',fragment)
        for ident in sorted(set(ids),key=len,reverse=True):
            fragment=fragment.replace('id="'+ident+'"','id="'+prefix+ident+'"')
            fragment=fragment.replace('#'+ident+'"','#'+prefix+ident+'"')
            fragment=fragment.replace('#'+ident+')','#'+prefix+ident+')')
            fragment=fragment.replace('aria-controls="'+ident+'"','aria-controls="'+prefix+ident+'"')
        fragment=scope_classes(fragment)
        # The standalone preview number is not authoritative for the reader.
        actual_number=xid.replace('Ch','').replace('.F','.')
        fragment=fragment.replace('figure '+number+'"','figure '+actual_number+'"')
        fragment=fragment.replace('<div class="uf-stage">',f'<div class="uf-stage" data-pagefind-ignore="all" style="--uf-soften:url(#{prefix}review-soften);--uf-halo:url(#{prefix}review-halo)">',1)
        if xid not in approved:raise ValueError(('missing approved slot',xid))
        opening=approved[xid].split('>',1)[0]+'>'
        if ' native' not in opening:opening=opening.replace('class="ltx_figure','class="ltx_figure native')
        approved[xid]=opening+fragment+'\n'
        records.append(dict(preview_number=number,figure_number=actual_number,id=xid,regions=fragment.count('role="button"')))
    approved_path.write_text(json.dumps(approved,ensure_ascii=False,indent=2))
    css=(PREVIEW/'interaction.css').read_text()
    css=css[css.index('.stage {'):css.index('.nav {')]
    css=scope_classes(css).replace('url(#review-soften)','var(--uf-soften)').replace('url(#review-halo)','var(--uf-halo)')
    css+='\n.uf-stage { margin:0 auto; text-align:left; font-family:Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif; line-height:normal; color:#17213d; border-radius:6px; }\n'
    css+='.uf-stage,.uf-stage * { box-sizing:border-box; }\n.uf-stage .uf-card p { font-size:inherit; line-height:inherit; }\n'
    css+='@media(max-width:600px) { .uf-card { width:min(240px,calc(100% - 12px)); font-size:11px; padding:11px 28px 11px 12px; } }\n'
    css+='@media(prefers-reduced-motion:reduce) { .uf-stage * { transition:none!important; } .uf-stage .uf-lights { display:none; } }\n'
    script=(PREVIEW/'interaction.js').read_text()
    for token in sorted(CLASSES,key=len,reverse=True):
        script=script.replace("'."+token+"'","'.uf-"+token+"'")
        script=script.replace("'"+token+"'","'uf-"+token+"'")
    script=script.replace("'focus-outline'+","'uf-focus-outline'+").replace("' line-zone'","' uf-line-zone'")
    script=script.replace("const stage = document.querySelector('.uf-stage');\n  if (!stage) return;", "document.querySelectorAll('.uf-stage').forEach(stage => {\n  if (stage.dataset.mounted) return;\n  stage.dataset.mounted = 'true';")
    script=script.replace("svg.querySelector('#review-focus-clip')", "svg.querySelector('mask[id$=\"-review-focus-clip\"]')")
    script=script.replace("if(!e.target.closest('.uf-zone') && !card.contains(e.target)) release();", "if(!stage.contains(e.target) || (!e.target.closest('.uf-zone') && !card.contains(e.target))) release();")
    script=script.replace("if(!stage.contains(e.target) || (!e.target.closest('.uf-zone') && !card.contains(e.target))) release();\n  });","if(!stage.contains(e.target) || (!e.target.closest('.uf-zone') && !card.contains(e.target))) release();\n  },true);")
    script=script.replace('  schedule();\n})();','  schedule();\n  });\n})();')
    for rel,text in zip(ASSETS,[css,script]):
        target=ROOT/'source/src'/rel;target.parent.mkdir(parents=True,exist_ok=True);target.write_text(text)
    (HERE/'data/updated_figures_20261202.json').write_text(json.dumps(records,indent=2)+'\n')
    print(json.dumps(records,indent=2))


if __name__=='__main__':install()
