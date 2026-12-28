import type { BMapGLStrokeTexture } from "@/components/map/bmapgl-types";
import {
  ROUTE_MODE_CASING_COLORS,
  ROUTE_MODE_COLORS,
  ROUTE_MODE_HIGHLIGHT_COLORS,
} from "@/lib/maps/baidu-journal-style";
import type { TransitMode } from "@/types/editorial-trip";

const TEXTURE_WIDTH = 32;
const TEXTURE_HEIGHT = 128;

const textureCache = new Map<TransitMode, BMapGLStrokeTexture>();
const dashedTextureCache = new Map<string, BMapGLStrokeTexture>();

function drawChevron(
  ctx: CanvasRenderingContext2D,
  centerY: number,
): void {
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // 轻微深色投影确保高亮背景下依然锐利
  ctx.beginPath();
  ctx.moveTo(9, centerY - 3.5);
  ctx.lineTo(TEXTURE_WIDTH / 2, centerY + 6.5);
  ctx.lineTo(TEXTURE_WIDTH - 9, centerY - 3.5);
  ctx.strokeStyle = "rgba(15, 23, 42, 0.28)";
  ctx.lineWidth = 4.2;
  ctx.stroke();

  // 纯白主体方向箭头
  ctx.beginPath();
  ctx.moveTo(9, centerY - 5);
  ctx.lineTo(TEXTURE_WIDTH / 2, centerY + 5);
  ctx.lineTo(TEXTURE_WIDTH - 9, centerY - 5);
  ctx.strokeStyle = "#FFFFFF";
  ctx.lineWidth = 3.2;
  ctx.stroke();

  ctx.restore();
}

function drawWalkingDot(
  ctx: CanvasRenderingContext2D,
  centerY: number,
): void {
  ctx.save();
  // 轻微深色投影确保高亮背景下依然清晰
  ctx.beginPath();
  ctx.arc(TEXTURE_WIDTH / 2, centerY + 1.2, 3.1, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(15, 23, 42, 0.26)";
  ctx.fill();

  ctx.beginPath();
  ctx.arc(TEXTURE_WIDTH / 2, centerY, 2.6, 0, Math.PI * 2);
  ctx.fillStyle = "#FFFFFF";
  ctx.fill();
  ctx.restore();
}

/**
 * 为 BMapGL.Polyline 生成严格 2 的幂次方（32×128）完全不透明导航箭头纹理。
 * 不透明像素彻底规避 WebGL 线性采样产生的透明白边/黑边。
 * 百度 BMapGL v1.0 实际将纹理底部（y=height）映射为折线前进正方向（起点 → 终点），
 * 因此箭头朝下绘制，确保与动态流光方向 100% 一致。
 */
export function getNavigationRouteTexture(
  mode: TransitMode,
): BMapGLStrokeTexture | null {
  if (typeof document === "undefined") {
    return null;
  }

  const cached = textureCache.get(mode);
  if (cached) {
    return cached;
  }

  try {
    const canvas = document.createElement("canvas");
    canvas.width = TEXTURE_WIDTH;
    canvas.height = TEXTURE_HEIGHT;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;

    const casingColor = ROUTE_MODE_CASING_COLORS[mode] ?? "#007A52";
    const coreColor = ROUTE_MODE_COLORS[mode] ?? "#00B578";
    const highlightColor = ROUTE_MODE_HIGHLIGHT_COLORS[mode] ?? "#86EFAC";

    // 1. 完全不透明深色外边框底色
    ctx.fillStyle = casingColor;
    ctx.fillRect(0, 0, TEXTURE_WIDTH, TEXTURE_HEIGHT);

    // 2. 中间 24px 高饱和核心色带（左右各留 4px 清晰描边）
    ctx.fillStyle = coreColor;
    ctx.fillRect(4, 0, TEXTURE_WIDTH - 8, TEXTURE_HEIGHT);

    // 3. 中心微高光质感渐变，增强高德/百度级立体导视感
    const centerGrad = ctx.createLinearGradient(4, 0, TEXTURE_WIDTH - 4, 0);
    centerGrad.addColorStop(0, "rgba(255, 255, 255, 0)");
    centerGrad.addColorStop(0.5, highlightColor);
    centerGrad.addColorStop(1, "rgba(255, 255, 255, 0)");
    ctx.save();
    ctx.globalAlpha = 0.28;
    ctx.fillStyle = centerGrad;
    ctx.fillRect(4, 0, TEXTURE_WIDTH - 8, TEXTURE_HEIGHT);
    ctx.restore();

    // 4. 步行采用「箭头 + 双圆点」节奏；驾车/公交/骑行保持双人字形方向箭头
    if (mode === "walk") {
      drawChevron(ctx, 32);
      drawWalkingDot(ctx, 74);
      drawWalkingDot(ctx, 104);
    } else {
      drawChevron(ctx, 32);
      drawChevron(ctx, 96);
    }

    const texture: BMapGLStrokeTexture = {
      url: canvas.toDataURL("image/png"),
      width: TEXTURE_WIDTH,
      height: TEXTURE_HEIGHT,
    };
    textureCache.set(mode, texture);
    return texture;
  } catch {
    return null;
  }
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
  ctx.fill();
}

/**
 * 生成完全不透明 32×128 虚线胶囊纹理，用于兜底/加载中/末段接驳线，
 * 避免 BMapGL WebGL 原生 strokeStyle: "dashed" 在高密度折线上出现断裂或块状伪影。
 */
export function getDashedFallbackTexture(
  color: string,
  backgroundColor: string,
): BMapGLStrokeTexture | null {
  if (typeof document === "undefined") {
    return null;
  }

  const cacheKey = `${color}|${backgroundColor}`;
  const cached = dashedTextureCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  try {
    const canvas = document.createElement("canvas");
    canvas.width = TEXTURE_WIDTH;
    canvas.height = TEXTURE_HEIGHT;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;

    ctx.fillStyle = backgroundColor;
    ctx.fillRect(0, 0, TEXTURE_WIDTH, TEXTURE_HEIGHT);

    ctx.fillStyle = color;
    const insetX = 6;
    const pillW = TEXTURE_WIDTH - insetX * 2;
    drawRoundedRect(ctx, insetX, 10, pillW, 44, pillW / 2);
    drawRoundedRect(ctx, insetX, 74, pillW, 44, pillW / 2);

    const texture: BMapGLStrokeTexture = {
      url: canvas.toDataURL("image/png"),
      width: TEXTURE_WIDTH,
      height: TEXTURE_HEIGHT,
    };
    dashedTextureCache.set(cacheKey, texture);
    return texture;
  } catch {
    return null;
  }
}
