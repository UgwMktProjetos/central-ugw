// Gera public/icon-192.png e public/icon-512.png sem dependências (node scripts/make-icons.mjs)
import { writeFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'

const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0 })
const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
const chunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td))
  return Buffer.concat([len, td, c])
}

function icon(S) {
  const u = S / 64
  const px = Buffer.alloc(S * (S * 4 + 1))
  const inRR = (x, y, x0, y0, w, h, r) => {
    const cx = Math.min(Math.max(x, x0 + r), x0 + w - r), cy = Math.min(Math.max(y, y0 + r), y0 + h - r)
    return x >= x0 && x <= x0 + w && y >= y0 && y <= y0 + h && (x - cx) ** 2 + (y - cy) ** 2 <= r * r
  }
  for (let y = 0; y < S; y++) {
    px[y * (S * 4 + 1)] = 0
    for (let x = 0; x < S; x++) {
      const X = x / u, Y = y / u
      let c = [15, 23, 42]
      // chip verde (com canto cortado)
      if (inRR(X, Y, 18, 12, 26, 42, 4) && !(X + (20 - Y) > 44 + 0 && Y < 20 && X > 36)) c = [16, 185, 129]
      if (inRR(X, Y, 24, 26, 16, 16, 2)) c = [15, 23, 42]
      if (inRR(X, Y, 28, 30, 8, 8, 1)) c = [251, 191, 36]
      const d = Math.hypot(X - 47, Y - 47)
      if (d <= 10.5) c = [15, 23, 42]
      if (d <= 9) c = [239, 68, 68]
      if (d <= 9 && Math.abs(X - 47) < 1.3 && ((Y > 41.5 && Y < 48.5) || (Y > 50 && Y < 52.5))) c = [255, 255, 255]
      const o = y * (S * 4 + 1) + 1 + x * 4
      px[o] = c[0]; px[o + 1] = c[1]; px[o + 2] = c[2]; px[o + 3] = 255
    }
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(S, 0); ihdr.writeUInt32BE(S, 4); ihdr[8] = 8; ihdr[9] = 6
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(px)), chunk('IEND', Buffer.alloc(0))])
}

writeFileSync('public/icon-192.png', icon(192))
writeFileSync('public/icon-512.png', icon(512))
console.log('ícones gerados')
