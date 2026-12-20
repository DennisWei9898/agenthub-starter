"""Offline browser checks for the single-file game, using Python Playwright."""
from pathlib import Path
import json, hashlib
from playwright.sync_api import sync_playwright

root=Path(__file__).resolve().parent
path=root / "public" / "game" / "index.html"
result=dict(sha256=hashlib.sha256(path.read_bytes()).hexdigest(),checks=[],viewports=[],screenshots=[])
def verify(condition,title):
    if not condition: raise AssertionError(title)
    print('PASS',title)
    result['checks'].append(title)

with sync_playwright() as p:
    b=p.chromium.launch()
    result["chromium"]=b.version
    errors=[]
    network=[]
    for w,h in [(1280,820),(1440,900),(1024,640),(666,531),(820,390),(568,320),(320,568),(375,667),(390,844),(430,932)]:
        mobile=w<=600 or h<440
        page=b.new_page(viewport=dict(width=w,height=h),offline=True,has_touch=mobile)
        page.on("pageerror",lambda e:errors.append(str(e)))
        page.on("request",lambda r:network.append(r.url) if not r.url.startswith("file:") else None)
        page.goto(path.as_uri())
        val=page.evaluate
        def wait_until(condition):
            for _ in range(90):
                if val(condition):return
                page.wait_for_timeout(50)
            raise AssertionError(condition)
        btn=page.locator
        press=page.keyboard.press
        size=val("""()=>{
           const controls=[...document.querySelectorAll('button,#game,#status')];
           const allOnScreen=controls.every(el=>{
             const rect=el.getBoundingClientRect();
             return rect.left>=0&&rect.right<=innerWidth+.5&&rect.bottom<=innerHeight+.5&&rect.top>=0;
           })
           return [document.documentElement.scrollWidth,document.documentElement.scrollHeight,allOnScreen];
        }""")
        print(w,h,size)
        if size!=[w,h,True]:raise AssertionError((w,h,size))
        result["viewports"].append([w,h])
        if w in [1280,390]:
            fn="qa-"+str(w)+".jpg"
            page.screenshot(path=root/fn,quality=90)
            result["screenshots"].append(fn)
        if w==390:
            btn("#start").tap()
            btn('[data-key="down"]').tap()
            verify(val("piece.y===1&&score===0&&piece.cells.length===2"),"手機下降只走一列")
            btn('[data-key="drop"]').tap()
            wait_until("score===40 && blooms===4 && piece!==null")
            verify(val("piece.cells.some(q=>q.y===1)&&piece.cells.length===3"),"手機直落清掉四顆，接著出現三角形海種")
            btn('[data-key="left"]').tap()
            btn('[data-key="rotate"]').tap()
            verify(val("piece.x===2&&piece.cells[1].x===0&&piece.cells[1].y===1"),"觸控左移和旋轉")
            btn('[data-key="right"]').tap()
            verify(val("piece.x===3"),"觸控右移")
            btn('#pause').tap()
            verify(val("state==='paused'"),"觸控暫停")
            btn('#start').tap()
            btn('#restart').tap()
            verify(val("state==='playing'&&score===0&&blooms===0"),"觸控繼續與重新開始")
        if w!=1280:
            page.close()
            continue
        verify(val("state==='ready'&&!document.getElementById('start').hidden"),"首次開啟等待使用者開始")
        press('Enter')
        wait_until("piece.y===1")
        verify(val("state==='playing'&&piece.y===1"),"鍵盤開始與自動落下")
        press("ArrowLeft")
        press("ArrowUp")
        press("ArrowDown")
        verify(val("piece.x===2&&piece.cells[1].y===1&&piece.y>=2"),"鍵盤左移、旋轉、下降")
        press("p")
        old=val("JSON.stringify({piece,board,score,clock})")
        for key in ["ArrowRight","ArrowUp","Space","ArrowDown"]:press(key)
        page.wait_for_timeout(930)
        verify(val("state==='paused'&&JSON.stringify({piece,board,score,clock})") == old,"暫停時按鍵與計時均不推進")
        press("p")
        btn("#restart").click()
        press("Space")
        wait_until("score===40&&active()")
        verify(val("blooms===4&&chain===1&&board[H-1][4]===colors[3]"),"鍵盤直落、四顆 40 分與消除後沉降")
        wait_until("particles.length===0&&ripples.length===0")
        verify(val("!particles.length&&!ripples.length"),"完成後回收粒子與波紋")
        verify(val("""()=>{
          board=empty();board[H-1][3]=colors[0];piece=seeds([colors[1],colors[2]]);
          hard();
          return board[H-2][3]===colors[1]&&board[H-1][4]===colors[2]&&!board[H-2][4];
        }"""),"未消除時也分欄沉降")
        verify(val("""()=>{
         for(let len of [2,3])for(let angle=0;angle<4;angle++){
          for(let y=0;y<H;y++)for(let a=0;a<W;a++){
           board=empty();piece=seeds(colors.slice(0,len));
           piece.y=5;for(let k=0;k<angle;k++)rotate();
           piece.x=a;piece.y=y;if(!valid(piece))continue;
           const was=JSON.stringify(piece.cells);
           rotate();
           if(!valid(piece)||was===JSON.stringify(piece.cells))return false;
          }
         }
         return true;
        }"""),"兩顆與三顆造型在空盤所有合法格子及角度均可旋轉")
        verify(val("""()=>{
          fresh();begin();board=empty();piece=null;
          board[12].fill(colors[0],0,4);
          board[12][4]=colors[1];board[11].fill(colors[1],1,4);
          clearLoop();if(score!==40||blooms!==4)return false;
          wait=0;clearLoop();if(score!==120||blooms!==8||chain!==2)return false;
          wait=0;clearLoop();return active()&&board.flat().every(v=>!v);
        }"""),"兩次連鎖分別加 40 與 80 分，合計 120")
        verify(val("""()=>{
          fresh();begin();board=empty();piece=null;
          for(let j=0;j<4;j++){for(let i=0;i<j;i++)board[12-i][j]=colors[(j+i)%2+1];board[12-j][j]=colors[0]}
          clearLoop();return score===0;
        }"""),"只有對角接觸不可消除")
        verify(val("""()=>{
          fresh();begin();board=empty();
          for(let y=1;y<H;y++)board[y][3]=colors[1+y%2];
          hard();
          return state==='over'&&!piece&&board[0][3]===colors[0]&&!document.getElementById('cover').hidden;
        }"""),"出生點阻塞即結束，不覆蓋原有海種")
        press('p');press('Space');press('ArrowUp')
        verify(val("state==='over'&&!piece"),"結束後無法以暫停鍵或直落鍵繼續")
        btn("#start").click()
        verify(val("state==='playing'&&score===0&&blooms===0&&valid(piece)"),"堆滿後可從零重新開始")
        verify(val("""()=>{
         let count=0;
         for(let j=0;j<150;j++){
          fresh();begin();
          for(let i=0;i<180&&state==='playing';i++){
           for(let k=0;k<Math.random()*3;k++)rotate();
           const dx=Math.random()<.5?1:-1;
           for(let k=0;k<Math.random()*5;k++)move(dx);
           hard();
           while(wait>0){wait=0;clearLoop()}
           if(state==='playing'&&!valid(piece))return false;
           for(let y=0;y<H-1;y++)for(let z=0;z<W;z++)if(board[y][z]&&!board[y+1][z])return false;
           count++;
          }
         }
         return count;
        }""")>1000,"150 局隨機落子，不重疊、不懸空")
        page.close()
    b.close()
    if Path(p.webkit.executable_path).exists():
        b=p.webkit.launch()
        page=b.new_page(viewport=dict(width=390,height=844),has_touch=True,offline=True)
        page.on("pageerror",lambda e:errors.append(str(e)))
        page.on("request",lambda r:network.append(r.url) if not r.url.startswith("file:") else None)
        page.set_content(path.read_text())
        page.locator("#start").tap()
        page.locator('[data-key="drop"]').tap()
        page.wait_for_timeout(650)
        verify(page.evaluate("score===40&&blooms===4&&state==='playing'"),"WebKit 載入 HTML 內容，觸控開始與直落加分")
        result["webkit"]=b.version
        b.close()
    verify(not errors,'無瀏覽器程式錯誤')
    verify(not network,'離線開啟，沒有對外請求')
    result["network_requests"]=len(network)
(root/"qa.json").write_text(json.dumps(result,ensure_ascii=False,indent=2)+"\n")
