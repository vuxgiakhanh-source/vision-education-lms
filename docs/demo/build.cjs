// Run from the repository root after npm --prefix frontend ci.
const fs = require('node:fs')
const path = require('node:path')
const frontend = require('node:module').createRequire(path.resolve(__dirname, '../../frontend/package.json'))
const { compile } = frontend('tailwindcss')
const file = path.join(__dirname, 'index.html')

async function build() {
  const logo = (await frontend('sharp')(frontend.resolve('./src/assets/images/logo.webp'))
    .resize(150).webp({ quality: 92 }).toBuffer()).toString('base64')
  const html = fs.readFileSync(file, 'utf8')
    .replace(/<img src="[^"]+"/, '<img src="data:image/webp;base64,' + logo + '"')
  const source = fs.readFileSync(frontend.resolve('tailwindcss/index.css'), 'utf8')
  const compiler = await compile(source)
  const classes = [...html.matchAll(/class="([^"]+)"/g)].flatMap(m => m[1].split(/\s+/))
  const css = compiler.build(classes)
  const marker = /<style id="tailwind">[\s\S]*?<\/style>/
  if (!marker.test(html)) throw new Error('Missing Tailwind output block')
  fs.writeFileSync(file, html.replace(marker, () => '<style id="tailwind">\n' + css + '</style>'))
}

build().catch(error => {
  console.error(error)
  process.exitCode = 1
})
