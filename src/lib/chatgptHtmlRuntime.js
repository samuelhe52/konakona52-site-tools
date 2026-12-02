/* global createZip */
const MAX_WIDTH = 780
const MAX_HEIGHT = 1800
const MAX_BYTES = 12 * 1024 * 1024
const GALLERY = 'visualizations/index.html'
const SLIDERS = 'input.dil-slider[type="range"][data-dil-state]'
const encoder = new TextEncoder()
const data = JSON.parse(document.getElementById('export-data').textContent)
const status = document.getElementById('export-status')
const files = new Map(data.files)
const figures = data.figures.map(figure => {
  const section = document.getElementById(figure.id)
  if (!/^message-[1-9]\d*-figure-[1-9]\d*$/.test(figure.id) || !section?.matches('section')) {
    throw new Error('Invalid export figure.')
  }
  const body = section.querySelector(':scope > div[data-export-figure-body]')
  const button = section.querySelector(':scope > button[type="button"][data-export-png]')
  if (!body || !button) throw new Error('Incomplete export figure.')
  return { ...figure, body, button }
})
const bundleButtons = document.querySelectorAll('button[data-export-bundle="visualizations"], button[data-export-bundle="markdown"]')
const buttons = [...bundleButtons, ...figures.map(figure => figure.button)].filter(button => !button.disabled)
const themeControl = document.getElementById('export-theme')
let busy = false

function download(blob, filename) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.append(anchor)
  try {
    anchor.click()
  } finally {
    anchor.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1_000)
  }
}

function sizeCanvas(canvas, width, height) {
  if (!(width > 0 && height > 0 && Number.isFinite(width) && Number.isFinite(height))) {
    throw new Error('The figure has no rasterizable size.')
  }
  const scale = Math.min(1, MAX_WIDTH / width, MAX_HEIGHT / height)
  canvas.width = Math.max(1, Math.floor(width * scale))
  canvas.height = Math.max(1, Math.floor(height * scale))
  return scale
}

function paintSliders(doc, body) {
  // html2canvas does not paint native range controls. Keep their layout and show the live value.
  for (const input of body.querySelectorAll(SLIDERS)) {
    const frame = doc.createElement('span')
    const bar = doc.createElement('span')
    const fill = doc.createElement('span')
    const min = Number(input.min)
    const fraction = (input.valueAsNumber - min) / (Number(input.max) - min)
    frame.style.cssText = `display:inline-flex;align-items:center;width:100%;height:${input.getBoundingClientRect().height}px`
    bar.className = 'dil-track'
    bar.style.cssText = 'width:100%;margin:0'
    fill.className = 'dil-track-fill'
    fill.style.cssText = `display:block;width:${fraction * 100}%`
    bar.append(fill)
    frame.append(bar)
    input.replaceWith(frame)
  }
}

function applySvgPaints(root, palette) {
  for (const paint of ['fill', 'stroke', 'stop-color']) {
    const marker = `data-dil-${paint}`
    for (const element of root.querySelectorAll(`[${marker}]`)) {
      const color = palette.getPropertyValue(`--dil-paint-${element.getAttribute(marker)}`).trim()
      if (color) element.setAttribute(paint, color)
    }
  }
}

function themedSvg(source, palette) {
  const svg = new DOMParser().parseFromString(source, 'image/svg+xml').documentElement
  if (svg.namespaceURI !== 'http://www.w3.org/2000/svg') throw new Error('The vector preview is invalid.')
  svg.setAttribute('color', palette.getPropertyValue('--ink'))
  svg.querySelector('.dil-svg-paper')?.setAttribute('fill', palette.getPropertyValue('--surface'))
  const captionColor = palette.getPropertyValue('--muted')
  for (const caption of svg.querySelectorAll('.dil-svg-caption')) caption.setAttribute('fill', captionColor)
  applySvgPaints(svg, palette)
  return svg
}

async function drawSvg(canvas, svg) {
  svg.setAttribute('width', canvas.width)
  svg.setAttribute('height', canvas.height)
  const source = new XMLSerializer().serializeToString(svg)
  const url = URL.createObjectURL(new Blob([source], { type: 'image/svg+xml' }))
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    canvas.getContext('2d').drawImage(image, 0, 0)
  } finally {
    URL.revokeObjectURL(url)
  }
}

async function pngFor(figure) {
  const { body, kind, previewPath } = figure
  const palette = getComputedStyle(document.documentElement)
  const canvas = document.createElement('canvas')
  try {
    if (kind === 'svg') {
      const svg = themedSvg(files.get(previewPath), palette)
      sizeCanvas(canvas, Number(svg.getAttribute('width')), Number(svg.getAttribute('height')))
      await drawSvg(canvas, svg)
    } else {
      const options = {
        canvas, backgroundColor: null, logging: false,
        onclone(doc, clone) {
          const width = Math.max(Math.ceil(clone.getBoundingClientRect().width), clone.scrollWidth)
          clone.style.width = `${width}px`
          clone.style.overflow = 'visible'
          paintSliders(doc, clone)
          // html2canvas serializes inline SVGs without the page's stylesheets.
          for (const vector of clone.querySelectorAll('svg.dil-vector')) vector.setAttribute('color', palette.getPropertyValue('--ink'))
          applySvgPaints(clone, palette)
          // html2canvas reads these options after onclone resolves.
          options.width = Math.max(width, clone.scrollWidth)
          options.height = Math.max(Math.ceil(clone.getBoundingClientRect().height), clone.scrollHeight)
          options.scale = sizeCanvas(canvas, options.width, options.height)
        },
      }
      await window.html2canvas(body, options)
    }
    return await new Promise((resolve, reject) => {
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('PNG encoding failed.')), 'image/png')
    })
  } finally {
    canvas.width = canvas.height = 0
  }
}

function escapeText(text) {
  return text.replace(/[&<>]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[char])
}

function gallery() {
  const styles = document.querySelector('style#figure-styles').textContent
  const script = document.querySelector('script#figure-controls').textContent
  const themeStyles = document.getElementById('export-theme-styles').textContent
  const themeScript = document.getElementById('export-theme-script').textContent
  const preference = document.documentElement.dataset.theme
  const theme = preference === 'light' || preference === 'dark' ? ` data-theme="${preference}"` : ''
  const picker = themeControl.closest('label').outerHTML
  const sections = figures.map(({ id, title, body }) => {
    const copy = body.cloneNode(true)
    for (const slider of copy.querySelectorAll(SLIDERS)) slider.setAttribute('value', slider.value)
    return `<section id="${id}"><h2>${escapeText(title)}</h2>${copy.innerHTML}</section>`
  }).join('')
  return `<!doctype html><html lang="en"${theme}><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-exported-figures'; base-uri 'none'; form-action 'none'"><script nonce="exported-figures">${themeScript}</${'script'}><title>Conversation visualizations</title><style>${styles}
${themeStyles}
main{max-width:810px;margin:auto;padding:24px 16px}header{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap}h1{font-size:1.55rem}section{margin:30px 0;scroll-margin-top:12px}h2{font-size:1.05rem}</style><main><header><h1>Conversation visualizations</h1>${picker}</header>${sections}</main><script nonce="exported-figures">${script}</${'script'}></html>`
}

function removePreview(markdown, figure, html) {
  const title = figure.title.replace(/[\\[\]<>`*_~]/g, '\\$&')
  const galleryLink = `[Open figure in offline gallery](${html})`
  return markdown.replace(`![${title}](${figure.previewPath})\n\n${galleryLink}`, galleryLink)
}

async function downloadBundle(kind) {
  const entries = figures.length ? [{ name: GALLERY, data: encoder.encode(gallery()) }] : []
  const palette = getComputedStyle(document.documentElement)
  const serializer = new XMLSerializer()
  for (const [name, source] of files) {
    const text = name.endsWith('.svg') ? serializer.serializeToString(themedSvg(source, palette)) : source
    entries.push({ name, data: encoder.encode(text) })
  }
  // The visualization budget covers the gallery and its assets, not the conversation text.
  let remaining = MAX_BYTES - entries.reduce((bytes, entry) => bytes + entry.data.byteLength, 0)
  let markdown = data.markdown
  let missing = 0
  const omissions = [...data.omissions]
  const included = []
  for (const [index, figure] of figures.entries()) {
    const { id, message, title, kind: format, previewPath, charts, vectors } = figure
    const html = `${GALLERY}#${id}`
    let preview = null
    if (format === 'svg') {
      if (files.has(previewPath)) preview = previewPath
    } else if (remaining > 0) {
      status.textContent = `Rendering figure ${index + 1} of ${figures.length}…`
      try {
        const png = await pngFor(figure)
        if (png.size <= remaining) {
          entries.push({ name: previewPath, data: new Uint8Array(await png.arrayBuffer()) })
          remaining -= png.size
          preview = previewPath
        }
      } catch {
        // A failed preview never prevents exporting the live figure and its editable assets.
      }
    }
    if (!preview) {
      missing += 1
      omissions.push({ message, reason: `${title}: preview unavailable; the HTML figure is included.` })
      if (kind === 'markdown') markdown = removePreview(markdown, figure, html)
    }
    included.push({ message, title, kind: format, preview, html, charts, vectors })
  }
  if (figures.length || omissions.length) {
    entries.push({ name: 'visualizations/manifest.json', data: encoder.encode(JSON.stringify({ figures: included, omissions }, null, 2)) })
  }
  if (kind === 'markdown') entries.push({ name: 'conversation.md', data: encoder.encode(markdown) })
  status.textContent = 'Packing ZIP…'
  download(new Blob([createZip(entries)], { type: 'application/zip' }), `${data.filename}-${kind}.zip`)
  return missing
    ? `ZIP download started. ${missing} ${missing === 1 ? 'preview is' : 'previews are'} unavailable; the gallery includes all figures.`
    : 'ZIP download started.'
}

async function runJob(progress, failure, work) {
  if (busy) return
  busy = true
  for (const button of buttons) button.disabled = true
  themeControl.disabled = true
  for (const { body } of figures) body.inert = true
  status.textContent = progress
  try {
    status.textContent = await work()
  } catch {
    status.textContent = failure
  } finally {
    for (const { body } of figures) body.inert = false
    for (const button of buttons) button.disabled = false
    themeControl.disabled = false
    busy = false
  }
}

for (const figure of figures) {
  figure.button.addEventListener('click', () => runJob('Preparing PNG…', `Could not create a PNG for ${figure.title}.`, async () => {
    const png = await pngFor(figure)
    if (png.size > MAX_BYTES) throw new Error('PNG exceeds the size limit.')
    download(png, `${data.filename}-${figure.id}.png`)
    return 'PNG download started.'
  }))
}
for (const button of bundleButtons) {
  button.addEventListener('click', () => runJob('Preparing ZIP…', 'Could not create the ZIP archive.', () => downloadBundle(button.dataset.exportBundle)))
}
