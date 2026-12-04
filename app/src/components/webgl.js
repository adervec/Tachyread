// One-time WebGL capability probe. The 3D faces fall back to the SVG renderer
// (FaceSVG) when WebGL is unavailable (old browsers, headless, blocked GPU).
let cached;

// ponytail: the flat SVG face is the one renderer for now (the 3D heads drew half-shut eyes, ignored
// the dock's clipping and cost every reader the 3D library). Every 3D gate asks this function, so
// `false` here switches them all; delete this line to get the 3D path back.
export function webglAvailable() {
  if (cached === undefined) cached = false;
  if (cached !== undefined) return cached;
  try {
    const c = document.createElement('canvas');
    cached = !!(
      window.WebGLRenderingContext &&
      (c.getContext('webgl2') || c.getContext('webgl'))
    );
  } catch {
    cached = false;
  }
  return cached;
}
