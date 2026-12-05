'use strict'

const { Menu, app, shell } = require('electron')

function separator() {
  return { type: 'separator' }
}

/**
 * Пункт меню, который только показывает горячую клавишу.
 * Само нажатие обрабатывает WindowController._onInput — так надёжнее
 * в окне без системной рамки.
 */
function hint(label, accelerator, click) {
  return { label, accelerator, registerAccelerator: false, click }
}

/** Меню-гамбургер: то, что видит пользователь. */
function buildMainMenu(ctx) {
  const c = ctx.controller()
  return Menu.buildFromTemplate([
    { label: 'Новая вкладка', accelerator: 'CmdOrCtrl+T', click: () => ctx.newTab() },
    { label: 'Новое окно', accelerator: 'CmdOrCtrl+N', click: () => ctx.newWindow() },
    separator(),
    { label: 'История', accelerator: 'CmdOrCtrl+H', click: () => ctx.openPage('history') },
    { label: 'Загрузки', accelerator: 'CmdOrCtrl+J', click: () => ctx.openPage('downloads') },
    { label: 'Закладки', click: () => ctx.openPage('bookmarks') },
    { label: 'Расширения', click: () => ctx.openPage('extensions') },
    separator(),
    {
      label: 'Масштаб',
      submenu: [
        { label: 'Увеличить', accelerator: 'CmdOrCtrl+Plus', click: () => c?.activeTab?.zoom(1) },
        { label: 'Уменьшить', accelerator: 'CmdOrCtrl+-', click: () => c?.activeTab?.zoom(-1) },
        { label: 'Сбросить', accelerator: 'CmdOrCtrl+0', click: () => c?.activeTab?.resetZoom() }
      ]
    },
    { label: 'Печать', accelerator: 'CmdOrCtrl+P', click: () => c?.activeTab?.wc.print() },
    { label: 'Найти на странице', accelerator: 'CmdOrCtrl+F', click: () => c?.send('find:open') },
    separator(),
    { label: 'Настройки', click: () => ctx.openPage('settings') },
    { label: 'О браузере', click: () => ctx.openPage('about') },
    separator(),
    { label: 'Выход', accelerator: 'CmdOrCtrl+Q', click: () => app.quit() }
  ])
}

/** Скрытое меню приложения: роли правки + подсказки по горячим клавишам. */
function buildAppMenu(ctx) {
  const c = () => ctx.controller()
  return Menu.buildFromTemplate([
    {
      label: 'Файл',
      submenu: [
        hint('Новая вкладка', 'CmdOrCtrl+T', () => ctx.newTab()),
        hint('Новое окно', 'CmdOrCtrl+N', () => ctx.newWindow()),
        hint('Закрыть вкладку', 'CmdOrCtrl+W', () => {
          const ctl = c()
          if (ctl?.activeId) ctl.closeTab(ctl.activeId)
        }),
        hint('Вернуть закрытую вкладку', 'CmdOrCtrl+Shift+T', () => ctx.reopenClosedTab()),
        separator(),
        { label: 'Печать', accelerator: 'CmdOrCtrl+P', click: () => c()?.activeTab?.wc.print() },
        separator(),
        { label: 'Выход', accelerator: 'CmdOrCtrl+Q', click: () => app.quit() }
      ]
    },
    {
      label: 'Правка',
      submenu: [
        { label: 'Отменить', role: 'undo' },
        { label: 'Повторить', role: 'redo' },
        separator(),
        { label: 'Вырезать', role: 'cut' },
        { label: 'Копировать', role: 'copy' },
        { label: 'Вставить', role: 'paste' },
        { label: 'Выделить всё', role: 'selectAll' },
        separator(),
        hint('Найти на странице', 'CmdOrCtrl+F', () => c()?.send('find:open'))
      ]
    },
    {
      label: 'Вид',
      submenu: [
        hint('Обновить', 'CmdOrCtrl+R', () => c()?.reload()),
        hint('Обновить без кэша', 'CmdOrCtrl+Shift+R', () => c()?.activeTab?.wc.reloadIgnoringCache()),
        separator(),
        hint('Увеличить', 'CmdOrCtrl+Plus', () => c()?.activeTab?.zoom(1)),
        hint('Уменьшить', 'CmdOrCtrl+-', () => c()?.activeTab?.zoom(-1)),
        hint('Сбросить масштаб', 'CmdOrCtrl+0', () => c()?.activeTab?.resetZoom()),
        separator(),
        { label: 'Во весь экран', role: 'togglefullscreen', accelerator: 'F11' },
        hint('Инструменты разработчика', 'CmdOrCtrl+Shift+I', () => {
          const tab = c()?.activeTab
          if (!tab) return
          if (tab.wc.isDevToolsOpened()) tab.wc.closeDevTools()
          else tab.wc.openDevTools({ mode: 'detach' })
        })
      ]
    },
    {
      label: 'Переход',
      submenu: [
        hint('Назад', 'Alt+Left', () => c()?.goBack()),
        hint('Вперёд', 'Alt+Right', () => c()?.goForward()),
        hint('Обновить', 'F5', () => c()?.reload()),
        hint('Домой', 'Alt+Home', () => c()?.navigate('crunchy://newtab')),
        separator(),
        hint('Адресная строка', 'CmdOrCtrl+L', () => {
          const ctl = c()
          ctl?.focusChrome()
          ctl?.send('focus-omnibox')
        }),
        hint('История', 'CmdOrCtrl+H', () => ctx.openPage('history')),
        hint('Загрузки', 'CmdOrCtrl+J', () => ctx.openPage('downloads')),
        hint('Добавить в закладки', 'CmdOrCtrl+D', () => c()?.send('bookmark:add'))
      ]
    },
    {
      label: 'Справка',
      submenu: [
        { label: 'О браузере', click: () => ctx.openPage('about') },
        { label: 'Папка профиля', click: () => shell.openPath(app.getPath('userData')) }
      ]
    }
  ])
}

module.exports = { buildMainMenu, buildAppMenu }
