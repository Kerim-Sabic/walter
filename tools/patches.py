"""The only code changes made to resources taken from the offline Live file.

Each patch is an exact text replacement with a required number of matches, so a changed source fails loudly instead of
being patched halfway. The two issue schedules use site-relative review links. All survey measurements, geometry,
images, PDF and BCF files retain their original values.

What the patches do, and why:
- app.html (3D viewer bundle): the offline edition switched off the viewer's own link builder because a viewer inside
  an about:srcdoc frame has no address of its own. On the web the parent page has one, so the link builder now hands
  its state (selected element, section station, mode, tolerance, camera ...) to the parent, which writes it into the
  address bar. The "Copy link" action copies that address instead of showing an "offline file" note.
- section.html (clearance study): the study had no link state. It now reads bay, test height and grid sample from the
  link, refuses a link it cannot restore exactly (visible message, nothing silently replaced) and reports its state.
- pairs.html (apartment comparison): "Copy view link" copied a blob: address that only works inside one tab. It now
  copies the site address of the same view.
"""

from __future__ import annotations

import re


class PatchError(RuntimeError):
    pass


def _replace(text: str, old: str, new: str, count: int, what: str) -> str:
    found = text.count(old)
    if found != count:
        raise PatchError(f"{what}: expected {count} match(es) of {old[:80]!r}, found {found}")
    return text.replace(old, new)


def _regex(text: str, pattern: str, new: str, what: str) -> str:
    matches = list(re.finditer(pattern, text, flags=re.S))
    if len(matches) != 1:
        raise PatchError(f"{what}: expected 1 match of /{pattern[:80]}/, found {len(matches)}")
    m = matches[0]
    return text[: m.start()] + new + text[m.end():]


def patch_app(text: str) -> str:
    t = _replace(
        text,
        'function $t(){if(window.photonFiles)return;let n=new URL(location.href);',
        # The offline guard also kept this function from running before the viewer had loaded (it is the camera's
        # onMove callback too): keep that protection for the web edition.
        'function $t(){if(window.photonFiles&&!(Ae&&ie))return;let n=new URL(window.photonFiles?"https://photonion.invalid/":location.href);',
        1, "app link builder guard")
    t = _replace(
        t,
        'n.href!==location.href&&history.replaceState({},"",n)',
        '(window.photonFiles?__s2bState(n):n.href!==location.href&&history.replaceState({},"",n))',
        2, "app link builder output")
    t = _replace(
        t,
        'function av(){if(ot.get("end")',
        'function __s2bState(n){window.photonLast=n.search;try{parent.photonState?.(n.search,window)}catch(e){console.warn(e)}}'
        'window.photonReport=()=>{try{$t()}catch(e){console.warn(e)}return window.photonLast};'
        'function av(){if(ot.get("end")',
        1, "app state hook")
    t = _replace(t, '(window.photonFiles?"":rt("link","Copy link"))', 'rt("link","Copy link")', 1,
                 "app element inspector copy-link button (hidden in the offline edition)")
    t = _regex(
        t,
        r'case"link":if\(window\.photonFiles\)\{.*?\}\$t\(\);try\{await navigator\.clipboard\.writeText\(location\.href\),pn\("Local inspection link copied"\)\}catch\{pn\("Select the address bar to copy the local link"\)\}break;',
        'case"link":$t();try{await navigator.clipboard.writeText(window.photonFiles?parent.photonLink():location.href),pn("Review link copied")}catch{pn("Copy the link from the address bar")}break;',
        "app copy-link action")
    return t


SECTION_LINK = r"""
let linked=false
function linkState(){
 const q=new URLSearchParams()
 if(target!==2400)q.set('limit',target)
 if(index>=0){if(index!==4)q.set('bay',d.bays[index].id)}
 else q.set('at',current.xyz[0].toFixed(3)+','+current.xyz[1].toFixed(3))
 return q.toString()
}
function report(){if(linked)try{parent.photonState?.(linkState(),window)}catch(e){console.warn(e)}}
window.photonReport=()=>linked?linkState():''
function readLink(){
 const q=new URLSearchParams((window.name.split('?')[1])||''),out={}
 for(const k of q.keys())if(!['bay','limit','at'].includes(k))return {error:'unknown setting "'+k+'"'}
 if(q.has('limit')){
  const s=q.get('limit'),v=Number(s),el=$('limit')
  if(!/^\d+$/.test(s)||v<+el.min||v>+el.max||(v-el.min)%(+el.step||1))return {error:'test height '+s+' mm is not available (choose '+el.min+' to '+el.max+' mm in '+el.step+' mm steps)'}
  out.limit=v
 }
 if(q.has('bay')&&q.has('at'))return {error:'a link can name a bay or a grid sample, not both'}
 if(q.has('bay')){
  const i=d.bays.findIndex(b=>b.id===q.get('bay'))
  if(i<0)return {error:'bay '+q.get('bay')+' is not in this study (bays: '+d.bays.map(b=>b.id).join(', ')+')'}
  out.bay=i
 }
 if(q.has('at')){
  const p=q.get('at').split(',').map(Number)
  const inside=(v,o,n)=>v>=o-d.step/2&&v<=o+d.step*(n-.5)
  if(p.length!==2||!p.every(Number.isFinite)||!inside(p[0],d.x,d.w)||!inside(p[1],d.y,d.h))return {error:'grid sample '+q.get('at')+' lies outside the studied area'}
  out.at=p
 }
 return out
}
function applyLink(){
 const r=readLink()
 if(r.error){
  $('status').textContent='This link could not be restored: '+r.error+'. The study shows its default bay instead.'
  document.body.dataset.linkError=r.error
  try{parent.photonLinkError?.(r.error)}catch{}
  linked=true;report();return
 }
 if(r.limit!==undefined){$('limit').value=r.limit;update()}
 if(r.bay!==undefined)choose(r.bay)
 if(r.at)gridAt(...r.at)
 linked=true;report()
}
"""


def patch_section(text: str) -> str:
    for name in ("report", "linkState", "readLink", "applyLink", "linked"):
        if re.search(r"\b" + name + r"\b", text):
            raise PatchError(f"section: the name {name!r} already exists in the source; rename the patch helper")
    t = _replace(text, "async function main(){", SECTION_LINK + "async function main(){", 1, "section link functions")
    t = _replace(t, " readout();plan();drawSection()\n}", " readout();plan();drawSection();report()\n}", 1, "section report on render")
    t = _replace(t, " update();choose(4)\n", " update();choose(4);applyLink()\n", 1, "section apply link on start")
    return t


def patch_pairs(text: str) -> str:
    old = "url=location.href.split(\"#\")[0]+\"#\"+scene.scan+\"/\"+item.key+(view?'?'+view:'')"
    new = ("url=(parent.photonLink?parent.photonLink(scene.scan+\"/\"+item.key+(view?'?'+view:'')):"
           "location.href.split(\"#\")[0]+\"#\"+scene.scan+\"/\"+item.key+(view?'?'+view:''))")
    return _replace(text, old, new, 1, "apartment copy-link")


def patch_notice(text: str) -> str:
    text = _replace(text, "Rohbau3D is used in the multi-area edition only.",
                    "The construction station views use Rohbau3D.", 1, "construction credit")
    text = _replace(text, "The comparison page in the multi-area edition", "The apartment comparison page",
                    1, "apartment credit")
    return _replace(text, "Their notices follow in the offline edition and are also in the multi-area edition\n"
                    "under vendor/Three-LICENSE.txt and vendor/Inter-LICENSE.txt.",
                    "Both licence texts follow below.", 1, "software credits")


def review_routes(text: str, count: int) -> str:
    # Only change the prefix of the final column. Preserve quoting, BOM, numeric precision and line endings.
    return _replace(text, ",http://127.0.0.1:8774/?", ",#/a1?", count, "review links")


PATCHES = {
    "NOTICE.txt": (patch_notice, ["Point to the included licence texts and identify the views using each dataset"]),
    "data/garage/Ends.csv": (lambda text: review_routes(text, 14), ["Use portable review links for 14 open ends"]),
    "data/garage/Service-gaps.csv": (lambda text: review_routes(text, 35), ["Use portable review links for 35 service gaps"]),
    "app.html": (patch_app, [
        "3D viewer link state is handed to the parent page (selected element, station, mode, tolerance, camera)",
        "The element inspector shows its Copy link button again; it copies the site address of the current view"]),
    "section.html": (patch_section, [
        "Clearance study reads bay, test height and grid sample from the link and refuses links it cannot restore",
        "Clearance study reports its state to the parent page"]),
    "pairs.html": (patch_pairs, ["Apartment 'Copy view link' copies the site address instead of a blob: address"]),
}
