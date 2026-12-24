from playwright.sync_api import sync_playwright
from pathlib import Path
import os, tempfile, subprocess, time, shutil, urllib.request
root='http://127.0.0.1:18790'
parent=Path(tempfile.gettempdir()).resolve()
data=Path(tempfile.mkdtemp(prefix='je-media-browser-',dir=parent)).resolve()
env={**os.environ,'PORT':'18790','HOST':'127.0.0.1','JUSTEGO_DATA':str(data),'RENDER_PREVIEW':'no','SECURE_COOKIE':'no'}
server=subprocess.Popen(['node','server.mjs'],env=env,stdout=subprocess.DEVNULL,stderr=subprocess.PIPE)
def reg(page,u):
    page.goto(root)
    page.get_by_role('button',name='Ro‘yxatdan o‘tish').click()
    page.locator('[name=display]').fill(u)
    page.locator('[name=username]').fill(u)
    page.locator('[name=password]').fill('demo-only-12345')
    page.get_by_role('button',name='Ro‘yxatdan o‘tish').click()
    page.get_by_role('heading',name='Suhbatlar').wait_for()
try:
    for i in range(100):
        try:
            urllib.request.urlopen(root+'/api/health',timeout=1).close();break
        except Exception: time.sleep(.1)
    with sync_playwright() as p:
        chrome=r'C:\Program Files\Google\Chrome\Application\chrome.exe'
        browser=p.chromium.launch(executable_path=chrome,args=['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--mute-audio','--disable-gpu'])
        ca=browser.new_context(viewport={'width':1440,'height':900},permissions=['camera','microphone'])
        cb=browser.new_context(viewport={'width':390,'height':844})
        a=ca.new_page();b=cb.new_page();errors=[]
        for page in (a,b):page.on('pageerror',lambda err:errors.append(str(err)))
        reg(a,'AliceDemo');reg(b,'BobDemo')
        a.get_by_role('button',name='Yangi suhbat').first.click()
        a.get_by_role('button',name='BobDemo').click()
        a.get_by_role('button',name='Yaratish').click()
        a.get_by_role('button',name='Stikerlar',exact=True).click()
        a.get_by_role('button',name='Stiker 😎',exact=True).click()
        b.get_by_role('button',name='AliceDemo').first.wait_for();b.get_by_role('button',name='AliceDemo').first.click()
        b.locator('.message-area .sticker').wait_for()
        for kind,label,play in [('voice','Ovozli xabar','Tinglash'),('video','Video xabar','Videoni ko‘rish')]:
            a.get_by_role('button',name=label,exact=True).click()
            a.get_by_role('button',name='Yozishni boshlash').click()
            a.locator('.record-clock').wait_for(timeout=15000)
            a.wait_for_timeout(1400)
            a.get_by_role('button',name='To‘xtatish',exact=True).click()
            a.get_by_text('Yozuv tayyor',exact=True).wait_for(timeout=15000)
            a.locator('.record-actions').get_by_role('button',name='Yuborish').click()
            card=b.locator('.message-area .file-card').filter(has_text=label)
            card.wait_for(timeout=45000)
            card.get_by_role('button',name=play).click()
            element=card.locator('audio' if kind=='voice' else 'video')
            element.wait_for(timeout=20000)
            element.evaluate("(el)=>new Promise((resolve,reject)=>{if(el.readyState>=1)resolve(true);else{el.addEventListener('loadedmetadata',()=>resolve(true),{once:true});el.addEventListener('error',()=>reject(new Error('Media error')),{once:true});setTimeout(()=>reject(new Error('metadata timeout')),8000)}})",timeout=10000)
            print('PASS '+kind+' fake-device recording, review, upload and recipient metadata')
        assert not errors,errors
        print('PASS sticker delivered, actual two-browser media message flow; no page errors')
        browser.close()
finally:
    server.terminate()
    try:server.wait(timeout=5)
    except subprocess.TimeoutExpired:server.kill();server.wait()
    if data.parent==parent and data.name.startswith('je-media-browser-'):shutil.rmtree(data,ignore_errors=True)

