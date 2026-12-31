/** The diagram as an SVG or PNG file. */
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import type { Doc } from './model'
import type { Theme } from './render'
import { Drawing, frame } from './ui/Drawing'

export function toSvg(doc: Doc, theme: Theme): { svg: string; width: number; height: number } {
  const { width, height } = frame(doc, true)
  const host = document.createElement('div')
  const root = createRoot(host)
  flushSync(() => root.render(<Drawing doc={doc} theme={theme} titled />))
  const svg = new XMLSerializer().serializeToString(host.firstChild!)
  root.unmount()
  return { svg, width, height }
}

export async function toPng(doc: Doc, theme: Theme): Promise<Blob> {
  const { svg, width, height } = toSvg(doc, theme)
  const image = new Image()
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  await image.decode()
  // Twice the size for sharp text, within what a canvas can hold.
  const scale = Math.min(2, 8000 / Math.max(width, height), Math.sqrt(32e6 / (width * height)))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)
  canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
  return new Promise((resolve, reject) => canvas.toBlob(b => (b ? resolve(b) : reject(new Error('The picture could not be made.'))), 'image/png'))
}
