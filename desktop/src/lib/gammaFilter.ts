// A single full-screen triangle. The source's first row is the top of the image.
const vertex = `#version 300 es
out vec2 uv;
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 2.0 : 0.0, gl_VertexID == 2 ? 2.0 : 0.0);
  uv = vec2(p.x, 1.0 - p.y);
  gl_Position = vec4(2.0 * p - 1.0, 0.0, 1.0);
}`;

// A small bilateral filter. Average similar neighbours in the current frame
// only. A strong change in any channel (such as an eyelid edge) gets no weight.
const noiseReduction = `
vec3 contribution(vec3 centre, vec3 neighbour) {
  vec3 delta = neighbour - centre;
  vec3 diff = abs(delta);
  float change = max(diff.r, max(diff.g, diff.b));
  return delta * (1.0 - smoothstep(5.0 / 255.0, 15.0 / 255.0, change));
}
vec3 smoothShadows(vec3 centre) {
  vec3 delta =
      contribution(centre, textureOffset(frame, uv, ivec2(-1, 0)).rgb)
    + contribution(centre, textureOffset(frame, uv, ivec2( 1, 0)).rgb)
    + contribution(centre, textureOffset(frame, uv, ivec2(0, -1)).rgb)
    + contribution(centre, textureOffset(frame, uv, ivec2(0,  1)).rgb);
  float shadow = 1.0 - smoothstep(0.25, 0.5, dot(centre, vec3(0.213, 0.715, 0.072)));
  return centre + delta * (0.125 * shadow);
}`;

const fragment = (denoise: boolean) => `#version 300 es
precision highp float;
in vec2 uv;
uniform sampler2D frame;
uniform float gammaValue;
uniform float maxGain;
out vec4 pixel;
${denoise ? noiseReduction : ""}
void main() {
  vec3 rgb = texture(frame, uv).rgb;
  ${denoise ? "rgb = smoothShadows(rgb);" : ""}
  // Limit amplification of noise in very dark pixels.
  pixel = vec4(min(rgb * maxGain, pow(rgb, vec3(gammaValue))), 1.0);
}`;

function buildProgram(gl: WebGL2RenderingContext, denoise: boolean) {
  const program = gl.createProgram();
  if (!program) throw new Error("WebGL unavailable");
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment(denoise)]] as const) {
    const shader = gl.createShader(type);
    if (!shader) throw new Error("Shader unavailable");
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    throw new Error("Gamma filter unavailable");
  }
  return {
    program,
    exponent: gl.getUniformLocation(program, "gammaValue"),
    limit: gl.getUniformLocation(program, "maxGain"),
  };
}

// Only create a graphics context once a dim frame actually needs correction.
export function createGammaFilter() {
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2", {
    alpha: false, antialias: false, depth: false, failIfMajorPerformanceCaveat: true,
  });
  if (!gl) return null;
  const dispose = () => gl.getExtension("WEBGL_lose_context")?.loseContext();
  try {
    const standard = buildProgram(gl, false);
    let smoothing: ReturnType<typeof buildProgram> | null | undefined;
    const texture = gl.createTexture();
    if (!texture) throw new Error("Texture unavailable");
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.disable(gl.DITHER);
    let width = 0, height = 0;
    return {
      dispose,
      draw(input: HTMLVideoElement | HTMLCanvasElement, w: number, h: number, gamma: number, maxGain: number, denoise: boolean) {
        if (gl.isContextLost()) return null;
        // Keep the original shader available even if the optional one fails.
        if (denoise && smoothing === undefined) {
          try { smoothing = buildProgram(gl, true); }
          catch { smoothing = null; }
        }
        const selected = denoise && smoothing ? smoothing : standard;
        gl.useProgram(selected.program);
        const resize = width !== w || height !== h;
        if (resize) {
          canvas.width = width = w;
          canvas.height = height = h;
          gl.viewport(0, 0, w, h);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, input);
          if (gl.getError() !== gl.NO_ERROR || gl.drawingBufferWidth !== w || gl.drawingBufferHeight !== h) return null;
        } else {
          gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, input);
        }
        gl.uniform1f(selected.exponent, gamma);
        gl.uniform1f(selected.limit, maxGain);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        // MediaPipe consumes the drawing buffer synchronously in the same task.
        return { canvas, denoised: selected !== standard };
      },
    };
  } catch {
    dispose();
    return null;
  }
}
