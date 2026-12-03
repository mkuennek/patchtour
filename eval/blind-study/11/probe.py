"""Run from either sqlite-web revision using a disposable database."""
import json, logging, os, shutil, sqlite3, sys, tempfile, threading
from pathlib import Path
from urllib.parse import urlparse
sys.path.insert(0, os.getcwd())
from sqlite_web import sqlite_web as sw
from werkzeug.serving import make_server
from playwright.sync_api import sync_playwright

mode=sys.argv[1]
with tempfile.TemporaryDirectory() as work:
    db=Path(work)/'records.db'
    with sqlite3.connect(db) as conn:
        conn.executescript('CREATE TABLE books(title TEXT); INSERT INTO books VALUES ("First");')
    sw.initialize_app([str(db)])
    logging.getLogger('werkzeug').setLevel(logging.ERROR)
    srv=make_server('127.0.0.1',0,sw.app,threaded=True)
    thread=threading.Thread(target=srv.serve_forever,daemon=True)
    thread.start()
    base='http://127.0.0.1:'+str(srv.server_port)
    try:
        if mode=='fallback':
            client=sw.app.test_client()
            for query in [{},{'sql':'SELECT 1 AS one'}]:
                response=client.get('/missing/query/',query_string=query)
                final=client.get('/missing/query/',query_string=query,follow_redirects=True)
                print('query present:',bool(query),'status:',response.status_code,'redirect:',response.location,'final status:',final.status_code,'SQL present:',b'SELECT 1 AS one' in final.data)
            sys.exit(0)
        with sync_playwright() as pw:
            browser=pw.chromium.launch(executable_path=shutil.which('chromium'),args=['--no-sandbox'])
            page=browser.new_page(viewport={'width':1280,'height':800})
            page.set_default_timeout(4000)
            page.goto(base+'/books/query/')
            key=page.evaluate("'bookmarks:' + window.SQLITE_WEB_DB")
            def seed():
                page.evaluate('([k,v])=> localStorage.setItem(k,JSON.stringify(v))',[key,[['Legacy','SELECT 1']]])
                page.reload()
            def menu():
                page.locator('#bookmarksButton').click()
            def entries():
                return page.locator('#bookmarks a.bk').all_text_contents()
            def stored():
                return json.loads(page.evaluate('k=>localStorage.getItem(k)',key))
            seed()
            if mode=='navigate':
                page.locator('textarea[name=sql]').fill("INSERT INTO books VALUES ('Another')")
                page.locator('#add-bookmark').click()
                page.locator('#bookmark-name').fill('Insert')
                page.locator('#save-bookmark').click()
                print('saved:',stored())
                page.goto(base+'/query/')
                menu()
                print('menu:',entries())
                page.locator('#bookmarks a.bk').first.click()
                print('opened path:',urlparse(page.url).path,'execute prompt:',page.get_by_text('Press Execute to run this statement.').count())
                with sqlite3.connect(db) as conn:
                    print('row count:',conn.execute('select count(*) from books').fetchone()[0])
            elif mode=='menus':
                for width in [1280,390]:
                    page.set_viewport_size({'width':width,'height':800})
                    page.reload()
                    menu()
                    page.locator('#bookmarks').wait_for(state='visible')
                    out=Path(sys.argv[2])
                    out.mkdir(exist_ok=True,parents=True)
                    page.screenshot(path=str(out / (str(width)+'.png')))
            elif mode=='transfer':
                menu()
                print('actions:',page.locator('#bookmarks a').all_text_contents())
                if page.locator('#import-bookmarks').count():
                    page.locator('#import-bookmarks').set_input_files({'name':'test.json','mimeType':'application/json','buffer':json.dumps([['Both','SELECT 2','books'],['Legacy','SELECT 3']]).encode()})
                    page.wait_for_function("document.querySelector('#bookmarks').textContent.includes('Both')")
                    print('valid file:',stored())
                    message=[]
                    page.on('dialog',lambda dialog:(message.append(dialog.message),dialog.accept()))
                    page.locator('#import-bookmarks').set_input_files({'name':'bad.json','mimeType':'application/json','buffer':b'[["Partial","SELECT 4"],[12,"bad"]]'})
                    page.wait_for_timeout(300)
                    print('invalid file:',message,stored())
                    with page.expect_download() as downloaded:
                        page.locator('#bookmarks').get_by_text('Export',exact=True).click()
                    file=downloaded.value
                    print(file.suggested_filename, json.loads(file.path().read_text()))
            browser.close()
    finally:
        srv.shutdown()
        thread.join()
