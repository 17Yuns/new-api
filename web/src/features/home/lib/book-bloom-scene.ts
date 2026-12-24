/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
// @ts-nocheck
/* oxlint-disable */
// Exact Book-in-Bloom canvas artwork engine preserved from the approved visual specification.
export interface BloomScene {
  render: (elapsedSeconds: number) => void
  grain: Generator<void, void, unknown>
}

export function createBloom(art, createCanvas, Path2D) {
  let ctx
  const output = art.getContext('2d')
  const width = 738,
    height = 667
  let idx = 62817
  const rnd = () =>
    (idx = (Math.imul(1664525, idx) + 1013904223) >>> 0) / 4294967296
  const pi = Math.PI
  const black = '#262620',
    clay = '#d97757',
    sand = '#faf9f5',
    pearl = '#fffdf5',
    jade = '#adbfad',
    blue = '#cbcadb',
    mulch = '#b5583c'
  const fill = (color, path) => {
    ctx.fillStyle = color
    ctx.fill(typeof path === 'string' ? new Path2D(path) : path)
  }
  function stroke(color, lw, path) {
    ctx.strokeStyle = color
    ctx.lineWidth = lw
    ctx.stroke(typeof path === 'string' ? new Path2D(path) : path)
  }
  function ellipse(color, x, y, rx, ry, ang = 0) {
    ctx.beginPath()
    ctx.ellipse(x, y, rx, ry, ang, 0, pi * 2)
    ctx.fillStyle = color
    ctx.fill()
  }
  function turn(x, y, angle, size = 1) {
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(angle)
    ctx.scale(size, size)
  }
  function done() {
    ctx.restore()
  }
  function taper(color, move, n = 1, over = 0.24) {
    stroke(color, n, move)
    ctx.save()
    ctx.translate(rnd() * 1.6 - 1, rnd() - 0.6)
    ctx.globalAlpha = over
    stroke(color, n + 1.4, move)
    ctx.restore()
  }
  function flecks(color, path, bounds, count) {
    ctx.save()
    ctx.clip(typeof path === 'string' ? new Path2D(path) : path)
    const [x, y, w, h] = bounds
    for (let i = 0; i < count; i++) {
      ctx.globalAlpha = rnd() * 0.48
      ellipse(
        color,
        x + rnd() * w,
        y + rnd() * h,
        0.1 + rnd() ** 2 * 1.85,
        rnd() * 0.93 + 0.12,
        rnd() * 4
      )
    }
    ctx.restore()
  }
  function leaf(x, y, ang, size, tone, cut = false) {
    turn(x, y, ang, size)
    const body =
      'M0 0C-24 -20 -24 -50 -16 -76Q-11 -98 -2 -121C0 -104 23 -87 23 -58Q26 -24 0 0Z'
    fill(tone, body)
    flecks(sand, body, [-26, -120, 52, 120], 180)
    if (cut) {
      const light = tone === black ? '#e6e6d9' : black
      taper(light, 'M0 -2 Q7 -55 -2 -110', 1.6)
      for (let j = 0; j < 5; j++) {
        const yy = -21 - j * 13
        taper(light, 'M3 ' + yy + 'q-11 -7 -16 -20', 0.85)
        taper(light, 'M3 ' + (yy - 6) + 'q9 -8 15 -17', 1)
      }
    }
    done()
  }
  function four(x, y, s, t = 0, tone = black) {
    turn(x, y, t, s)
    fill(tone, 'M-2 -23Q-1 -3 16 -1Q1 2 3 22Q0 3 -16 3Q-2 0 -2 -23')
    done()
  }
  function ring(color, x, y, w, h, t = 0, size = 1) {
    turn(x, y, t, size)
    const a = new Path2D()
    for (let k = 0; k < 68; k++) {
      const theta = (2 * pi * k) / 68
      const u = w * (1 + rnd() * 0.055),
        v = h * (1 + rnd() * 0.03)
      a.lineTo(u * Math.cos(theta), v * Math.sin(theta))
    }
    a.closePath()
    fill(color, a)
    done()
  }
  function lineBlossom(x, y, size, ang, shade) {
    turn(x, y, ang, size)
    for (let i = 0; i < 6; i++) {
      turn(0, 0, i * 1.047 + 0.11 * rnd(), 0.7 + rnd() * 0.34)
      fill(
        shade,
        'M0 4C-11 -9 -36 -27 -21 -44Q-5 -58 10 -45Q26 -35 16 -19 Q10 -10 0 4Z'
      )
      done()
    }
    ellipse(black, 0, 0, 9, 10, 0.11)
    for (let i = 0; i < 14; i++)
      ellipse(sand, rnd() * 12 - 6, rnd() * 11 - 5, 0.55, 0.9)
    done()
  }
  function hatch(x, y, len, ang, amount, col) {
    turn(x, y, ang)
    for (let i = 0; i < amount; i++) {
      const x0 = rnd() * len,
        y0 = rnd() * 6
      stroke(
        col,
        0.4 + rnd(),
        'M' + x0 + ' ' + y0 + 'l' + (8 + rnd() * 15) + ' ' + (rnd() * 2 - 1)
      )
    }
    done()
  }
  const sheets = []
  function cutout(left, top, w, h, draw, scale = 2, texture = true) {
    const image = createCanvas(Math.round(w * scale), Math.round(h * scale))
    ctx = image.getContext('2d', { willReadFrequently: true })
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.setTransform(scale, 0, 0, scale, -left * scale, -top * scale)
    draw()
    if (texture) sheets.push(ctx)
    return { image, left, top, w, h }
  }
  function* paperGrain() {
    const random = new Int8Array(32768 * 4)
    let seed = 62817
    const next = () =>
      (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
    for (let i = 0; i < random.length; i += 4) {
      random[i] = Math.round((next() + next() - 1) * 2)
      random[i + 1] = Math.round((next() + next() - 1) * 2)
      random[i + 2] = Math.round(
        (next() + next() + next() - 1.5) * 14 +
          (next() < 0.016 ? (next() - 0.1) * 120 : 0)
      )
      random[i + 3] = next() < 0.014 ? 1 : 0
      if ((i & 16383) === 0) yield
    }
    for (const surface of sheets) {
      const { width: w, height: h } = surface.canvas
      const paper = surface.getImageData(0, 0, w, h),
        d = paper.data
      const source = d.slice()
      for (let y = 2; y < h - 2; y++) {
        const shift = (y * 5351) & 131068
        for (let x = 2; x < w - 2; x++) {
          const k = 4 * (y * w + x),
            n = (shift + 4 * x) & 131068
          const q = k + 4 * (random[n] + random[n + 1] * w)
          const at = 0.3 * source[k + 3],
            near = 0.7 * source[q + 3],
            a = at + near
          if (!a) continue
          for (let c = 0; c < 3; c++)
            d[k + c] =
              (source[k + c] * at + source[q + c] * near) / a + random[n + 2]
          d[k + 3] = random[n + 3] ? 0.38 * a : a
        }
        if (y % 16 === 0) yield
      }
      surface.putImageData(paper, 0, 0)
      yield
    }
    sheets.length = 0
  }
  const base = cutout(18, 370, 701, 266, () => {
    const shadow =
      'M74 547 Q178 539 285 552 Q456 548 642 552 L706 564 Q630 579 467 580 L393 616 Q319 608 275 590 Q175 582 71 561Z'
    ctx.save()
    ctx.clip(new Path2D(shadow))
    for (let i = 0; i < 335; i++) {
      const x = rnd() * 680,
        y = 540 + rnd() * 80
      ctx.globalAlpha = rnd() * 0.44 + 0.1
      stroke(
        '#878875',
        0.3 + 0.8 * rnd(),
        'M' +
          x +
          ' ' +
          y +
          'q21 -1 ' +
          (15 + rnd() * 91) +
          ' ' +
          (-1 - rnd() * 3)
      )
    }
    ctx.restore()
    const ledger =
      'M48 511 Q160 459 258 453Q304 449 353 485C398 454 495 449 628 467L698 546Q577 538 479 561Q400 579 388 602L343 600C256 553 146 571 55 565L42 553Z'
    fill(black, ledger)
    const lstack =
      'M47 547L126 441C193 434 303 433 363 510L357 592C265 544 113 570 49 555Z'
    const rstack =
      'M368 510C424 458 542 430 605 449L687 536Q486 518 379 587L360 593Z'
    fill('#e6e2d5', lstack)
    fill('#e9e6da', rstack)
    taper(black, lstack, 2.5)
    taper(black, rstack, 2.4)
    for (let i = 0; i < 6; i++) {
      let y = 553 - i * 4.6
      taper(
        black,
        'M' +
          (54 + 2 * i) +
          ' ' +
          y +
          ' C170 ' +
          (y + 4) +
          ' ' +
          (286 + i) +
          ' ' +
          (y - 6) +
          ' 356 ' +
          (y + 36 + i),
        0.65 + rnd() * 1.3
      )
      taper(
        black,
        'M372 ' +
          (y + 34) +
          ' Q474 ' +
          (y - 34) +
          ' ' +
          (675 - i * 4) +
          ' ' +
          (y - 21),
        0.7 + rnd() * 1.45
      )
    }
    const lpage =
      'M60 531L127 398Q230 389 272 405Q332 428 359 473L360 576Q303 514 213 518Q140 518 60 531Z'
    const rpage =
      'M359 473Q434 398 513 404Q559 406 596 413L676 516Q501 491 365 577L360 576Z'
    fill(pearl, lpage)
    fill(pearl, rpage)
    taper(black, lpage, 3)
    taper(black, rpage, 2.9)
    fill('#e2dbca', 'M294 431L358 488L362 575Q336 532 307 510L283 449Z')
    for (let i = 0; i < 13; i++) {
      const p = 420 + i * 6.7,
        d = 100 - i * 2.7
      taper(
        '#7b786b',
        'M' +
          (153 - i * 3) +
          ' ' +
          p +
          ' q' +
          d * 0.56 +
          ' ' +
          (-5 + rnd() * 2) +
          ' ' +
          d +
          ' ' +
          (-4 + rnd() * 6),
        0.7 + rnd()
      )
    }
    for (let i = 0; i < 10; i++) {
      const p = 433 + i * 6.1
      taper(
        '#777668',
        'M' +
          (495 + i * 2.7) +
          ' ' +
          p +
          ' q41 -5 ' +
          (50 + rnd() * 39) +
          ' -1',
        0.9 + rnd()
      )
    }
    hatch(90, 571, 46, -0.04, 12, black)
    hatch(537, 565, 91, -0.12, 8, black)
  })
  const ribbon = cutout(191, 532, 100, 98, () => {
    const bookmark = 'M237 542Q258 540 279 544L247 618L231 600L206 614L235 542Z'
    fill(clay, bookmark)
    taper(mulch, 'M275 546L246 616', 1.5)
  })
  const pages = cutout(142, 322, 448, 272, () => {
    const pageTwo = 'M358 572Q305 508 162 491Q194 449 206 370Q300 366 355 457Z'
    const pageThree =
      'M361 575Q405 504 571 483Q528 430 516 375Q418 388 358 461Z'
    fill(sand, pageTwo)
    fill(sand, pageThree)
    taper(black, pageTwo, 2.4)
    taper(black, pageThree, 2.6)
    for (let i = 0; i < 11; i++) {
      const step = i * 5.3
      taper(
        black,
        'M' +
          (206 - step * 0.33) +
          ' ' +
          (422 + step) +
          ' Q296 ' +
          (431 + step) +
          ' 345 ' +
          (506 + step),
        0.8 + rnd() * 0.85
      )
      taper(
        black,
        'M' +
          (368 + i * 0.15) +
          ' ' +
          (504 + step) +
          ' Q424 ' +
          (437 + step) +
          ' ' +
          (519 + step * 0.48) +
          ' ' +
          (409 + step),
        0.95 + rnd() * 0.65
      )
    }
    fill('#e8e4d8', 'M357 556Q314 457 232 435L257 344Q315 369 361 463Z')
    fill('#fcfbf7', 'M359 553Q415 445 495 434L464 338Q391 383 361 460Z')
    taper(black, 'M357 556Q314 457 232 435L257 344Q315 369 361 463Z', 2.7)
    taper(black, 'M359 553Q415 445 495 434L464 338Q391 383 361 460Z', 2.2)
    taper(black, 'M360 578Q350 521 358 456', 3.2)
  })
  const leaves = []
  function sprout(x, y, angle, size, color, veins = false) {
    const tile = cutout(
      -33,
      -129,
      65,
      143,
      () => leaf(0, 0, 0, 1, color, veins),
      2.5
    )
    leaves.push({ x, y, angle, size, tile })
  }
  sprout(352, 450, -0.45, 1.34, black, true)
  sprout(362, 483, 0.72, 1.08, black)
  sprout(297, 402, -1.59, 0.96, black)
  sprout(249, 378, -1.77, 1.12, jade, true)
  sprout(210, 335, -1.04, 0.84, black)
  sprout(266, 381, -0.37, 1.08, blue, false)
  sprout(218, 348, 0.09, 0.64, black)
  sprout(399, 411, 0.28, 0.98, jade, true)
  sprout(419, 393, 0.99, 0.89, black, true)
  sprout(463, 358, 0.05, 0.8, black)
  sprout(501, 325, 1.21, 0.76, jade, false)
  sprout(531, 272, -0.42, 0.77, black, true)
  sprout(542, 249, 0.58, 0.8, black)
  sprout(542, 220, 0.22, 0.57, black)
  sprout(533, 169, -0.39, 0.63, jade)
  sprout(538, 182, 0.35, 0.49, black)
  sprout(314, 294, -1.05, 0.59, black)
  sprout(342, 328, -0.12, 0.57, black)
  sprout(289, 248, 0.07, 0.32, black)
  sprout(267, 222, -1.35, 0.58, jade)
  sprout(254, 200, 0.6, 0.52, jade)
  sprout(245, 172, -0.9, 0.46, black)
  sprout(241, 149, -0.45, 0.52, black)
  sprout(403, 319, -0.25, 0.62, black)
  sprout(421, 284, 0.94, 0.61, blue)
  sprout(449, 414, 1.75, 1.13, black, true)
  sprout(524, 393, 1.32, 0.7, black)
  sprout(559, 368, 1.69, 0.74, black)
  sprout(577, 352, 1.22, 0.57, jade)
  sprout(595, 324, 0.72, 0.64, black)
  sprout(599, 303, -0.58, 0.58, black)
  sprout(154, 390, -1.71, 0.84, black)
  sprout(123, 375, -1.05, 0.49, jade)
  sprout(133, 386, 0.05, 0.52, black)
  sprout(111, 360, -0.23, 0.56, black)
  const violet = cutout(
    -31,
    -58,
    60,
    67,
    () =>
      fill(
        '#bdbdd7',
        'M0 4C-11 -9 -36 -27 -21 -44Q-5 -58 10 -45Q26 -35 16 -19 Q10 -10 0 4Z'
      ),
    3
  )
  const seed = cutout(
    -14,
    -14,
    28,
    28,
    () => {
      ellipse(black, 0, 0, 9, 10, 0.11)
      for (let i = 0; i < 14; i++)
        ellipse(sand, rnd() * 12 - 6, rnd() * 11 - 5, 0.55, 0.9)
    },
    3
  )
  const inside =
    'M-55 -73C-51 -113 -27 -122 -10 -159C2 -150 10 -132 24 -122Q46 -110 55 -66L8 -29Z'
  const left =
    'M3 1C-38 0 -68 -23 -76 -67C-80 -85 -75 -112 -86 -140C-60 -133 -31 -114 -16 -105C18 -83 33 -54 18 -8L13 -2Z'
  const right =
    'M-21 -3C-20 -34 -6 -71 21 -93Q40 -110 54 -114Q68 -121 78 -137C74 -110 84 -83 76 -58C67 -19 38 1 4 1Q-11 1 -21 -3Z'
  const bud = cutout(-63, -166, 128, 145, () => {
    fill('#be5536', inside)
    fill('#e69572', 'M-46 -79Q-40 -110 -11 -149Q-10 -116 -2 -94L-5 -58Z')
    fill('#9a432c', 'M-15 -78Q8 -91 10 -133Q39 -96 43 -79L-6 -35Z')
    flecks(pearl, inside, [-55, -159, 110, 140], 350)
  })
  const leftPetal = cutout(-93, -149, 130, 158, () => {
    fill(clay, left)
    fill('#e88b68', 'M-84 -137Q-38 -113 -12 -52Q-48 -110 -78 -117Z')
    fill('#bf5538', 'M-64 -97Q-65 -17 3 0Q-22 -4 -32 -13Q-62 -28 -64 -97Z')
    fill('#ad4f35', 'M-26 -6Q-30 -49 -46 -71Q-29 -61 -16 -33L-18 -3Z')
    flecks(sand, left, [-86, -140, 117, 145], 630)
    flecks(mulch, left, [-82, -140, 100, 140], 310)
    taper('#fcbd94', 'M-69 -112Q-60 -109 -51 -97M-47 -92L-42 -85', 2.1, 0.25)
  })
  const rightPetal = cutout(-31, -145, 121, 157, () => {
    fill('#d9704e', right)
    fill('#ed9d79', 'M-20 -15C-1 -101 50 -96 76 -132C55 -88 4 -76 -20 -15Z')
    fill('#bc5236', 'M-15 -2C19 -8 65 -44 73 -94C74 -47 42 -7 7 0Z')
    flecks(pearl, right, [-22, -136, 108, 142], 610)
    flecks(mulch, right, [-20, -136, 102, 142], 310)
    taper('#903e2a', 'M-22 -4C-18 -51 10 -88 43 -108', 1.65, 0.09)
    taper('#f5ae89', 'M19 -38Q50 -61 59 -91', 2, 0.14)
  })
  const green = cutout(-36, -33, 76, 47, () => {
    taper(black, 'M-28 -9Q-15 0 6 -3Q20 -2 32 -10', 2.3)
    fill(black, 'M-1 7Q-17 -3 -27 -25Q-12 -8 4 -4Z')
    fill(black, 'M0 6Q9 -15 25 -24Q15 -2 0 6Z')
  })
  const sparkle = cutout(-21, -27, 42, 54, () => four(0, 0, 1), 3)
  const berries = [clay, black, '#b4573d', '#dc815d'].map((c) =>
    cutout(-15, -15, 30, 30, () => ring(c, 0, 0, 10, 10), 3)
  )
  const dust = cutout(
    23,
    6,
    670,
    510,
    () => {
      const points = [
        [101, 249],
        [85, 278],
        [86, 256],
        [213, 72],
        [433, 19],
        [522, 109],
        [558, 101],
        [627, 121],
        [678, 256],
        [655, 371],
        [113, 417],
        [626, 366],
      ]
      for (const [x, y] of points)
        ellipse(black, x, y, 1 + rnd() * 1.4, 1 + rnd() * 2, rnd())
    },
    1,
    false
  )
  ctx = output
  function tile(
    sprite,
    x = 0,
    y = 0,
    angle = 0,
    sx = 1,
    sy = sx,
    alpha = 1,
    ox = 0,
    oy = 0
  ) {
    if (sx < 0.0005 || sy < 0.0005 || alpha < 0.002) return
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(angle)
    ctx.scale(sx, sy)
    ctx.globalAlpha = alpha
    ctx.drawImage(
      sprite.image,
      sprite.left - ox,
      sprite.top - oy,
      sprite.w,
      sprite.h
    )
    ctx.restore()
  }
  const clamp = (v) => Math.max(0, Math.min(1, v))
  function ease(t, start, duration) {
    const f = clamp((t - start) / duration)
    return f * f * (3 - 2 * f)
  }
  function rise(t, start, duration) {
    const p = clamp((t - start) / duration)
    const s = (1 - Math.cos(p * pi)) * 0.5
    return s + 0.12 * Math.sin(pi * s) * Math.sin(pi * 0.95 * s)
  }
  function pop(t, start, duration) {
    const u = clamp((t - start) / duration)
    if (!u) return 0
    if (u === 1) return 1
    const z = u - 1
    return 1 + 2.25 * z * z * z + 1.25 * z * z
  }
  function pathD(points) {
    const line = [],
      lengths = [0]
    let x = points[0],
      y = points[1],
      length = 0
    line.push([x, y])
    for (let i = 2; i < points.length; i += 6) {
      const [x1, y1, x2, y2, x3, y3] = points.slice(i, i + 6)
      for (let k = 1; k <= 40; k++) {
        const f = k / 40,
          g = 1 - f
        const u =
          x * g * g * g +
          3 * x1 * f * g * g +
          3 * x2 * f * f * g +
          x3 * f * f * f
        const v =
          y * g * g * g +
          3 * y1 * f * g * g +
          3 * y2 * f * f * g +
          y3 * f * f * f
        const prev = line[line.length - 1]
        length += Math.hypot(prev[0] - u, prev[1] - v)
        line.push([u, v])
        lengths.push(length)
      }
      x = x3
      y = y3
    }
    return { line, meters: lengths.map((m) => m / length) }
  }
  const branches = []
  function addBranch(start, duration, width, points) {
    branches.push({ start, duration, width, ...pathD(points) })
  }
  // All botanical positions use the drawing's original book coordinates.
  addBranch(
    0.02,
    2.24,
    5.6,
    [359, 514, 352, 431, 321, 340, 374, 277, 387, 260, 392, 242, 393, 221]
  )
  addBranch(
    0.27,
    2.33,
    4.05,
    [358, 497, 358, 396, 481, 376, 533, 267, 551, 229, 550, 186, 532, 153]
  )
  addBranch(
    0.16,
    1.98,
    3.9,
    [359, 499, 355, 416, 255, 402, 212, 340, 182, 303, 184, 272, 177, 227]
  )
  addBranch(
    0.37,
    1.85,
    3.8,
    [359, 504, 377, 397, 470, 440, 556, 372, 585, 350, 599, 332, 599, 303]
  )
  addBranch(
    0.3,
    1.6,
    3.3,
    [354, 464, 330, 406, 240, 396, 183, 396, 144, 394, 112, 372, 95, 329]
  )
  addBranch(
    0.21,
    2.22,
    3.2,
    [
      356, 489, 346, 419, 351, 381, 342, 351, 329, 281, 288, 245, 275, 231, 255,
      209, 251, 189, 241, 149,
    ]
  )
  addBranch(
    0.68,
    1.72,
    3,
    [357, 454, 393, 366, 388, 338, 422, 281, 434, 265, 447, 246, 452, 228]
  )
  const groups = [
    0, 1, 4, 2, 2, 2, 2, 1, 1, 1, 1, 1, 1, 1, 1, 1, 5, 5, 5, 5, 5, 5, 5, 6, 6,
    3, 3, 3, 3, 3, 3, 4, 4, 4, 4,
  ]
  function wind(x, y, w, group) {
    const h = clamp((504 - y) / 306),
      x1 = (x - 359) / 340
    const bend =
      0.66 * Math.sin(2 * w - 1.05 * h + 0.64 * x1) +
      0.27 * Math.sin(3 * w + 0.73 * x1 - 0.15 * group) +
      0.19 * Math.cos(w + 0.65 * group)
    const phase = 1.24 + 0.19 * group
    return [
      x + h * h * (12 + 4 * Math.abs(x1)) * bend,
      y + h * (-2.65 * x1 * bend + 1.7 * Math.sin(2 * w - phase + x1)),
    ]
  }
  for (const [i, leafData] of leaves.entries()) {
    const branch = branches[groups[i]]
    const { line, meters, start, duration } = branch
    let best = 0,
      dist = Infinity
    for (const [j, [x, y]] of line.entries()) {
      const d = Math.hypot(leafData.x - x, leafData.y - y)
      if (d < dist) {
        best = j
        dist = d
      }
    }
    leafData.anchor = line[best]
    leafData.branch = groups[i]
    leafData.start =
      start + duration * (Math.acos(1 - 2 * meters[best]) / pi) + 0.035
    leafData.span = 0.52 + leafData.size * 0.23
  }
  function stem(b, t, w, index) {
    const p = (1 - Math.cos(clamp((t - b.start) / b.duration) * pi)) * 0.5
    if (!p) return
    const d = new Path2D(),
      rough = new Path2D()
    for (let n = 0; n < b.line.length; n++) {
      const drawn = b.meters[n] <= p
      const here = b.line[n],
        last = b.line[n - 1] || here
      const f = drawn
        ? 1
        : clamp((p - b.meters[n - 1]) / (b.meters[n] - b.meters[n - 1]))
      const [x, y] = wind(
        last[0] + (here[0] - last[0]) * f,
        last[1] + (here[1] - last[1]) * f,
        w,
        index
      )
      const method = n ? 'lineTo' : 'moveTo'
      d[method](x, y)
      rough[method](
        x + 0.68 * Math.sin(n * 0.73),
        y + 0.62 * Math.sin(n * 0.48 + index)
      )
      if (!drawn) break
    }
    ctx.lineWidth = b.width * (0.69 + 0.31 * ease(t, b.start, 0.55))
    ctx.strokeStyle = black
    ctx.stroke(d)
    ctx.lineWidth = 1.15 * b.width
    ctx.globalAlpha = 0.27
    ctx.stroke(rough)
    ctx.globalAlpha = 1
  }

  const firstShoot = 2.6
  const lower = ctx
  const bookInk = '#282720',
    linen = '#c56542'
  const coverTexture = cutout(0, 0, 336, 224, () => {
    ctx.fillStyle = linen
    ctx.fillRect(0, 0, 336, 224)
    fill('#d77954', 'M28 0H336V224H27Z')
    fill('#343128', 'M1 0H23V224H1Z')
    fill('#a4472b', 'M24 0H30V224H24Z')
    stroke('#efac7d', 2, 'M34 2V222')
    ctx.fillStyle = '#e3aa81'
    for (let x = 0; x < 336; x += 4) {
      ctx.globalAlpha = 0.27
      ctx.fillRect(x, 0, 0.62, 224)
    }
    ctx.globalAlpha = 1
    stroke('#f8dfb2', 1.8, 'M46 14H321V209H46Z')
    stroke('#723925', 1.1, 'M50 18H317V205H50Z')
    for (const [x, y, a] of [
      [48, 16, 0],
      [319, 16, 1.57],
      [319, 207, 3.14],
      [48, 207, -1.57],
    ]) {
      turn(x, y, a)
      fill('#f6cf9b', 'M1 1H21Q6 4 1 21Z')
      done()
    }
    stroke(
      '#fae1b7',
      2.95,
      'M187 179C180 144 183 89 174 54M183 126Q170 111 154 111M182 147Q199 131 206 116'
    )
    fill(
      '#282a24',
      'M183 157Q118 158 120 108Q161 108 183 157ZM181 116Q137 105 134 68Q177 65 181 116ZM185 170Q201 123 252 117Q239 174 185 170Z'
    )
    fill(
      '#f7e1b9',
      'M182 125Q183 77 234 64Q227 116 182 125ZM175 85Q148 51 175 32Q194 57 175 85Z'
    )
    stroke(
      '#f3d69f',
      1.5,
      'M182 157Q153 134 132 119M179 112L142 78M189 166L238 128'
    )
    stroke('#9b5537', 1.3, 'M187 119L224 76')
    four(112, 65, 0.41, 0.08, pearl)
    four(245, 90, 0.42, 0.1, pearl)
    four(257, 159, 0.29, 0, pearl)
    for (let k = 0; k < 3600; k++) {
      const col = rnd() < 0.5 ? '#f9e8d0' : '#241d18'
      ctx.globalAlpha = rnd() * 0.38
      ellipse(
        col,
        rnd() * 336,
        rnd() * 224,
        rnd() * 1.37 + 0.13,
        rnd() * 0.79 + 0.13,
        rnd() * 3
      )
    }
    ctx.globalAlpha = 1
  })
  ctx = lower
  function paintShadow(age, heightAbove, spread) {
    const contact = 1 - clamp(heightAbove / 488)
    const floor = 562
    const half = 117 + 84 * contact + 131 * spread
    const center = 365
    ctx.save()
    ctx.globalAlpha = (0.06 + 0.24 * contact) * clamp(1 - (age - 1.89) * 3.8)
    if (age >= 2.16) {
      ctx.restore()
      return
    }
    for (let n = 0; n < 6; n++) {
      ctx.globalAlpha =
        (0.017 + 0.028 * contact) * clamp(1 - (age - 1.89) * 3.8)
      ellipse(
        '#756f5c',
        center,
        floor + 9,
        half * (1 - n * 0.087),
        16 + 27 * spread + (1 - contact) * 16 - n * 2,
        -0.033
      )
    }
    for (let n = 0; n < 43; n++) {
      const x = Math.cos(n * 175.44) * half * 0.91
      const y = Math.sin(n * 86.22) * Math.sqrt(1 - (x / half) ** 2) * 13
      ctx.globalAlpha = (0.09 + 0.19 * contact) * clamp(1 - (age - 1.89) * 3.8)
      stroke(
        '#756d59',
        0.45 + (n % 4) * 0.25,
        'M' +
          (center + x - 18) +
          ' ' +
          (floor + 10 + y - x * 0.046) +
          'l' +
          (24 + (n % 6) * 8) +
          ' -1.8'
      )
    }
    ctx.restore()
  }
  function dropBook(age) {
    const impact = 0.68,
      unfold = 1.04,
      contactEnd = 1.87
    const drop = clamp(age / impact)
    const a = clamp((age - impact) / 0.246),
      b = clamp((age - impact - 0.246) / 0.1)
    const lift =
      330 * (1 - drop * drop) + 28 * 4 * a * (1 - a) + 4.3 * 4 * b * (1 - b)
    const tilt =
      -0.154 * (1 - drop * drop) +
      0.032 * Math.sin(a * pi * 1.15) * Math.pow(1 - a, 0.4) -
      0.011 * Math.sin(pi * b)
    const rot = ease(age, unfold, contactEnd - unfold) * pi
    const spread = (1 - Math.cos(rot)) * 0.5
    const blend = ease(age, 1.88, 0.056)
    const rightShift = -157 * (1 - spread)
    paintShadow(age, lift, spread)
    ctx.save()
    ctx.translate(-10 * (1 - drop) + rightShift, -lift)
    ctx.translate(516, 568)
    ctx.rotate(tilt)
    ctx.translate(-516, -568)
    const move = (theta, u, v, kind = 'board') => {
      const c = Math.cos(theta),
        s = Math.sin(theta)
      const sheet = kind === 'sheet'
      const arc = Math.sin(u * pi)
      const span = (sheet ? 235 : 257) + (sheet ? 68 : 71) * v
      const back = sheet ? 400 : 385
      const front = sheet ? 570 : 553
      const hinge = (1 - v) * back + v * front
      const bulge = sheet ? (1.22 - 0.32 * v) * ((1 - u) * 11 + arc * 34) : 0
      const curl = sheet ? 0.16 * s * (1 - u) + 0.048 * s * Math.sin(pi * v) : 0
      const angle = theta + curl
      const x =
        360 + u * span * Math.cos(angle) + u * (1 - v) * (c > 0 ? -6 : 4)
      const y =
        hinge -
        u * (8 + 19 * v) -
        u * span * Math.sin(angle) * 0.86 -
        bulge +
        (sheet ? -13 * s * v : 0)
      if (!sheet && theta > pi * 0.5) {
        const lay = ease(age, 1.56, 0.302)
        return [
          x + lay * u * (11 + 6 * (1 - v)),
          y + lay * (v ? 22 + u * 4 : 54 - u * 24),
        ]
      }
      return [x, y]
    }
    const poly = (a, c, w = 0, line = black) => {
      const p = new Path2D()
      for (const [x, y] of a) p.lineTo(x, y)
      p.closePath()
      fill(c, p)
      if (w) stroke(line, w, p)
    }
    function smoothPath(pts) {
      const p = new Path2D()
      for (const [x, y] of pts) p.lineTo(x, y)
      return p
    }
    function sheet(angle, number) {
      const on = (u, v) => move(angle, u, v, 'sheet')
      const outline = []
      for (let j = 0; j <= 20; j++) outline.push(on(j / 20, 0))
      for (let j = 1; j <= 8; j++) outline.push(on(1, j / 8))
      for (let j = 19; j >= 0; j--) outline.push(on(j / 20, 1))
      for (let j = 7; j > 0; j--) outline.push(on(0, j / 8))
      if (angle < 0.004 || angle >= pi - 0.004) return
      const warm = number % 2 ? pearl : '#ede9dd'
      poly(outline, Math.cos(angle) < 0 ? warm : '#f7f2e5', 2.25)
      ctx.save()
      const clip = smoothPath(outline)
      clip.closePath()
      ctx.clip(clip)
      for (let j = 0; j < 8; j++) {
        const ink = []
        const xEnd = j === 7 ? 0.57 : 0.89 - (j % 3) * 0.04
        for (let k = 0; k <= 15; k++)
          ink.push(on(0.12 + ((xEnd - 0.12) * k) / 15, 0.18 + j * 0.081))
        stroke('#8c897d', 0.89 + (j % 2) * 0.19, smoothPath(ink))
      }
      const edge = []
      for (let j = 0; j <= 16; j++) edge.push(on(j / 16, 0.96))
      stroke('#b5ae9a', 1.18, smoothPath(edge))
      ctx.restore()
    }
    if (blend < 1) {
      ctx.save()
      ctx.globalAlpha = 1 - blend
      const right = [
        [355, 398],
        [612, 390],
        [695, 543],
        [691, 550],
        [361, 580],
        [350, 573],
      ]
      poly(right, bookInk, 2.6)
      poly(
        [
          [359, 396],
          [607, 383],
          [681, 521],
          [679, 541],
          [361, 569],
        ],
        '#eae2cd',
        2.25
      )
      poly(
        [
          [359, 396],
          [607, 383],
          [681, 521],
          [361, 545],
        ],
        '#fdf9ed',
        2.1
      )
      for (let j = 0; j < 6; j++) {
        const y = 549 + j * 3.25
        stroke(
          bookInk,
          j % 2 === 0 ? 1.25 : 0.7,
          'M363 ' + y + 'Q506 ' + (y - 7) + ' 678 ' + (y - 24)
        )
      }
      for (let j = 0; j < 10; j++) {
        const start = 400 + j * 12
        stroke(
          '#8a8477',
          1.1,
          'M390 ' +
            (start + 7) +
            ' Q468 ' +
            (start - 9) +
            ' ' +
            (545 + 5 * j) +
            ' ' +
            (start - 6)
        )
      }
      stroke(bookInk, 3, 'M365 546V568')
      ctx.restore()
    }
    if (age >= 1.819) {
      tile(base, 0, 0, 0, 1, 1, ease(age, 1.819, 0.097))
    }

    if (age < 2.06) {
      const corners = [
        move(rot, 0, 0),
        move(rot, 1, 0),
        move(rot, 1, 1),
        move(rot, 0, 1),
      ]
      const [A, B, C, D] = corners
      const thickness = 8
      const lowerEdge = (p) => [
        p[0] + Math.sin(rot) * thickness,
        p[1] + thickness * Math.cos(rot),
      ]
      ctx.save()
      ctx.globalAlpha = 1 - ease(age, 1.842, 0.079)
      const frontFace = Math.cos(rot) >= 0
      poly([D, C, lowerEdge(C), lowerEdge(D)], bookInk, 2.3)
      poly([B, C, lowerEdge(C), lowerEdge(B)], '#47392d', 1.9)
      poly(corners, frontFace ? linen : '#dec8aa', 3)
      if (frontFace && Math.abs(B[0] - A[0]) > 1) {
        ctx.save()
        const boundary = smoothPath(corners)
        boundary.closePath()
        ctx.clip(boundary)
        const slices = 32
        for (let j = 0; j < slices; j++) {
          const frac = j / slices
          const p = move(rot, 0, frac),
            q = move(rot, 1, frac)
          const n = move(rot, 0.5, frac + 1 / slices),
            m = move(rot, 0.5, frac)
          ctx.save()
          ctx.transform(
            (q[0] - p[0]) / 336,
            (q[1] - p[1]) / 336,
            ((n[0] - m[0]) * slices) / 224,
            ((n[1] - m[1]) * slices) / 224,
            p[0],
            p[1]
          )
          const sh = 224 / slices
          ctx.drawImage(
            coverTexture.image,
            0,
            frac * 448,
            672,
            sh * 2,
            0,
            0,
            336,
            sh + 1.28
          )
          ctx.restore()
        }
        ctx.restore()
      } else if (!frontFace) {
        poly(
          [
            [0.035, 0.055],
            [0.948, 0.055],
            [0.948, 0.955],
            [0.035, 0.955],
          ].map(([u, v]) => move(rot, u, v)),
          '#eee5d3',
          1.6,
          '#8d7963'
        )
        poly(
          [
            [0.047, 0.066],
            [0.936, 0.066],
            [0.936, 0.94],
            [0.047, 0.94],
          ].map(([u, v]) => move(rot, u, v)),
          '#fcf6e8',
          0.84,
          '#987f6b'
        )
      }
      stroke(bookInk, 3, smoothPath([A, B, C, D, A]))
      stroke('#372e26', 5.8, smoothPath([A, D]))
      ctx.restore()
    }
    if (age >= 1.91) {
      const exposed = ease(age, 1.91, 0.42)
      const flex =
        Math.sin((age - 2.33) * 20) * 0.018 * (1 - ease(age, 2.33, 0.25))
      tile(
        pages,
        359,
        574,
        0,
        0.93 + 0.07 * exposed,
        0.82 + 0.18 * exposed + flex,
        exposed,
        359,
        574
      )
    }
    for (let j = 0; j < 6; j++) {
      const u = clamp((age - 1.31 - 0.104 * j) / 0.635)
      const theta = pi * (1 - Math.cos(u * pi)) * 0.5
      sheet(theta, j)
      if (j === 2) {
        const p = move(theta, 0.35, 1, 'sheet')
        const u = clamp((age - 1.31 - 0.104 * j) / 0.635)
        const phase = Math.sin(theta)
        const anchorX = p[0],
          anchorY = p[1] + 14 - 26 * phase - 6 * (1 - u)
        const fallSway =
          (1 - drop) * -0.19 +
          0.185 * Math.sin(a * pi * 2.1) * (1 - a) +
          0.073 * Math.sin(b * pi) * (1 - b)
        const pageSway = 0.38 * phase + 0.18 * Math.sin(theta * 2)
        const settle =
          0.083 *
          Math.sin((age - 2.153) * 17) *
          Math.exp(-Math.max(0, age - 2.153) * 6) *
          ease(age, 2.08, 0.08) *
          (1 - ease(age, 2.32, 0.28))
        const finalSway =
          0.022 * Math.sin(2 * ((2 * pi * 2) / 6) + 0.2) * ease(age, 2.18, 0.39)
        const end = ease(age, 2.06, 0.13)
        const x = anchorX * (1 - end) + 252 * end,
          y = anchorY * (1 - end) + 546 * end
        const angle = fallSway + pageSway + settle + finalSway
        if (u > 0 && u < 1) {
          const thick = 18 * (1 - 0.32 * phase)
          stroke(
            clay,
            thick,
            'M' + p[0] + ' ' + (p[1] - 2) + 'L' + x + ' ' + (y + 3)
          )
        }
        tile(
          ribbon,
          x,
          y,
          angle,
          1 - 0.52 * phase,
          0.9 + 0.1 * end,
          1,
          252,
          546
        )
      }
    }
    ctx.restore()
    for (const start of [impact, 1.87]) {
      const f = clamp((age - start) / 0.34)
      if (f <= 0 || f >= 1) continue
      for (let j = 0; j < 10; j++) {
        const left = j % 2 === 0
        if (start > 1 && !left) continue
        const side = left ? -1 : 1
        const x =
          (start > 1 ? 68 : left ? 221 : 514) +
          side * (14 + f * (22 + ((j * 11) % 40)))
        const y = (left ? 569 : 545) - (11 + ((j * 19) % 39)) * 4 * f * (1 - f)
        ctx.save()
        ctx.globalAlpha = 0.81 * (1 - f)
        if (j % 3 === 0) ellipse('#89725b', x, y, 2.7, 1.6, j)
        else
          stroke(
            '#706453',
            1.9,
            'M' + x + ' ' + y + 'l' + side * 7 * (1 - f) + ' ' + -7 * (1 - f)
          )
        ctx.restore()
      }
    }
  }
  function render(seconds, opts = {}) {
    const time =
      seconds <= firstShoot ? 0 : Math.round((seconds - firstShoot) * 1e6) / 1e6

    const t = Math.max(0, Math.min(time * 1.09, 4.36)),
      w = (2 * pi * ((Math.max(0, time) + 2) % 6)) / 6
    const scale = opts.scale || Math.min(art.width / width, art.height / height)
    ctx.resetTransform()
    if (opts.paper) {
      ctx.fillStyle = sand
      ctx.fillRect(0, 0, art.width, art.height)
    } else ctx.clearRect(0, 0, art.width, art.height)
    ctx.setTransform(
      scale,
      0,
      0,
      scale,
      (art.width - width * scale) / 2,
      (art.height - height * scale) / 2
    )
    ctx.imageSmoothingEnabled = true
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    if (seconds < firstShoot) {
      dropBook(seconds)
      return
    }
    tile(base)
    tile(
      ribbon,
      252,
      546,
      0.022 * Math.sin(2 * w + 0.2) +
        0.07 * Math.sin(t * 6) * Math.exp(-t * 2.1) * (1 - ease(t, 1.7, 1.3)),
      1,
      1,
      1,
      252,
      546
    )
    const open = 1
    tile(
      pages,
      359,
      574,
      0,
      0.93 + 0.07 * open,
      0.73 + 0.27 * open,
      1,
      359,
      574
    )
    for (const [i, b] of branches.entries()) stem(b, t, w, i)
    for (const [i, b] of leaves.entries()) {
      const p = rise(t, b.start, b.span)
      if (p <= 0) continue
      const [x, y] = wind(b.x, b.y, w, b.branch)
      const a = wind(b.anchor[0], b.anchor[1], w, b.branch)
      const angle =
        b.angle +
        Math.sign(b.angle || 1) * (-0.43 * (1 - p) + 0.068 * Math.sin(p * pi)) +
        0.052 * Math.sin(2 * w + 0.017 * b.x - 0.011 * b.y) +
        0.016 * Math.cos(4 * w + 0.7 * i)
      if (Math.hypot(x - a[0], y - a[1]) > 1.8) {
        ctx.beginPath()
        ctx.moveTo(a[0], a[1])
        ctx.lineTo(x, y)
        ctx.lineWidth = 2.25 * p
        ctx.strokeStyle = black
        ctx.stroke()
      }
      tile(
        b.tile,
        x,
        y,
        angle,
        b.size * p * (0.52 + 0.48 * p),
        b.size * p,
        clamp(p * 4)
      )
    }

    const detail = (i, t0, len, fn) => {
      const p = ease(t, t0, len)
      if (p <= 0) return
      const b = branches[i],
        anchor = b.line[b.line.length - 1]
      const [x, y] = wind(anchor[0], anchor[1], w, i)
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate(0.032 * Math.sin(2 * w + i * 0.61))
      ctx.scale(p, p)
      ctx.translate(-anchor[0], -anchor[1])
      fn()
      ctx.restore()
    }
    detail(4, 1.8, 0.48, () => {
      stroke(black, 2.35, 'M95 329Q96 304 77 289M96 332L70 325')
      tile(berries[0], 77, 286, 0, pop(t, 2.08, 0.42) * 0.9, pop(t, 2.08, 0.42))
      tile(
        berries[0],
        67,
        325,
        0,
        pop(t, 1.96, 0.5) * 0.73,
        pop(t, 1.96, 0.5) * 0.8
      )
    })
    detail(3, 2.13, 0.47, () => {
      stroke(
        black,
        2.5,
        'M599 309Q607 279 627 264M599 303Q600 280 579 267M600 299Q617 277 634 287M600 303Q615 294 627 311'
      )
      tile(
        berries[1],
        630,
        259,
        0.1,
        0.7 * pop(t, 2.4, 0.44),
        0.8 * pop(t, 2.4, 0.44)
      )
      tile(
        berries[2],
        580,
        268,
        -0.57,
        0.9 * pop(t, 2.36, 0.43),
        1.2 * pop(t, 2.36, 0.43)
      )
      tile(
        berries[0],
        636,
        288,
        0.4,
        1.2 * pop(t, 2.49, 0.4),
        0.9 * pop(t, 2.49, 0.4)
      )
      tile(
        berries[3],
        628,
        311,
        -0.45,
        0.9 * pop(t, 2.56, 0.44),
        1.2 * pop(t, 2.56, 0.44)
      )
    })
    const [vx, vy] = wind(177, 227, w, 2)
    const vp = rise(t, 2.03, 0.98)
    if (vp > 0) {
      turn(
        vx,
        vy,
        -0.13 +
          0.1 * Math.sin(w + 0.27) +
          0.06 * Math.sin(2 * w + 2) -
          0.29 * (1 - vp),
        1.25
      )
      const sizes = [0.99, 0.86, 1, 0.78, 0.95, 0.84]
      for (let n = 0; n < 6; n++) {
        const e = pop(t, 2.03 + 0.051 * n, 0.9)
        tile(
          violet,
          0,
          0,
          n * 1.047 + ((0.063 * n) % 0.105) + 0.14 * (1 - e),
          e * sizes[n] * (0.44 + 0.56 * e),
          e * sizes[n] * (1 + 0.021 * Math.sin(3 * w + n))
        )
      }
      tile(seed, 0, 0, 0, pop(t, 2.29, 0.73))
      done()
    }
    const [bx, by] = wind(393, 221, w, 0)
    const grow = rise(t, 2.06, 1.24)
    if (grow > 0) {
      const l = pop(t, 2.68, 1.35),
        r = pop(t, 2.86, 1.26)
      const f = ease(t, 2.78, 1.15)
      const bend =
        0.16 +
        0.065 * Math.sin(2 * w - 0.92) +
        0.018 * Math.sin(3 * w + 0.6) -
        0.19 * (1 - f)
      turn(bx, by, bend, 1.12)
      const sx = grow * (0.57 + 0.43 * f),
        sy = grow * (0.88 + 0.12 * f)
      tile(bud, 0, 0, -0.06 * (1 - f), sx, sy)
      tile(
        leftPetal,
        0,
        0,
        0.267 * (1 - l) + 0.016 * Math.sin(2 * w + 1.4),
        sx * (0.91 + 0.09 * l),
        sy * (1.08 - 0.08 * l)
      )
      tile(
        rightPetal,
        0,
        0,
        -0.264 * (1 - r) - 0.018 * Math.sin(2 * w + 1.25),
        sx * (0.91 + 0.09 * r),
        sy * (1.085 - 0.085 * r)
      )
      tile(green, 0, 0, 0, grow)
      done()
    }
    const twinkle = [
      [92, 176, 0.75, 0.18, 2.5],
      [547, 65, 0.94, -0.15, 3.44],
      [608, 128, 0.52, 0.37, 3.68],
      [252, 55, 0.56, 0.07, 3.2],
      [638, 421, 0.62, 0.05, 2.79],
      [66, 437, 0.5, 0.12, 1.94],
    ]
    for (const [i, [x, y, size, tilt, t0]] of twinkle.entries()) {
      const f = pop(t, t0, 0.58)
      const pulse =
        0.68 +
        0.38 * (0.5 + 0.5 * Math.sin(3 * w + 1.78 * i)) +
        0.23 * Math.pow(0.5 + 0.5 * Math.cos(4 * w - 2.4 * i), 6)
      tile(
        sparkle,
        x + 1.8 * Math.sin(2 * w + i),
        y + Math.cos(2 * w + i * 2) * 3 + (1 - f) * 16,
        tilt + 0.16 * Math.sin(w * 3 + i) - 0.5 * (1 - f),
        size * f * pulse
      )
    }
    const glints = ease(t, 2.2, 1.2)
    tile(
      dust,
      1.4 * Math.cos(w),
      1.6 * Math.sin(2 * w) + 16 * (1 - glints),
      0,
      1,
      1,
      glints * 0.92
    )
    const ray = ease(t, 3.35, 0.55)
    if (ray) {
      const alpha = 0.69 + 0.24 * Math.cos(3 * w - 0.25)
      ctx.save()
      ctx.translate(bx, by)
      ctx.rotate(bendAngle(w))
      ctx.translate(-393, -221)
      ctx.globalAlpha = ray * alpha
      for (const [a, b, c, d] of [
        [290, 116, 268, 111],
        [300, 94, 283, 75],
        [483, 69, 500, 53],
        [466, 59, 470, 43],
      ]) {
        const f = ray * (1 + 0.065 * Math.cos(4 * w))
        ctx.beginPath()
        ctx.moveTo(a, b)
        ctx.lineTo(a + (c - a) * f, b + (d - b) * f)
        ctx.lineWidth = 2.65
        ctx.strokeStyle = black
        ctx.stroke()
      }
      ctx.restore()
    }
    const curl = ease(t, 2.48, 1.1)
    if (curl > 0) {
      ctx.save()
      ctx.translate(5.4 * Math.sin(w * 2 - 0.8), 1.1 * Math.sin(2 * w))
      ctx.setLineDash([curl * 320, 600])
      stroke(
        black,
        2.35,
        'M543 322Q613 259 569 242C536 229 537 277 590 248Q642 219 604 175'
      )
      ctx.setLineDash([])
      const feather = pop(t, 3.42, 0.44)
      if (feather > 0) {
        turn(604, 175, 0, feather)
        stroke(black, 2.2, 'M5 3L-2 -3L-5 7')
        done()
      }
      ctx.restore()
    }
  }
  function bendAngle(w) {
    return 0.046 * Math.sin(2 * w - 0.92) + 0.012 * Math.sin(3 * w + 0.6)
  }
  return { render, grain: paperGrain() }
}
