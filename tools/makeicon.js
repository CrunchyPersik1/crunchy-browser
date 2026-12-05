const sharp = require('sharp')
const fs = require('node:fs')
const path = require('node:path')

const sizes = [16, 24, 32, 48, 64, 128, 256]
const src = path.join('build', 'icon.svg')
const outDir = path.join('build', 'icons')
fs.mkdirSync(outDir, { recursive: true })

async function main() {
  const files = []
  for (const size of sizes) {
    const file = path.join(outDir, `icon-${size}.png`)
    await sharp(src).resize(size, size).png().toFile(file)
    files.push(file)
  }
  const pngToIco = (await import('png-to-ico')).default
  const buf = await pngToIco(files)
  fs.writeFileSync(path.join('build', 'icon.ico'), buf)
  console.log('icon.ico', buf.length, 'bytes')
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
