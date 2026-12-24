from playwright.sync_api import sync_playwright
from pathlib import Path
import tempfile,time,os,zipfile
from reportlab.pdfgen import canvas
root='http://127.0.0.1:8787'
def reg(page,u):
    page.goto(root)
    page.get_by_role('button',name='Ro‘yxatdan o‘tish').click()
    page.locator('[name=display]').fill(u)
    page.locator('[name=username]').fill(u)
    page.locator('[name=password]').fill('test-pass-123')
    page.get_by_role('button',name='Ro‘yxatdan o‘tish').click()
    page.get_by_role('heading',name='Suhbatlar').wait_for()
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),args=['--no-sandbox','--disable-gpu'])
    ca=browser.new_context(viewport={'width':1440,'height':900}); cb=browser.new_context(viewport={'width':390,'height':844},accept_downloads=True)
    a=ca.new_page();b=cb.new_page();errors=[]
    for page in [a,b]:
        page.on('pageerror',lambda err:errors.append(str(err)))
        page.on('console',lambda m: print('console',m.type,m.text) if m.type=='error' else None)
        page.on('response',lambda r: print('response',r.status,r.url) if r.status>=400 else None)
    suffix=str(int(time.time()))
    alice='Alice'+suffix; bob='Bob'+suffix
    reg(a,alice);reg(b,bob)
    a.get_by_role('button',name='Yangi suhbat').first.click()
    a.get_by_role('button',name=bob).click()
    a.get_by_role('button',name='Yaratish').click()
    a.get_by_role('textbox',name='Xabar yozing...').fill('Salom, JUST EGO!')
    a.get_by_role('button',name='Yuborish').click()
    b.get_by_role('button',name=alice).first.wait_for()
    b.get_by_role('button',name=alice).first.click()
    b.locator('.message-text').filter(has_text='Salom, JUST EGO!').wait_for()
    b.get_by_role('textbox',name='Xabar yozing...').fill('Faylni yuborishingiz mumkin.')
    b.get_by_role('button',name='Yuborish').click()
    a.locator('.message-text').filter(has_text='Faylni yuborishingiz mumkin.').wait_for()
    f=Path(tempfile.gettempdir())/'justego-demo.zip'
    with zipfile.ZipFile(f,'w',compression=zipfile.ZIP_STORED) as z:z.writestr('demo.txt',b'JUST EGO test' * 100000)
    a.locator('input[type=file]').first.set_input_files(str(f))
    try: a.get_by_text('Fayl yuborildi · SHA-256 ✓',exact=True).wait_for(timeout=15000)
    except Exception:
        print(a.locator('body').inner_text());a.screenshot(path='tests/failure.png');raise
    b.get_by_text('justego-demo.zip',exact=True).first.wait_for()
    with b.expect_download() as dl:
        b.get_by_role('link',name='Yuklab olish').first.click()
    assert Path(dl.value.path()).read_bytes()==f.read_bytes()
    # Interrupt the second chunk once in Chromium; the sender retries against real server offset.
    interrupted={'done':False}
    def interrupt(route):
        req=route.request
        if req.method=='PATCH' and req.headers.get('upload-offset')==str(8*1024*1024) and not interrupted['done']:
            interrupted['done']=True;route.abort()
        else: route.continue_()
    a.route('**/api/uploads/*',interrupt)
    big=Path(tempfile.gettempdir())/'justego-interrupted.iso';big.write_bytes(b'Z'*(17*1024*1024))
    a.locator('input[type=file]').first.set_input_files(str(big))
    b.locator('.file-meta b').filter(has_text=big.name).first.wait_for(timeout=60000)
    assert interrupted['done']
    with b.expect_download() as dl2:
        b.locator('.file-card').filter(has_text=big.name).get_by_role('link').first.click()
    assert Path(dl2.value.path()).read_bytes()==big.read_bytes()
    a.unroute('**/api/uploads/*',interrupt)
    # Real offline text queue.
    ca.set_offline(True)
    a.get_by_role('textbox',name='Xabar yozing...').fill('Offline test')
    a.get_by_role('button',name='Yuborish').click()
    a.get_by_text('Navbatda',exact=True).first.wait_for()
    ca.set_offline(False)
    b.locator('.message-text').filter(has_text='Offline test').wait_for(timeout=30000)
    pdf=Path(tempfile.gettempdir())/'justego-preview.pdf';draw=canvas.Canvas(str(pdf));draw.setFont('Helvetica',24);draw.drawString(80,740,'JUST EGO - PDF preview');draw.save()
    a.locator('input[type=file]').first.set_input_files(str(pdf))
    card=b.locator('.file-card').filter(has_text='justego-preview.pdf').first
    card.wait_for(timeout=30000)
    card.get_by_role('button',name='Oldindan ko‘rish').click()
    card.locator('canvas.preview').wait_for(timeout=15000)
    b.wait_for_timeout(1300)
    assert card.locator('canvas.preview').evaluate('(canvas)=>canvas.width>200 && canvas.height>300')
    a.screenshot(path='tests/desktop.png',full_page=True);b.screenshot(path='tests/mobile.png',full_page=True)
    assert not errors,errors
    print('PASS: real Chromium two independent accounts, messages, ZIP & 17 MiB interrupted ISO uploads, SHA-256, mobile download byte equality, offline queue; no page errors')
    browser.close()
