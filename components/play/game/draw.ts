/** Small helpers for drawing textures on a canvas: signs, road paint, the map. */

/** The page's two typefaces, by the names the browser knows them under, once they are ready to draw with. */
export async function typefaces(el: Element): Promise<{ display: string; text: string }> {
  const style = getComputedStyle(el);
  const display = style.getPropertyValue("--font-anybody").trim() || "system-ui";
  const text = style.getPropertyValue("--font-barlow").trim() || "system-ui";
  try {
    await Promise.all([document.fonts.load(`800 48px ${display}`), document.fonts.load(`700 32px ${text}`)]);
  } catch {
    // a canvas then falls back to the system's typeface
  }
  return { display, text };
}

/** A canvas of a given size with its 2D context. */
/** readBack: for a picture whose pixels are read out again, which the browser then keeps where that is cheap. */
export function canvas2d(width: number, height: number, readBack = false): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const c = canvas.getContext("2d", { willReadFrequently: readBack });
  if (!c) throw new Error("This browser cannot draw on a canvas");
  return [canvas, c];
}
