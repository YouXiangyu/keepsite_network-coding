// A small spatial histogram preserves both the palette and where its colours occur.
type Sample = { r: number; g: number; b: number; x: number; y: number; weight: number };
export type Swatch = { rgb: string; x: number; y: number };

function distance(a: Sample, b: Sample) {
  return Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b);
}

export function posterPalette(pixels: Uint8ClampedArray, width: number, height: number): Swatch[] {
  const buckets = new Map<number, Sample>();
  if (width < 1 || height < 1 || pixels.length !== width * height * 4) return [];
  for (let i = 0; i < pixels.length; i += 4) {
    const alpha = pixels[i + 3] / 255;
    if (alpha < 0.4) continue;
    const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
    const luma = (r * .21 + g * .72 + b * .07) / 255;
    const chroma = (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
    const weight = alpha * (0.12 + 4 * luma * (1 - luma)) * (0.25 + chroma * 2);
    const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
    const bin = buckets.get(key) ?? { r: 0, g: 0, b: 0, x: 0, y: 0, weight: 0 };
    bin.r += r * weight;
    bin.g += g * weight;
    bin.b += b * weight;
    bin.x += ((i / 4) % width + .5) * weight;
    bin.y += (Math.floor((i / 4) / width) + .5) * weight;
    bin.weight += weight;
    buckets.set(key, bin);
  }
  const candidates = [...buckets.values()].map(({ r, g, b, x, y, weight }) => ({
    r: r / weight, g: g / weight, b: b / weight, x: x / weight, y: y / weight, weight,
  }));
  const palette: Sample[] = [];
  while (palette.length < 3 && candidates.length) {
    let winner = -1, score = 0;
    candidates.forEach((color, i) => {
      const separation = palette.length ? Math.min(...palette.map(other => distance(color, other))) : 1;
      if (palette.length && separation < 52) return;
      const rank = Math.sqrt(color.weight) * separation;
      if (rank > score) { score = rank; winner = i; }
    });
    if (winner < 0) break;
    palette.push(candidates.splice(winner, 1)[0]);
  }
  return palette.map(({ r, g, b, x, y }) => ({
    rgb: 'rgb(' + [r, g, b].map(Math.round).join(', ') + ')',
    x: Math.round(100 * x / width), y: Math.round(100 * y / height),
  }));
}

/** Paint only the broad light and dark shapes. Keep the original lettering out of the texture. */
export function paintAtmosphere(canvas: HTMLCanvasElement, image: HTMLImageElement) {
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context || !image.naturalWidth || !image.naturalHeight) return [];
  const { width, height } = canvas;
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, 0, 0, width, height);
  const frame = context.getImageData(0, 0, width, height);
  const palette = posterPalette(frame.data, width, height);
  const luma = new Float32Array(width * height);
  for (let i = 0; i < luma.length; i++) {
    const p = i * 4;
    luma[i] = frame.data[p] * .21 + frame.data[p + 1] * .72 + frame.data[p + 2] * .07;
  }
  for (let i = 0; i < luma.length; i++) {
    const p = i * 4;
    const dx = i % width ? luma[i] - luma[i - 1] : 0;
    const dy = i >= width ? luma[i] - luma[i - width] : 0;
    const edge = Math.min(1, Math.hypot(dx, dy) / 84);
    const level = Math.round(luma[i] / 51) * 51;
    for (let channel = p; channel < p + 3; channel++) {
      frame.data[channel] = .68 * frame.data[channel] + .32 * level;
    }
    frame.data[p + 3] *= .58 + edge * .42;
  }
  context.putImageData(frame, 0, 0);
  return palette;
}
