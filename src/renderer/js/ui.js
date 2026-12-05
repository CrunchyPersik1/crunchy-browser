'use strict'

/* Общие помощники для внутренних страниц */

const UI = {
  toast(text) {
    let node = document.querySelector('.toast')
    if (!node) {
      node = document.createElement('div')
      node.className = 'toast'
      document.body.appendChild(node)
    }
    node.textContent = text
    requestAnimationFrame(() => node.classList.add('show'))
    clearTimeout(this._t)
    this._t = setTimeout(() => node.classList.remove('show'), 2200)
  },

  bytes(n) {
    if (!n || n < 0) return '0 Б'
    const units = ['Б', 'КБ', 'МБ', 'ГБ', 'ТБ']
    let i = 0
    let v = n
    while (v >= 1024 && i < units.length - 1) {
      v /= 1024
      i++
    }
    return `${v < 10 && i > 0 ? v.toFixed(1) : Math.round(v)} ${units[i]}`
  },

  host(url) {
    try {
      return new URL(url).hostname.replace(/^www\./, '')
    } catch {
      return ''
    }
  },

  letter(text) {
    return (text || '?').trim().charAt(0).toUpperCase()
  },

  date(ts) {
    const d = new Date(ts)
    const now = new Date()
    const sameDay = d.toDateString() === now.toDateString()
    const time = d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
    if (sameDay) return time
    const yesterday = new Date(now.getTime() - 86400000)
    if (d.toDateString() === yesterday.toDateString()) return `вчера, ${time}`
    return d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: '2-digit' })
  },

  dayLabel(ts) {
    const d = new Date(ts)
    const now = new Date()
    if (d.toDateString() === now.toDateString()) return 'Сегодня'
    const y = new Date(now.getTime() - 86400000)
    if (d.toDateString() === y.toDateString()) return 'Вчера'
    return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' })
  },

  el(tag, className, html) {
    const node = document.createElement(tag)
    if (className) node.className = className
    if (html !== undefined) node.innerHTML = html
    return node
  },

  esc(text) {
    return String(text || '').replace(/[&<>"']/g, (c) => {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    })
  },

  /** 1 расширение / 2 расширения / 5 расширений */
  plural(n, one, few, many) {
    const n10 = n % 10
    const n100 = n % 100
    if (n10 === 1 && n100 !== 11) return one
    if (n10 >= 2 && n10 <= 4 && (n100 < 10 || n100 >= 20)) return few
    return many
  },

  icon(name) {
    const paths = {
      globe:
        '<circle cx="12" cy="12" r="8"/><path d="M4 12h16"/><path d="M12 4a14 14 0 0 1 0 16 14 14 0 0 1 0-16"/>',
      search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/>',
      clock: '<path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1"/><path d="M3.5 4.5v4.8h4.8"/><path d="M12 8v4.3l3 1.8"/>',
      trash: '<path d="M4 7h16"/><path d="M9 7V5h6v2"/><path d="M6 7l1 13h10l1-13"/>',
      folder: '<path d="M3 7h6l2 2h10v10H3z"/>',
      star: '<path d="M12 4.5l2.3 4.9 5.2.7-3.8 3.7.9 5.3-4.6-2.5-4.6 2.5.9-5.3L4.5 10l5.2-.7z"/>',
      close: '<path d="M6 6l12 12M18 6L6 18"/>',
      plus: '<path d="M12 5v14M5 12h14"/>',
      open: '<path d="M14 4h6v6"/><path d="M20 4l-9 9"/><path d="M18 14v6H4V6h6"/>',
      refresh: '<path d="M20 12a8 8 0 1 1-2.4-5.7"/><path d="M20 4v4.6h-4.6"/>',
      pause: '<path d="M9 5v14M15 5v14"/>',
      play: '<path d="M7 4l13 8-13 8z"/>',
      lock: '<rect x="5" y="10" width="14" height="10" rx="2.5"/><path d="M8.5 10V8a3.5 3.5 0 0 1 7 0v2"/>',
      eye: '<path d="M2.5 12S6 6.5 12 6.5 21.5 12 21.5 12 18 17.5 12 17.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.6"/>',
      ext: '<path d="M9 4h3v3a2 2 0 1 0 4 0V4h3v5h-3a2 2 0 1 0 0 4h3v6H9v-3a2 2 0 1 0-4 0v3H3V9h3a2 2 0 1 0 0-4H3V4z"/>',
      download: '<path d="M12 4v10"/><path d="M8 11l4 4 4-4"/><path d="M5 19.5h14"/>'
    }
    return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${paths[name] || paths.globe}</svg>`
  }
}

window.UI = UI
