"""Original 18-bar instrumental for AgentHub. No audio samples or voice data."""
from pathlib import Path
import wave
import numpy as np

# Chords are voiced from the bass up. The 18 bars link the six chapters.
HARMONY=[
 (38,54,57,61,64),(45,55,59,62,64),(43,54,57,59,62),
 (40,55,59,62,66),(45,55,59,61,64),(38,54,57,61,64),
 (42,57,61,64,69),(47,54,57,62,66),(43,55,59,62,66),
 (40,55,59,62,66),(45,55,59,62,64),(38,54,57,61,64),
 (47,54,57,62,66),(43,55,59,62,66),(40,55,59,62,66),
 (45,55,59,62,64),(45,55,59,61,64),(38,54,57,61,64)]
# On-beat and off-beat replies. Played in concert pitch by the electric keys below.
LEAD=[
 [(0,69),(1.5,66),(2,64)],[(.5,62),(1,64),(2.5,69)],[(0,71),(2,69)],
 [(0,67),(1.5,66),(2.5,62)],[(0,64),(2.5,61)],[(0,62),(2,66)],
 [(.5,64),(1,66),(2,69)],[(0,71),(1,69),(2.5,66)],[(.5,67),(2,62)],
 [(0,64),(1.5,67),(2,71)],[(0,69),(2,64)],[(0,66),(1,64),(2.5,62)],
 [(0,66),(1.5,69),(2,71)],[(0,67),(1.5,66),(2.5,62)],[(0,64),(2,67)],
 [(0,69),(1.5,66),(2,64)],[(.5,62),(1,64),(2.5,61)],[(0,62),(1,69)]]
HZ=48000
BEAT=.75
N=HZ*54

def synth(path):
    mix=np.zeros((N,2),dtype=np.float64)
    def note(start,key,length,gain,balance,timbre):
        i=round(start*HZ)
        n=min(round(length*HZ),N-i)
        t=np.arange(n)/HZ
        phase=2*np.pi*440*2**((key-69)/12)*t
        if timbre=='keys':
            attack,decay=.012,1.0
            x=np.sin(phase+.42*np.exp(-4*t)*np.sin(phase*2.01))
            x+=.105*np.sin(2.002*phase)*np.exp(-1.6*t)
        elif timbre=='felt':
            attack,decay=.09,.49
            x=.64*np.sin(phase)+.36*np.sin(.9977*phase)+.08*np.sin(phase*2.001)
        else:
            attack,decay=.04,.96
            x=np.sin(phase)+.25*np.sin(phase*2)*np.exp(-t)
        x*=gain*(1-np.exp(-t/attack))*np.exp(-t*decay)*np.minimum(1,(n/HZ-t)/.31)**2
        mix[i:i+n,0]+=x*(1-balance)
        mix[i:i+n,1]+=x*(1+balance)
    for k,(tones,melody) in enumerate(zip(HARMONY,LEAD)):
        bar=3*k
        note(bar,tones[0],2.91,.098,0,'bass')
        for n,pitch in enumerate(tones[1:]):
            note(bar+.033*n,pitch,3.17,.041,(-.23,.21,-.17,.27)[n],'felt')
        for j,(beat,pitch) in enumerate(melody):
            note(bar+beat*BEAT,pitch,1.96,.109 if j==0 else .081,.11*(-1)**k,'keys')
        if k!=17:
            note(bar+2.25,tones[2],.61,.036,(-1)**k*.23,'keys')
    # Short, decorrelated room tail made solely from the performance.
    dry=mix.copy()
    for sec,volume in [(.043,.11),(.094,.065),(.158,.05),(.234,.033),(.354,.017)]:
        n=int(sec*HZ)
        mix[n:]+=dry[:-n,::-1]*volume
    mix[:4800]*=np.linspace(0,1,4800)[:,None]
    mix[-63000:]*=np.linspace(1,0,63000)[:,None]**1.6
    mix*=.53/np.max(np.abs(mix))
    with wave.open(str(path),'wb') as f:
        f.setnchannels(2)
        f.setsampwidth(2)
        f.setframerate(HZ)
        f.writeframes((mix*32767).astype('<i2').tobytes())
if __name__=='__main__': synth(Path('score.wav'))
