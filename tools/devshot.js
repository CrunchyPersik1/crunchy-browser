'use strict'

// Dev-помощник для проверки интерфейса без ручного тыканья:
//   electron . --shot --open=https://example.com
//   electron . --shot --open=crunchy://settings
//   electron . --shot --dev-omni
const { desktopCapturer, app } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

module.exports = function devshot(_app, crunchy, delay = 3500) {
  const flags = process.argv.filter((a) => a.startsWith('--'))
  const openArg = flags.find((a) => a.startsWith('--open='))
  const shotArg = flags.find((a) => a.startsWith('--shot'))
  const out =
    shotArg && shotArg.includes('=') ? shotArg.split('=')[1] : path.join(process.cwd(), 'shot.png')

  const capture = async () => {
    try {
      const sources = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: { width: 1920, height: 1080 }
      })
      if (!sources.length) throw new Error('нет источников экрана')
      fs.writeFileSync(out, sources[0].thumbnail.toPNG())
      console.log('SHOT_SAVED', out)
    } catch (err) {
      console.error('SHOT_FAIL', err.message)
    }
    setTimeout(() => app.quit(), 200)
  }

  setTimeout(async () => {
    try {
      const c = crunchy.focused || [...crunchy.windows][0]
      console.log('DEV_ARGV', JSON.stringify(process.argv), 'controller=', !!c)
      if (openArg && c) {
        const urls = openArg.slice('--open='.length).split('|')
        console.log('DEV_OPEN', urls)
        urls.forEach((u, i) => {
          if (i === 0) c.navigate(u)
          else c.createTab(u, { active: i === urls.length - 1 })
        })
      }
      const extArg = flags.find((a) => a.startsWith('--dev-ext='))
      if (extArg) {
        const id = extArg.split('=')[1]
        const res = await crunchy.extensions.installById(id)
        console.log('DEV_EXT', JSON.stringify(res))
        if (c) c.navigate('crunchy://extensions')
        await new Promise((r) => setTimeout(r, 1500))
      }

      if (flags.includes('--dev-full') && c) {
        c.win.setFullScreen(true)
        await new Promise((r) => setTimeout(r, 900))
        console.log('DEV_FULL fullscreen:', c.win.isFullScreen())
      }

      if (flags.includes('--dev-proxy-pac')) {
        const s = crunchy.settings
        s.set('proxyMode', 'manual')
        s.set('proxyScheme', 'socks5')
        s.set('proxyHost', '127.0.0.1')
        s.set('proxyPort', '1080')
        s.set('proxyOnlySites', 'youtube.com, googlevideo.com')
        await crunchy.proxy.applyFromSettings(s)
        const yt = await crunchy.ses.resolveProxy('https://www.youtube.com/watch?v=1')
        const ex = await crunchy.ses.resolveProxy('https://example.com/')
        console.log('PAC youtube →', yt)
        console.log('PAC example →', ex)
        try {
          const res = await crunchy.ses.fetch(crunchy.proxy.pac.url, { cache: 'no-store' })
          const text = await res.text()
          console.log('PAC файл:', text.replace(/\s+/g, ' ').slice(0, 260))
        } catch (err) {
          console.log('PAC ошибка:', err.message)
        }
      }

      if (flags.includes('--dev-signin') && c) {
        c.navigate('https://accounts.google.com/signin')
        await new Promise((r) => setTimeout(r, 6000))
        const before = await c.activeTab.wc
          .executeJavaScript(
            "JSON.stringify({ ua: navigator.userAgent, chromeKeys: window.chrome ? Object.keys(window.chrome) : null, url: location.href })"
          )
          .catch((e) => 'ERR ' + e.message)
        console.log('SIGNIN before:', before)
        const focused = await c.activeTab.wc
          .executeJavaScript(
            "(() => { const i = document.querySelector('input[type=\"email\"], #identifierId'); if (!i) return 'нет поля'; i.focus(); return 'ok' })()"
          )
          .catch((e) => 'ERR ' + e.message)
        console.log('SIGNIN field:', focused)
        const wcTab = c.activeTab.wc
        for (const ch of 'test.testovich.98765') {
          wcTab.sendInputEvent({ type: 'char', keyCode: ch })
          await new Promise((r) => setTimeout(r, 25))
        }
        await new Promise((r) => setTimeout(r, 400))
        wcTab.sendInputEvent({ type: 'keyDown', keyCode: 'Return' })
        wcTab.sendInputEvent({ type: 'keyUp', keyCode: 'Return' })
        console.log('SIGNIN ввёл адрес и нажал Enter')
        await new Promise((r) => setTimeout(r, 9000))
        const after = await c.activeTab.wc
          .executeJavaScript('location.href')
          .catch((e) => 'ERR ' + e.message)
        console.log('SIGNIN after:', after)
      }

      if (flags.includes('--dev-fp') && c) {
        c.navigate('https://accounts.google.com/signin')
        await new Promise((r) => setTimeout(r, 6000))
        const fp = await c.activeTab.wc
          .executeJavaScript(
            `JSON.stringify({
              ua: navigator.userAgent,
              vendor: navigator.vendor,
              plugins: navigator.plugins.length,
              mimes: navigator.mimeTypes.length,
              hasChrome: typeof window.chrome,
              chromeKeys: window.chrome ? Object.keys(window.chrome) : [],
              hasRuntime: !!(window.chrome && window.chrome.runtime),
              langs: navigator.languages,
              cores: navigator.hardwareConcurrency,
              mem: navigator.deviceMemory,
              webdriver: navigator.webdriver,
              brands: navigator.userAgentData && navigator.userAgentData.brands,
              hasUAData: !!navigator.userAgentData,
              platform: navigator.platform
            })`
          )
          .catch((e) => 'ERR ' + e.message)
        console.log('FP', fp)
      }

      if (flags.includes('--dev-google') && c) {
        c.navigate('https://accounts.google.com/signin')
        await new Promise((r) => setTimeout(r, 7000))
        const res = await c.activeTab.wc
          .executeJavaScript(
            "JSON.stringify({ brands: navigator.userAgentData && navigator.userAgentData.brands, platform: navigator.userAgentData && navigator.userAgentData.platform, url: location.href })"
          )
          .catch((e) => 'ERR ' + e.message)
        console.log('GOOGLE', res)
      }

      if (flags.includes('--dev-headers-page') && c) {
        c.navigate('https://httpbin.org/headers')
        await new Promise((r) => setTimeout(r, 6000))
        const body = await c.activeTab.wc
          .executeJavaScript('document.body.innerText')
          .catch((e) => 'ERR ' + e.message)
        try {
          const parsed = JSON.parse(body)
          const h = parsed.headers || {}
          const pick = (k) => Object.keys(h).find((x) => x.toLowerCase() === k)
          for (const key of ['user-agent', 'sec-ch-ua', 'sec-ch-ua-full-version-list', 'sec-ch-ua-mobile', 'sec-ch-ua-platform']) {
            const real = pick(key)
            console.log('HDRP', key, '=', real ? h[real] : '(нет)')
          }
        } catch {
          console.log('HDRP не разобрал:', String(body).slice(0, 160))
        }
        const uaData = await c.activeTab.wc
          .executeJavaScript(
            "JSON.stringify({ brands: navigator.userAgentData && navigator.userAgentData.brands, platform: navigator.userAgentData && navigator.userAgentData.platform })"
          )
          .catch((e) => 'ERR')
        console.log('HDRP userAgentData:', uaData)
      }

      if (flags.includes('--dev-headers')) {
        try {
          const res = await crunchy.ses.fetch('https://httpbin.org/headers', { cache: 'no-store' })
          const text = await res.text()
          const parsed = JSON.parse(text)
          const h = parsed.headers || {}
          const pick = (k) => Object.keys(h).find((x) => x.toLowerCase() === k)
          console.log('HDR status:', res.status)
          for (const key of ['user-agent', 'sec-ch-ua', 'sec-ch-ua-full-version-list', 'sec-ch-ua-mobile', 'sec-ch-ua-platform']) {
            const real = pick(key)
            console.log('HDR', key, '=', real ? h[real] : '(нет)')
          }
        } catch (err) {
          console.log('HDR ошибка:', err.message)
        }
      }

      if (flags.includes('--dev-omni') && c) {
        crunchy.history.add('https://example.com/buddy-test', 'buddy test query')
        const wc = c.win.webContents
        wc.focus()
        await wc.executeJavaScript(
          "(() => { const el = document.getElementById('url'); el.focus(); el.value = 'buddy'; el.dispatchEvent(new Event('input')); return true })()"
        )
        await new Promise((r) => setTimeout(r, 1800))
        console.log('OMNI visible:', crunchy.omnibox.visible, '| items:', crunchy.omnibox.items.length)
        if (crunchy.omnibox.visible) {
          const popupWc = crunchy.omnibox.win.webContents
          await popupWc.executeJavaScript(
            "window.__picked = 'нет'; const orig = window.omni.pick;" +
              "window.omni.pick = (i) => { window.__picked = i; return orig(i) }; 1"
          )
          const hit = await popupWc.executeJavaScript(
            "(() => { const el = document.elementFromPoint(300, 33); return el ? el.className : 'null' })()"
          )
          console.log('OMNI под курсором:', hit)
          popupWc.sendInputEvent({ type: 'mouseMove', x: 300, y: 33 })
          popupWc.sendInputEvent({ type: 'mouseDown', x: 300, y: 33, button: 'left', clickCount: 1 })
          popupWc.sendInputEvent({ type: 'mouseUp', x: 300, y: 33, button: 'left', clickCount: 1 })
          await new Promise((r) => setTimeout(r, 1500))
          const picked = await popupWc.executeJavaScript('String(window.__picked)')
          console.log('OMNI picked:', picked, '| url:', c.activeTab && c.activeTab.url)
        }
      }

      if (flags.includes('--dev-default')) {
        const db = require('../src/main/default-browser')
        console.log('DEV_DEF before:', await db.isDefault())
        const registered = await db.register()
        console.log('DEV_DEF registered:', registered)
        console.log('DEV_DEF after:', await db.isDefault())
        console.log('DEV_DEF argv url:', db.urlFromArgv(['x', '--foo', 'https://habr.com/ru/']))
      }

      if (flags.includes('--dev-crash') && c) {
        const tab = c.activeTab
        let loads = 0
        tab.wc.on('did-start-loading', () => {
          loads++
          console.log('CRASH_LOAD', loads, tab.url)
        })
        tab.wc.on('render-process-gone', (_e, d) => console.log('CRASH_GONE', JSON.stringify(d)))
        await new Promise((r) => setTimeout(r, 600))
        tab.wc.forcefullyCrashRenderer()
        await new Promise((r) => setTimeout(r, 4000))
        console.log('DEV_CRASH перезагрузок после падения:', loads)
      }

      if (flags.includes('--dev-why') && c) {
        for (const tab of c.tabs.values()) {
          tab.wc.on('render-process-gone', (_e, details) => {
            console.log('GONE', tab.id, JSON.stringify(details))
          })
        }
        await new Promise((r) => setTimeout(r, 4000))
        console.log('DEV_WHY done')
      }

      if (flags.includes('--dev-watch') && c) {
        const counts = new Map()
        const hook = (win) => {
          for (const tab of win.tabs.values()) {
            if (counts.has(tab.id)) continue
            counts.set(tab.id, 0)
            tab.wc.on('did-start-loading', () => {
              counts.set(tab.id, counts.get(tab.id) + 1)
              console.log('LOAD_START', tab.id, tab.url)
            })
          }
        }
        hook(c)
        c.createTab('https://example.com')
        await new Promise((r) => setTimeout(r, 5000))
        for (const win of crunchy.windows) hook(win)
        await new Promise((r) => setTimeout(r, 3000))
        console.log('DEV_WATCH', JSON.stringify([...counts.entries()]))
      }

      if (flags.includes('--dev-tear') && c) {
        const dump = (label) => {
          for (const win of crunchy.windows) {
            const info = win.order.map((tabId) => {
              const t = win.tabs.get(tabId)
              return t ? `${tabId}=${t.url}` : `${tabId}=НЕТ`
            })
            console.log(`DEV_${label}`, `active=${win.activeId}`, `[${info.join(', ')}]`)
          }
        }
        dump('BEFORE')
        const before = c.order.length
        const id = c.order[c.order.length - 1]
        const ok = c.tearOff(id, 900, 400)
        await new Promise((r) => setTimeout(r, 1500))
        console.log('DEV_TEAR ok:', ok, '| было:', before, '| стало:', c.order.length, '| окон:', crunchy.windows.size)
        dump('AFTER')
      }

      if (flags.includes('--dev-import')) {
        const { importYandex } = require('../src/main/import')
        const res = await importYandex(crunchy)
        console.log('DEV_IMPORT', JSON.stringify(res))
      }

      if (flags.includes('--dev-yt') && c) {
        const proxyDecision = await crunchy.ses.resolveProxy('https://www.youtube.com')
        console.log('DEV_YT proxy:', proxyDecision)
        c.navigate('https://www.youtube.com/watch?v=dQw4w9WgXcQ')
        await new Promise((r) => setTimeout(r, 26000))
        const info = await c.activeTab.wc.executeJavaScript(`(() => {
          const v = document.querySelector('video');
          const b = v ? v.buffered : null;
          const bufferedEnd = b && b.length ? b.end(b.length - 1) : 0;
          let dropped = null;
          try { const q = v.getVideoPlaybackQuality(); dropped = q.droppedVideoFrames + '/' + q.totalVideoFrames; } catch (e) {}
          return {
            docReady: document.readyState,
            app: !!document.querySelector('ytd-app'),
            thumbs: document.querySelectorAll('ytd-thumbnail img').length,
            hasVideo: !!v,
            duration: v ? Math.round(v.duration || 0) : 0,
            currentTime: v ? Math.round(v.currentTime || 0) : 0,
            bufferedEnd: Math.round(bufferedEnd),
            readyState: v ? v.readyState : -1,
            paused: v ? v.paused : null,
            size: v ? v.videoWidth + 'x' + v.videoHeight : '',
            dropped,
            adShowing: !!document.querySelector('.ad-showing'),
            bodyBg: getComputedStyle(document.body).backgroundColor
          };
        })()`)
        console.log('DEV_YT', JSON.stringify(info))
      }

      if (flags.includes('--dev-proxy')) {
        const result = await crunchy.proxy.test()
        console.log('DEV_PROXY', JSON.stringify(result), '| mode:', crunchy.proxy.describe())
      }

      if (flags.includes('--dev-check') && c) {
        const res = await c.activeTab.wc
          .executeJavaScript(
            `JSON.stringify({
              importSection: !!document.querySelector('#importYandex'),
              proxyOnly: !!document.querySelector('#proxyOnly'),
              proxyOnlyValue: (document.querySelector('#proxyOnly') || {}).value,
              passBtn: !!document.querySelector('#importPass'),
              hasApi: !!(window.crunchy && window.crunchy.importData),
              sections: [...document.querySelectorAll('h2')].map(h => h.textContent)
            })`
          )
          .catch((e) => 'ошибка: ' + e.message)
        console.log('DEV_CHECK', res)
      }

      if (flags.includes('--dev-scroll') && c) {
        await c.activeTab.wc
          .executeJavaScript('window.scrollTo(0, document.body.scrollHeight)')
          .catch(() => {})
        await new Promise((r) => setTimeout(r, 500))
      }

      if (flags.includes('--dev-top') && c) {
        await c.activeTab.wc.executeJavaScript('window.scrollTo(0, 0)').catch(() => {})
        await new Promise((r) => setTimeout(r, 400))
      }

      if (flags.includes('--dev-menu') && c) {
        await c.win.webContents.executeJavaScript("document.getElementById('menu').click()")
        await new Promise((r) => setTimeout(r, 600))
      }

      if (flags.includes('--dev-keys') && c) {
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
        const send = (keyCode, modifiers = []) =>
          c.win.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers })
        const before = c.order.length
        send('T', ['control'])
        await sleep(500)
        console.log('DEV_KEYS ctrl+t tabs:', before, '->', c.order.length)
        send('W', ['control'])
        await sleep(500)
        console.log('DEV_KEYS ctrl+w tabs:', c.order.length)
        send('L', ['control'])
        await sleep(400)
        const focused = await c.win.webContents.executeJavaScript(
          'document.activeElement ? document.activeElement.id : null'
        )
        console.log('DEV_KEYS ctrl+l focused element:', focused)
      }

      if (flags.includes('--dev-download') && c) {
        c.navigate('http://127.0.0.1:8123/')
        await new Promise((r) => setTimeout(r, 1500))
        c.activeTab.wc.downloadURL('http://127.0.0.1:8123/archive-test.zip')
        await new Promise((r) => setTimeout(r, 1800))
        c.navigate('crunchy://downloads')
        await new Promise((r) => setTimeout(r, 800))
        console.log('DEV_DL', JSON.stringify(crunchy.downloads.list().map((d) => ({ n: d.filename, s: d.state, p: d.path }))))
      }


      if (flags.includes('--dev-signin') && c) {
        c.navigate('https://accounts.google.com/signin')
        await new Promise((r) => setTimeout(r, 6000))
        const before = await c.activeTab.wc
          .executeJavaScript(
            "JSON.stringify({ ua: navigator.userAgent, chromeKeys: window.chrome ? Object.keys(window.chrome) : null, url: location.href })"
          )
          .catch((e) => 'ERR ' + e.message)
        console.log('SIGNIN before:', before)
        const focused = await c.activeTab.wc
          .executeJavaScript(
            "(() => { const i = document.querySelector('input[type=\"email\"], #identifierId'); if (!i) return 'нет поля'; i.focus(); return 'ok' })()"
          )
          .catch((e) => 'ERR ' + e.message)
        console.log('SIGNIN field:', focused)
        const wcTab = c.activeTab.wc
        for (const ch of 'test.testovich.98765') {
          wcTab.sendInputEvent({ type: 'char', keyCode: ch })
          await new Promise((r) => setTimeout(r, 25))
        }
        await new Promise((r) => setTimeout(r, 400))
        wcTab.sendInputEvent({ type: 'keyDown', keyCode: 'Return' })
        wcTab.sendInputEvent({ type: 'keyUp', keyCode: 'Return' })
        console.log('SIGNIN ввёл адрес и нажал Enter')
        await new Promise((r) => setTimeout(r, 9000))
        const after = await c.activeTab.wc
          .executeJavaScript('location.href')
          .catch((e) => 'ERR ' + e.message)
        console.log('SIGNIN after:', after)
      }

      if (flags.includes('--dev-fp') && c) {
        c.navigate('https://accounts.google.com/signin')
        await new Promise((r) => setTimeout(r, 6000))
        const fp = await c.activeTab.wc
          .executeJavaScript(
            `JSON.stringify({
              ua: navigator.userAgent,
              vendor: navigator.vendor,
              plugins: navigator.plugins.length,
              mimes: navigator.mimeTypes.length,
              hasChrome: typeof window.chrome,
              chromeKeys: window.chrome ? Object.keys(window.chrome) : [],
              hasRuntime: !!(window.chrome && window.chrome.runtime),
              langs: navigator.languages,
              cores: navigator.hardwareConcurrency,
              mem: navigator.deviceMemory,
              webdriver: navigator.webdriver,
              brands: navigator.userAgentData && navigator.userAgentData.brands,
              hasUAData: !!navigator.userAgentData,
              platform: navigator.platform
            })`
          )
          .catch((e) => 'ERR ' + e.message)
        console.log('FP', fp)
      }

      if (flags.includes('--dev-google') && c) {
        c.navigate('https://accounts.google.com/signin')
        await new Promise((r) => setTimeout(r, 7000))
        const res = await c.activeTab.wc
          .executeJavaScript(
            "JSON.stringify({ brands: navigator.userAgentData && navigator.userAgentData.brands, platform: navigator.userAgentData && navigator.userAgentData.platform, url: location.href })"
          )
          .catch((e) => 'ERR ' + e.message)
        console.log('GOOGLE', res)
      }

      if (flags.includes('--dev-headers-page') && c) {
        c.navigate('https://httpbin.org/headers')
        await new Promise((r) => setTimeout(r, 6000))
        const body = await c.activeTab.wc
          .executeJavaScript('document.body.innerText')
          .catch((e) => 'ERR ' + e.message)
        try {
          const parsed = JSON.parse(body)
          const h = parsed.headers || {}
          const pick = (k) => Object.keys(h).find((x) => x.toLowerCase() === k)
          for (const key of ['user-agent', 'sec-ch-ua', 'sec-ch-ua-full-version-list', 'sec-ch-ua-mobile', 'sec-ch-ua-platform']) {
            const real = pick(key)
            console.log('HDRP', key, '=', real ? h[real] : '(нет)')
          }
        } catch {
          console.log('HDRP не разобрал:', String(body).slice(0, 160))
        }
        const uaData = await c.activeTab.wc
          .executeJavaScript(
            "JSON.stringify({ brands: navigator.userAgentData && navigator.userAgentData.brands, platform: navigator.userAgentData && navigator.userAgentData.platform })"
          )
          .catch((e) => 'ERR')
        console.log('HDRP userAgentData:', uaData)
      }

      if (flags.includes('--dev-headers')) {
        try {
          const res = await crunchy.ses.fetch('https://httpbin.org/headers', { cache: 'no-store' })
          const text = await res.text()
          const parsed = JSON.parse(text)
          const h = parsed.headers || {}
          const pick = (k) => Object.keys(h).find((x) => x.toLowerCase() === k)
          console.log('HDR status:', res.status)
          for (const key of ['user-agent', 'sec-ch-ua', 'sec-ch-ua-full-version-list', 'sec-ch-ua-mobile', 'sec-ch-ua-platform']) {
            const real = pick(key)
            console.log('HDR', key, '=', real ? h[real] : '(нет)')
          }
        } catch (err) {
          console.log('HDR ошибка:', err.message)
        }
      }

      if (flags.includes('--dev-omni') && c) {
        const items = [
          { kind: 'url', title: 'github.com', subtitle: 'Перейти по адресу', url: 'https://github.com' },
          { kind: 'search', title: 'github', subtitle: 'Поиск в Google', url: 'https://www.google.com/search?q=github' },
          { kind: 'suggest', title: 'github copilot', subtitle: 'Поиск в Google', url: 'https://www.google.com/search?q=github+copilot' },
          { kind: 'history', title: 'GitHub — Where the world builds software', subtitle: 'https://github.com', url: 'https://github.com' }
        ]
        await crunchy.omnibox.show(c, { x: 60, y: 46, width: 720, height: 34 }, items, 'git')
      }

      if (flags.includes('--dev-login') && c) {
        c.navigate('http://127.0.0.1:8123/login.html')
        await new Promise((r) => setTimeout(r, 2200))
        const tab = c.activeTab
        const result = await tab.wc.executeJavaScript(`(() => {
          const u = document.querySelector('input[name=username]');
          const p = document.querySelector('input[name=password]');
          if (!u || !p) return 'no-form';
          u.focus(); u.value = 'persik@test.ru';
          p.focus(); p.value = 'SuperSecret123';
          p.dispatchEvent(new Event('input', { bubbles: true }));
          const form = document.getElementById('f');
          form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
          return 'submitted';
        })()`)
        console.log('DEV_LOGIN', result)

        if (flags.includes('--dev-save')) {
          await new Promise((r) => setTimeout(r, 800))
          const id = [...crunchy.pendingPasswords.keys()][0]
          if (id) {
            const res = crunchy.resolvePassword(id, true)
            console.log('DEV_SAVE', JSON.stringify(res))
          } else {
            console.log('DEV_SAVE no-pending')
          }
        }
      }

      if (flags.includes('--dev-autofill') && c) {
        c.navigate('http://127.0.0.1:8123/login.html')
        await new Promise((r) => setTimeout(r, 2200))
        const tab = c.activeTab
        const result = await tab.wc.executeJavaScript(`(async () => {
          const u = document.querySelector('input[name=username]');
          const p = document.querySelector('input[name=password]');
          if (!u || !p) return 'no-form';
          u.focus();
          await new Promise(r => setTimeout(r, 700));
          return { user: u.value, pass: p.value };
        })()`)
        console.log('DEV_AUTOFILL', JSON.stringify(result))
      }
    } catch (err) {
      console.error('DEV_SETUP_FAIL', err.message)
    }
    setTimeout(capture, delay)
  }, 1400)
}
