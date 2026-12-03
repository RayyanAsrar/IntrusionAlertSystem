import { fitWithin } from './recognition.js'

const MAX_SIDE = 1600 // plenty for a model that shrinks to 480 px, and keeps the upload well under the server's 2 MB

// Any picture the browser can open -> a modest JPEG. Phone photos are several MB and carry a rotation flag; redrawing
// applies the rotation, so what is analysed is exactly what is shown and the boxes line up.
export async function toJpeg(file) {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  const { width, height } = fitWithin(bitmap.width, bitmap.height, MAX_SIDE)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#fff' // JPEG has no transparency
  ctx.fillRect(0, 0, width, height)
  ctx.drawImage(bitmap, 0, 0, width, height)
  bitmap.close()
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('could not convert the image'))), 'image/jpeg', 0.92))
}
