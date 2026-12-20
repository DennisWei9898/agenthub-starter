"""Verify the rendered video, metadata, captions and poster. Write QA frames only to .work."""
from pathlib import Path
import re, subprocess, json, hashlib, sys
sys.dont_write_bytecode=True
import numpy as np
from build import ROOT, WORK, OUT, SRT, MP4, CUTS, FPS, ff, st
WORK.mkdir(exist_ok=True)
def inspect(file):
    return json.loads(subprocess.check_output(['ffprobe','-v','error','-show_entries','format=duration,size:format_tags:stream=codec_name,channels,width,height,sample_rate,duration,nb_frames,pix_fmt,avg_frame_rate:stream_tags','-of','json',file]))
def sha(file):
    return hashlib.sha256(file.read_bytes()).hexdigest()
def sheet(name,frames,cols,height):
    assert frames==sorted(set(frames)) and not len(frames)%cols
    vf="select="+"+".join("eq(n\\,%d)"%f for f in frames)+f",scale=-2:{height}:flags=lanczos,tile={cols}x{len(frames)//cols}:padding=2:color=0xF3ECE0"
    ff('-i',MP4,'-an','-vf',vf,'-frames:v','1',name+'.png')

meta=inspect(MP4)
poster=OUT/'poster.jpg'
video,audio=meta['streams']
duration=CUTS[-1]
assert (video['codec_name'],video['width'],video['height'],video['avg_frame_rate'],video['pix_fmt'])==('h264',1080,1920,'24/1','yuv420p')
assert (audio['codec_name'],audio['sample_rate'],audio['channels'])==('aac','48000',2)
assert int(video['nb_frames'])==duration*FPS==1296
assert 48<=duration<=56
assert all(abs(float(s['duration'])-duration)<1/FPS for s in (video,audio))
assert 0<MP4.stat().st_size<20_000_000
assert 0<poster.stat().st_size<20_000_000
assert inspect(poster)['streams'][0]['codec_name']=='mjpeg'
ff('-ss','1.33','-i',MP4,'-map_metadata','-1','-frames:v','1','-q:v','2','poster-check.jpg')
assert sha(poster)==sha(WORK/'poster-check.jpg')
ff('-xerror','-i',MP4,'-map','0:v:0','-map','0:a:0','-f','null','-')
pcm=np.frombuffer(subprocess.check_output(['ffmpeg','-v','error','-i',MP4,'-vn','-ar','48000','-ac','2','-f','f32le','-']),dtype='<f4')
chunks=pcm[:duration*96000].reshape(duration,96000)
level=20*np.log10(np.sqrt((chunks**2).mean(axis=1)).clip(min=1e-9))
peak=20*np.log10(np.abs(pcm).max())
assert max(level)<-11 and min(level)>-65 and peak<-2
stats=subprocess.run(['ffmpeg','-v','info','-nostats','-i',MP4,'-vn','-af','ebur128=peak=true','-f','null','-'],capture_output=True,text=True,check=True).stderr
summary=stats.split('Summary:')[-1]
lufs=float(re.search(r'I:\s+([\d.-]+) LUFS',summary).group(1))
true_peak=float(re.search(r'Peak:\s+([\d.-]+) dBFS',summary).group(1))
assert -24 < lufs < -18 and true_peak < -2
source=json.loads((ROOT/'shots.json').read_text())
subs=SRT.read_text().strip().split('\n\n')
assert len(source)==6 and len(subs)==18
captions=[]
for i,s in enumerate(source):
    for j,c in enumerate(s['captions']):
        a,b=CUTS[i:i+2]
        start=a+j*(b-a)/3+(.375 if i and j==0 else 0)
        end=a+(j+1)*(b-a)/3-(.375 if i!=5 and j==2 else 0)
        assert subs[i*3+j].splitlines()==[str(i*3+j+1),st(start)+' --> '+st(end),*c.split('|')]
        captions.append(round((start+end)*FPS/2))
sheet('six',[(x-1)*FPS for x in CUTS[1:]],3,640)
sheet('captions',captions,6,382)
sheet('boundaries',[n*FPS+j for n in CUTS[1:-1] for j in (-11,-5,0,5,11)],5,288)
sheet('motion',[0,16,33,65,95,115,round(9.39*24),round(17.15*24),round(18.17*24),round(25.38*24),round(30.47*24),round(42.18*24),round(46.91*24),round(47.48*24),round(49.53*24),round(49.74*24),round(50.30*24),1295],6,400)
# Decode the complete timeline at 1/6 scale. A black frame or lost chapter marker fails.
frames=np.frombuffer(subprocess.check_output(['ffmpeg','-v','error','-i',MP4,'-an','-vf','scale=180:320:flags=area,format=gray','-f','rawvideo','-']),dtype='u1').reshape(-1,320,180)
assert len(frames)==duration*FPS
black=np.sum((frames<25).mean(axis=(1,2))>.98)
blank=np.sum((frames<160).sum(axis=(1,2))<90)
assert not black and not blank
# Isolate dark ink in the native top track. Orange dots are brighter than 90.
track=np.frombuffer(subprocess.check_output(['ffmpeg','-v','error','-i',MP4,'-an','-vf','crop=1080:56:0:144,format=gray','-f','rawvideo','-']),dtype='u1').reshape(-1,56,1080)
marks=(track<90).sum(axis=1)
weight=marks.sum(axis=1)
assert np.all(weight>0)
centres=(marks*np.arange(1080)).sum(axis=1)/weight
transitions=[]
for i,cut in enumerate(CUTS[1:-1]):
    centre=round(cut*FPS)
    path=centres[centre-11:centre+12]
    change=np.diff(path)
    assert 164<path[-1]-path[0]<172 and np.max(change)<16 and np.min(change)>-1.5
    transitions.append(dict(second=cut,observations=len(path),advance_px_at_1080=round(path[-1]-path[0],1),max_jump=round(np.max(change),1)))
# Read back the actual printed code from the five chapters that have commands.
ocr=[]
for i,tm in enumerate([14,23,35,44,53],1):
    top,height={1:(1104,72),3:(877,360)}.get(i,(963,238))
    png=subprocess.check_output(['ffmpeg','-v','error','-ss',str(tm),'-i',MP4,'-vf',f'crop=874:{height}:84:{top},format=gray','-frames:v','1','-c:v','png','-f','image2pipe','-'])
    (WORK/f'commands-{i}.png').write_bytes(png)
    raw=subprocess.check_output(['tesseract','stdin','stdout','-l','eng','--psm','6'],input=png).decode()
    lines=[s.strip() for s in raw.splitlines() if s.strip()]
    assert lines==source[i]['commands'],(tm,lines)
    ocr.extend(lines)
assert len(ocr)==11
result=dict(black_frames=int(black),blank_frames=int(blank),envelope_frames=len(centres),transitions=transitions,ocr_exact=ocr,duration_seconds=duration,frames=int(video['nb_frames']),size_bytes=MP4.stat().st_size,stereo_lufs=lufs,true_peak_dbfs=true_peak,captions=len(subs),shots=len(source),full_decode=True,poster_exact=True,sha256={p.name:sha(p) for p in (MP4,poster,SRT)})
(WORK/'verification.json').write_text(json.dumps(result,indent=2)+'\n')
print(json.dumps(result,indent=2))
