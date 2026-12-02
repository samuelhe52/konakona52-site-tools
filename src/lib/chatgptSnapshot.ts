import init, { Renderer } from '@takumi-rs/wasm'
import wasmUrl from '@takumi-rs/wasm/takumi_wasm_bg.wasm?url'
import fontUrl from '@expo-google-fonts/noto-sans-sc/400Regular/NotoSansSC_400Regular.ttf?url'
import { FIGURE_CSS } from './chatgptFigure'

export type FigureSnapshots = {
  render: (snapshot: string) => Promise<Uint8Array>
  close: () => void
}

export type LoadSnapshotAsset = (url: string) => Promise<ArrayBuffer | Uint8Array<ArrayBuffer>>

const WIDTH = 780
const MAX_HEIGHT = 1800
let resources: Promise<ArrayBuffer | Uint8Array<ArrayBuffer>> | undefined

/** Only app-owned assets are loaded; the input is our generated figure markup. */
export async function createFigureSnapshots(load: LoadSnapshotAsset): Promise<FigureSnapshots> {
  resources ??= Promise.all([
    load(wasmUrl).then(module => init({ module_or_path: module })),
    load(fontUrl),
  ]).then(([, font]) => font).catch((error: unknown) => {
    resources = undefined
    throw error
  })
  const font = await resources
  const renderer = new Renderer()
  try {
    await renderer.registerFont({ name: 'Figure Sans', data: font })
  } catch (error) {
    renderer.free()
    throw error
  }
  const options = {
    width: WIDTH,
    css: [FIGURE_CSS, '.figure { font-family: "Figure Sans", sans-serif; }'],
  }
  return {
    async render(snapshot) {
      const source = `<div class="figure">${snapshot}</div>`
      const { height } = await renderer.measure(source, options)
      if (!(height > 0 && height <= MAX_HEIGHT)) throw new Error('Figure is too tall to rasterize.')
      return renderer.render(source, options)
    },
    close: () => renderer.free(),
  }
}
