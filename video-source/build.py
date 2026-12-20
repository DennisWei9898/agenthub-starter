#!/usr/bin/env python3
"""Rebuild six continuous chapters in a scratch directory. No AgentHub access needed."""
import sys, json, shutil, subprocess
from pathlib import Path
sys.dont_write_bytecode=True
import score

ROOT=Path(__file__).resolve().parent
OUT=ROOT.parent
WORK=OUT/'.work'
PROJECT=WORK/'film'
FPS=24
CUTS=(0,6,15,24,36,45,54)
NAME='agenthub-quickstart'
MP4=OUT/(NAME+'.mp4')
SRT=OUT/(NAME+'.srt')
CLI=WORK/'node_modules/.bin/mografy'
def run(*cmd):
    subprocess.run([str(x) for x in cmd],cwd=WORK,check=True)
def ff(*cmd): run('ffmpeg','-v','error','-y',*cmd)
def st(s):
    ms=round(s*1000)
    return '00:00:%02d,%03d'%divmod(ms,1000)
def story():
    shots=json.loads((ROOT/'shots.json').read_text())
    assert len(shots)==6 and [len(s['commands']) for s in shots]==[0,1,2,4,2,2]
    subs=[]
    for i,s in enumerate(shots):
        start,end=CUTS[i:i+2]
        beat=(end-start)/3
        s.update(start=start,end=end,handoff=.8,stop=end-.88,sub=[])
        assert len(s['captions'])==3
        for j,line in enumerate(s.pop('captions')):
            a=start+j*beat+(.375 if j==0 and i else 0)
            b=start+(j+1)*beat-(.375 if j==2 and i!=5 else 0)
            s['sub'].append(dict(start=a,end=b,line=line))
            subs.append(f'{len(subs)+1}\n{st(a)} --> {st(b)}\n'+line.replace('|','\n')+'\n')
    SRT.write_text('\n'.join(subs))
    return shots

def prepare():
    for f in ('package.json','package-lock.json'):
        shutil.copy2(ROOT/f,WORK/f)
    if not CLI.exists() or json.loads((WORK/'node_modules/mografy/package.json').read_text())['version']!='0.1.8':
        run('npm','ci','--ignore-scripts','--no-fund','--no-audit')
    assert subprocess.check_output([CLI,'--version'],cwd=WORK,text=True).strip()=='0.1.8'
    assets=PROJECT/'assets'
    assets.mkdir(exist_ok=True,parents=True)
    (PROJECT/'scenes').mkdir(exist_ok=True)
    shots=story()
    shutil.copy2(ROOT/'scenes/main.ts',PROJECT/'scenes/main.ts')
    shutil.copy2(ROOT/'style.md',PROJECT/'style.md')
    (PROJECT/'scenes/timing.ts').write_text('export const film='+json.dumps(shots,ensure_ascii=False,indent=2)+';\n')
    fonts=[]
    for family,weight,name in [('Noto Sans CJK TC',500,'NotoSansCJKtc-Medium-subset.otf'),('Noto Serif CJK TC',700,'NotoSerifCJKtc-Bold-subset.otf')]:
        shutil.copy2(WORK/'node_modules/mografy/extras/cjk/fonts'/name,assets/name)
        fonts.append(dict(family=family,weight=weight,path='assets/'+name))
    shutil.copy2(ROOT/'assets/OFL-NotoCJK.txt',assets/'OFL-NotoCJK.txt')
    settings=dict(name='AgentHub · 54 秒上手',version=1,scene='scenes/main.ts',aspectRatio='9:16',seed=1,params={},fonts=fonts,
        render=dict(scale=1,fps=FPS,workers=2,samples=1,mixing='srgb',bitrate='10M',glow=0,grain=0,encoding='crf',preset='fast',crf=16,includeAudio=False),
        review=dict(times=[0.,1.33,3.31]+[s['stop'] for s in shots]+[18.88,29.72,37.42,46.05,48.88,54-1/24],
            transitions=[dict(name='Chapter '+str(i+1),start=s['end']-.42,end=s['end']+.42,step=1/FPS) for i,s in enumerate(shots[:-1])]))
    (PROJECT/'mografy.json').write_text(json.dumps(settings,ensure_ascii=False,indent=2)+'\n')
    score.synth(WORK/'score.wav')
    ff('-i','score.wav','-af','loudnorm=I=-21:TP=-4:LRA=7','-ar','48000','-ac','2','mastered.wav')
    run(CLI,'check','film')
    run(CLI,'review','film')

def export():
    for name in ('scenes/main.ts','style.md'):
        assert (ROOT/name).read_bytes()==(PROJECT/name).read_bytes(), 'Restart review after edits'
    assert (PROJECT/'scenes/timing.ts').read_text()=='export const film='+json.dumps(story(),ensure_ascii=False,indent=2)+';\n'
    run(CLI,'export','film','--format','mp4','--codec','h264','--resolution','1080p','--orientation','portrait','--workers','2','-o','picture.mp4')
    ff('-i','film/renders/picture.mp4','-i','mastered.wav','-map','0:v:0','-map','1:a:0','-c:v','copy','-c:a','aac','-ar','48000','-b:a','160k','-map_metadata','-1','-movflags','+faststart','final.mp4')
    ff('-ss','1.33','-i','final.mp4','-map_metadata','-1','-frames:v','1','-q:v','2','poster.jpg')
    assert (WORK/'final.mp4').stat().st_size<20_000_000
    shutil.copy2(WORK/'final.mp4',MP4)
    shutil.copy2(WORK/'poster.jpg',OUT/'poster.jpg')
if __name__=='__main__':
    WORK.mkdir(exist_ok=True)
    action=sys.argv[1] if len(sys.argv)>1 else 'review'
    if action not in ('review','export','all'): raise SystemExit('build.py review | export | all')
    if action!='export': prepare()
    if action!='review': export()
