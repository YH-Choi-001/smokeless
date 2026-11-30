import type { MarkingPrimitive } from '@rcj/field-specs';
import { CanvasTexture, SRGBColorSpace } from 'three';
import { MARKING_COLORS } from './colors';

/** Pixels per metre of the carpet texture (1 px = 1 mm). */
const PX_PER_M = 1000;

/**
 * Rasterises the field's marking map (the same primitives the grayscale sensors will sample)
 * into a texture for a plane covering [-length/2, length/2] × [-width/2, width/2].
 * Canvas row 0 is world z = −width/2; column 0 is world x = −length/2.
 */
export function createCarpetTexture(
  markings: readonly MarkingPrimitive[],
  length: number,
  width: number,
  maxAnisotropy: number,
): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(length * PX_PER_M);
  canvas.height = Math.round(width * PX_PER_M);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');

  const u = (x: number) => (x + length / 2) * PX_PER_M;
  const v = (z: number) => (z + width / 2) * PX_PER_M;

  ctx.fillStyle = MARKING_COLORS.carpet;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  for (const m of markings) {
    ctx.fillStyle = MARKING_COLORS[m.color];
    ctx.beginPath();
    switch (m.kind) {
      case 'rect':
        ctx.rect(u(m.x0), v(m.z0), (m.x1 - m.x0) * PX_PER_M, (m.z1 - m.z0) * PX_PER_M);
        break;
      case 'disc':
        ctx.arc(u(m.cx), v(m.cz), m.r * PX_PER_M, 0, 2 * Math.PI);
        break;
      case 'annulus':
        // Canvas angles follow the same atan2(z, x) convention because rows grow with z.
        ctx.arc(u(m.cx), v(m.cz), m.rOuter * PX_PER_M, m.a0, m.a1);
        ctx.arc(u(m.cx), v(m.cz), m.rInner * PX_PER_M, m.a1, m.a0, true);
        ctx.closePath();
        break;
    }
    ctx.fill();
  }

  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = maxAnisotropy;
  return texture;
}
