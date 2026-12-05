'use strict'

const { safeStorage } = require('electron')

/** Шифрование мелких секретов (пароль прокси) ключом Windows. */
function encryptSecret(value) {
  if (!value) return ''
  try {
    if (safeStorage.isEncryptionAvailable()) {
      return 'enc:' + safeStorage.encryptString(String(value)).toString('base64')
    }
  } catch {}
  return 'raw:' + Buffer.from(String(value), 'utf8').toString('base64')
}

function decryptSecret(stored) {
  if (!stored) return ''
  try {
    if (stored.startsWith('enc:')) {
      return safeStorage.decryptString(Buffer.from(stored.slice(4), 'base64'))
    }
    if (stored.startsWith('raw:')) {
      return Buffer.from(stored.slice(4), 'base64').toString('utf8')
    }
  } catch {}
  return ''
}

module.exports = { encryptSecret, decryptSecret }
