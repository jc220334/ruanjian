from __future__ import annotations

import math
import os
import subprocess
import sys
from dataclasses import dataclass
from pathlib import Path

import imageio_ffmpeg
from PIL import Image, ImageDraw, ImageFilter, ImageFont


ROOT = Path(__file__).resolve().parents[1]
FRAME_DIR = ROOT / "docs" / "demo-video" / "frames"
OUTPUT_DIR = ROOT / "outputs"
VIDEO_PATH = OUTPUT_DIR / "双人西安旅行协作演示.mp4"
POSTER_PATH = OUTPUT_DIR / "双人西安旅行协作演示-封面.png"

WIDTH = 1920
HEIGHT = 1080
FPS = 30

FONT_REGULAR = Path(r"C:\Windows\Fonts\msyh.ttc")
FONT_BOLD = Path(r"C:\Windows\Fonts\msyhbd.ttc")

GREEN = (22, 82, 65)
GREEN_DARK = (18, 48, 42)
GREEN_SOFT = (226, 241, 234)
AMBER = (218, 164, 63)
INK = (24, 42, 38)
MUTED = (92, 112, 106)
WHITE = (255, 255, 255)


@dataclass(frozen=True)
class ScreenshotSlide:
    image: str
    step: str
    title: str
    bullets: tuple[str, ...]
    duration: float = 5.8
    pan_from: float = 0.0
    pan_to: float = 1.0


def font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(str(FONT_BOLD if bold else FONT_REGULAR), size)


def wrap_text(
    draw: ImageDraw.ImageDraw,
    text: str,
    max_width: int,
    text_font: ImageFont.FreeTypeFont,
) -> list[str]:
    lines: list[str] = []
    line = ""
    for char in text:
        candidate = line + char
        if draw.textbbox((0, 0), candidate, font=text_font)[2] > max_width and line:
            lines.append(line)
            line = char
        else:
            line = candidate
    if line:
        lines.append(line)
    return lines


def make_background() -> Image.Image:
    image = Image.new("RGB", (WIDTH, HEIGHT), (244, 249, 247))
    draw = ImageDraw.Draw(image)
    for y in range(HEIGHT):
        t = y / HEIGHT
        color = (
            int(242 + 10 * (1 - t)),
            int(249 + 4 * (1 - t)),
            int(246 + 5 * (1 - t)),
        )
        draw.line((0, y, WIDTH, y), fill=color)

    glow = Image.new("RGBA", (WIDTH, HEIGHT), (0, 0, 0, 0))
    glow_draw = ImageDraw.Draw(glow)
    glow_draw.ellipse(
        (1150, -260, 2080, 670),
        fill=(183, 222, 205, 95),
    )
    glow_draw.ellipse(
        (-420, 700, 570, 1420),
        fill=(237, 210, 151, 55),
    )
    glow = glow.filter(ImageFilter.GaussianBlur(90))
    return Image.alpha_composite(image.convert("RGBA"), glow).convert("RGB")


BACKGROUND = make_background()


def rounded_shadow(
    canvas: Image.Image,
    box: tuple[int, int, int, int],
    radius: int,
    fill: tuple[int, int, int, int],
    shadow_alpha: int = 34,
) -> None:
    shadow = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    shadow_draw = ImageDraw.Draw(shadow)
    sx1, sy1, sx2, sy2 = box
    shadow_draw.rounded_rectangle(
        (sx1 + 12, sy1 + 18, sx2 + 12, sy2 + 18),
        radius=radius,
        fill=(5, 40, 31, shadow_alpha),
    )
    shadow = shadow.filter(ImageFilter.GaussianBlur(18))
    canvas.alpha_composite(shadow)
    layer = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    ImageDraw.Draw(layer).rounded_rectangle(box, radius=radius, fill=fill)
    canvas.alpha_composite(layer)


def draw_badge(
    draw: ImageDraw.ImageDraw,
    xy: tuple[int, int],
    text: str,
    fill: tuple[int, int, int] = GREEN_SOFT,
    fg: tuple[int, int, int] = GREEN,
) -> None:
    x, y = xy
    badge_font = font(22, True)
    width = draw.textbbox((0, 0), text, font=badge_font)[2] + 34
    draw.rounded_rectangle((x, y, x + width, y + 42), radius=21, fill=fill)
    draw.text((x + 17, y + 7), text, font=badge_font, fill=fg)


def draw_wrapped(
    draw: ImageDraw.ImageDraw,
    text: str,
    xy: tuple[int, int],
    max_width: int,
    text_font: ImageFont.FreeTypeFont,
    fill: tuple[int, int, int],
    spacing: int = 12,
) -> int:
    x, y = xy
    for line in wrap_text(draw, text, max_width, text_font):
        draw.text((x, y), line, font=text_font, fill=fill)
        y += text_font.size + spacing
    return y


def clip_image_to_rounded(
    image: Image.Image,
    size: tuple[int, int],
    radius: int = 26,
) -> Image.Image:
    image = image.convert("RGB")
    mask = Image.new("L", image.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle(
        (0, 0, image.width - 1, image.height - 1),
        radius=radius,
        fill=255,
    )
    result = image.convert("RGBA")
    result.putalpha(mask)
    return result


def base_frame() -> Image.Image:
    return BACKGROUND.copy().convert("RGBA")


def draw_header(
    canvas: Image.Image,
    step: str | None = None,
    title: str = "",
    subtitle: str = "",
) -> ImageDraw.ImageDraw:
    draw = ImageDraw.Draw(canvas)
    draw.text((72, 46), "周末共创", font=font(29, True), fill=GREEN_DARK)
    draw.text(
        (72 + draw.textbbox((0, 0), "周末共创", font=font(29, True))[2] + 18, 51),
        "共同计划，保留各自的节奏",
        font=font(21),
        fill=MUTED,
    )
    draw.rounded_rectangle(
        (1432, 42, 1848, 94),
        radius=26,
        fill=(255, 248, 229),
    )
    draw.text(
        (1454, 53),
        "真实 AI + 百度地图 · 演示",
        font=font(20, True),
        fill=(129, 91, 26),
    )
    draw.line((72, 116, 1848, 116), fill=(214, 226, 221), width=2)
    if step:
        draw_badge(draw, (72, 158), step)
    if title:
        title_y = 221 if step else 160
        draw.text((72, title_y), title, font=font(45, True), fill=INK)
    if subtitle:
        draw.text((72, title_y + 70), subtitle, font=font(23), fill=MUTED)
    return draw


def draw_bullets(
    draw: ImageDraw.ImageDraw,
    bullets: tuple[str, ...],
    start_y: int = 390,
) -> None:
    y = start_y
    bullet_font = font(25)
    for bullet in bullets:
        draw.ellipse((76, y + 12, 88, y + 24), fill=AMBER)
        y = draw_wrapped(
            draw,
            bullet,
            (104, y),
            335,
            bullet_font,
            INK,
            spacing=10,
        )
        y += 26


def draw_footer(canvas: Image.Image, progress: float) -> None:
    draw = ImageDraw.Draw(canvas)
    draw.line((72, 1022, 1848, 1022), fill=(215, 228, 223), width=2)
    draw.text(
        (72, 1038),
        "页面来自实际运行截图 · 未接入支付、订票或派车",
        font=font(18),
        fill=MUTED,
    )
    draw.rounded_rectangle((1586, 1038, 1848, 1046), radius=4, fill=(220, 232, 227))
    draw.rounded_rectangle(
        (1586, 1038, 1586 + int(262 * max(0.0, min(1.0, progress))), 1046),
        radius=4,
        fill=GREEN,
    )


SCREENSHOT_CACHE: dict[
    ScreenshotSlide,
    tuple[Image.Image, Image.Image, Image.Image, int],
] = {}
TITLE_BASE: Image.Image | None = None
CLOSING_BASE: Image.Image | None = None


def get_screenshot_static(
    slide: ScreenshotSlide,
) -> tuple[Image.Image, Image.Image, Image.Image, int]:
    cached = SCREENSHOT_CACHE.get(slide)
    if cached:
        return cached

    canvas = base_frame()
    draw = draw_header(canvas, slide.step, slide.title)
    draw_bullets(draw, slide.bullets)

    panel = (515, 150, 1848, 986)
    rounded_shadow(canvas, panel, 30, (255, 255, 255, 255), shadow_alpha=45)
    draw = ImageDraw.Draw(canvas)
    draw.rounded_rectangle(panel, radius=30, outline=(219, 229, 225), width=2)

    screenshot = Image.open(FRAME_DIR / slide.image).convert("RGB")
    inner_width = panel[2] - panel[0] - 28
    inner_height = panel[3] - panel[1] - 28
    scale = inner_width / screenshot.width
    scaled_height = max(inner_height, round(screenshot.height * scale))
    screenshot = screenshot.resize(
        (inner_width, scaled_height),
        Image.Resampling.LANCZOS,
    )

    mask = Image.new("L", (inner_width, inner_height), 0)
    ImageDraw.Draw(mask).rounded_rectangle(
        (0, 0, inner_width - 1, inner_height - 1),
        radius=24,
        fill=255,
    )
    draw_footer(canvas, 0.0)
    result = (canvas, screenshot, mask, max(0, scaled_height - inner_height))
    SCREENSHOT_CACHE[slide] = result
    return result


def screenshot_frame(
    slide: ScreenshotSlide,
    local_t: float,
    progress: float,
) -> Image.Image:
    static, screenshot, mask, max_scroll = get_screenshot_static(slide)
    canvas = static.copy()
    inner_width, inner_height = mask.size
    phase = max(0.0, min(1.0, local_t / slide.duration))
    eased = 0.5 - math.cos(phase * math.pi) / 2
    scroll = (slide.pan_from + (slide.pan_to - slide.pan_from) * eased) * max_scroll
    top = round(scroll)
    crop = screenshot.crop((0, top, inner_width, top + inner_height)).convert("RGBA")
    crop.putalpha(mask)
    canvas.alpha_composite(crop, (529, 164))
    draw_footer(canvas, progress)
    return canvas.convert("RGB")


def build_title_base() -> Image.Image:
    canvas = base_frame()
    draw = ImageDraw.Draw(canvas)
    draw.text((96, 82), "WEEKEND, TOGETHER", font=font(24, True), fill=GREEN)
    draw.text((96, 190), "两个人，从聊天到出发。", font=font(72, True), fill=INK)
    draw.text((96, 300), "一次真实运行的 AI 旅行协作演示", font=font(34), fill=MUTED)
    draw_badge(draw, (96, 388), "北京 → 西安", (225, 242, 234), GREEN)
    draw_badge(draw, (294, 388), "2026.12.20 — 12.21", (255, 246, 224), (126, 88, 23))
    draw_badge(draw, (596, 388), "2 人 · 2 天 1 晚", (235, 238, 246), (67, 78, 106))

    rounded_shadow(canvas, (96, 535, 1824, 910), 36, (255, 255, 255, 255), 38)
    card = Image.new("RGBA", (1728, 375), (255, 255, 255, 0))
    card_draw = ImageDraw.Draw(card)
    stages = [
        ("01", "理解需求", "预算、偏好、硬约束"),
        ("02", "连接服务", "DeepSeek · 百度地图"),
        ("03", "形成方案", "三套取舍，可比较"),
        ("04", "核对发布", "用户确认，不自动下单"),
    ]
    card_draw.text((54, 45), "本次演示会完成什么", font=font(31, True), fill=GREEN_DARK)
    for i, (number, title, detail) in enumerate(stages):
        x = 54 + i * 420
        card_draw.ellipse((x, 125, x + 58, 183), fill=GREEN)
        number_font = font(21, True)
        number_box = card_draw.textbbox((0, 0), number, font=number_font)
        card_draw.text(
            (x + 29 - (number_box[2] - number_box[0]) / 2, 139),
            number,
            font=number_font,
            fill=WHITE,
        )
        card_draw.text((x, 207), title, font=font(28, True), fill=INK)
        card_draw.text((x, 255), detail, font=font(20), fill=MUTED)
        if i < len(stages) - 1:
            card_draw.line((x + 70, 154, x + 397, 154), fill=(202, 217, 211), width=3)
    canvas.alpha_composite(card, (96, 535))

    draw_footer(canvas, 0.0)
    return canvas.convert("RGB")


def title_frame(local_t: float, duration: float) -> Image.Image:
    global TITLE_BASE
    if TITLE_BASE is None:
        TITLE_BASE = build_title_base()
    fade = min(1.0, local_t / 0.6, (duration - local_t) / 0.6)
    if fade < 1.0:
        blank = BACKGROUND.convert("RGB")
        result = Image.blend(blank, TITLE_BASE, max(0.0, fade))
        return result
    return TITLE_BASE


def build_closing_base() -> Image.Image:
    canvas = base_frame()
    draw = ImageDraw.Draw(canvas)
    draw.text((96, 82), "WEEKEND, TOGETHER", font=font(24, True), fill=GREEN)
    draw.text((96, 164), "不只回答问题，而是把计划推进到可执行。", font=font(58, True), fill=INK)
    draw.text(
        (96, 248),
        "AI 理解任务、连接真实服务、生成可比较方案；关键决策仍由用户掌握。",
        font=font(29),
        fill=MUTED,
    )

    stages = [
        ("需求", "个人预算与硬约束"),
        ("共识", "成员分别确认"),
        ("候选方案", "时间、费用、风险"),
        ("真实地点", "百度地图与天气"),
        ("用户确认", "再发布共享行程"),
    ]
    start_x = 108
    y = 430
    node_width = 280
    gap = 67
    for i, (title, detail) in enumerate(stages):
        x = start_x + i * (node_width + gap)
        rounded_shadow(canvas, (x, y, x + node_width, y + 218), 28, (255, 255, 255, 250), 30)
        card_draw = ImageDraw.Draw(canvas)
        card_draw.ellipse((x + 27, y + 28, x + 80, y + 81), fill=GREEN)
        number_font = font(20, True)
        card_draw.text((x + 45, y + 41), str(i + 1), font=number_font, fill=WHITE)
        card_draw.text((x + 27, y + 106), title, font=font(29, True), fill=INK)
        card_draw.text((x + 27, y + 158), detail, font=font(19), fill=MUTED)
        if i < len(stages) - 1:
            card_draw.line(
                (x + node_width + 12, y + 54, x + node_width + gap - 12, y + 54),
                fill=AMBER,
                width=4,
            )

    rounded_shadow(canvas, (108, 724, 1812, 906), 28, (242, 249, 245, 255), 25)
    draw = ImageDraw.Draw(canvas)
    draw.text((148, 764), "明确的用户控制边界", font=font(29, True), fill=GREEN_DARK)
    draw.text(
        (148, 819),
        "支付、退订、派车和个人信息共享均需用户明确确认；当前原型不会自动购票、扣款或生成真实订单。",
        font=font(23),
        fill=INK,
    )
    draw.text(
        (148, 873),
        "方案中的 mock / estimated 报价已明确标注；最终执行前仍需在官方渠道核对库存与价格。",
        font=font(21),
        fill=MUTED,
    )
    draw_footer(canvas, 1.0)
    return canvas.convert("RGB")


def closing_frame(local_t: float, duration: float) -> Image.Image:
    global CLOSING_BASE
    if CLOSING_BASE is None:
        CLOSING_BASE = build_closing_base()
    fade = min(1.0, local_t / 0.5, (duration - local_t) / 0.5)
    if fade < 1.0:
        return Image.blend(BACKGROUND.convert("RGB"), CLOSING_BASE, max(0.0, fade))
    return CLOSING_BASE


SLIDES: list[ScreenshotSlide | str] = [
    "title",
    ScreenshotSlide(
        image="01-requirements.png",
        step="01 · 需求",
        title="先把每个人的边界说清楚",
        bullets=(
            "2 人，北京出发；个人预算 ¥2,000，仅本人可见。",
            "偏好博物馆、美食与少步行。",
            "发起人硬约束：周日 20:30 前必须回到北京。",
        ),
        duration=6.0,
        pan_from=0.0,
        pan_to=1.0,
    ),
    ScreenshotSlide(
        image="03-invite.png",
        step="02 · 协作",
        title="邀请链接只用于加入，不代替身份",
        bullets=(
            "发起人复制邀请链接，同行者加入同一旅行空间。",
            "群聊与截图提取出的信息必须逐条确认。",
            "个人约束归属于成员本人，发起人也不能静默代改。",
        ),
        duration=6.2,
        pan_from=0.0,
        pan_to=0.62,
    ),
    ScreenshotSlide(
        image="04-two-members.png",
        step="03 · 共识",
        title="两个人的硬约束分别确认",
        bullets=(
            "发起人：周日 20:30 前回到北京。",
            "同行者：周日 18:00 后才能返程，住宿希望舒适并接受合理差价。",
            "共识板显示来源、确认状态和未解冲突，不替成员做决定。",
        ),
        duration=6.5,
        pan_from=0.54,
        pan_to=1.0,
    ),
    ScreenshotSlide(
        image="05-plans-before.png",
        step="04 · 生成",
        title="AI 先产出候选，不自动发布",
        bullets=(
            "根据已确认需求和工具结果生成三套取舍。",
            "候选方案保存到列表，等待发起人与成员核对。",
            "发布前仍要逐项检查费用来源、风险与未知项。",
        ),
        duration=5.5,
        pan_from=0.0,
        pan_to=0.75,
    ),
    ScreenshotSlide(
        image="06-ai-plans.png",
        step="05 · 比较",
        title="三套方案把价格与取舍放在一起",
        bullets=(
            "稳妥高铁 ¥1,900；航班体验 ¥1,960；自驾预算 ¥1,140。",
            "生成模式为 live，DeepSeek 完成 5 次工具查询。",
            "报价来源 mock / estimated 被明确标注，不等同实时可订价格。",
        ),
        duration=7.2,
        pan_from=0.38,
        pan_to=0.92,
    ),
    ScreenshotSlide(
        image="08-map-weather.png",
        step="06 · 真实服务",
        title="把目的地落到真实天气与地点",
        bullets=(
            "西安当前晴，7°C，东风 2 级；天气来自真实接口。",
            "百度地图返回陕西历史博物馆、秦始皇兵马俑博物馆等地点。",
            "地点结果不代表门票或住宿库存，需在官方入口再次核对。",
        ),
        duration=6.5,
        pan_from=0.0,
        pan_to=0.52,
    ),
    ScreenshotSlide(
        image="09-map-route.png",
        step="07 · 路线",
        title="路线查询给出可核对的移动成本",
        bullets=(
            "陕西历史博物馆 → 秦始皇兵马俑博物馆。",
            "公共交通约 47.0 公里、69 分钟。",
            "结果标记 verified_live_api；票务与道路情况仍以出行时官方信息为准。",
        ),
        duration=6.5,
        pan_from=0.56,
        pan_to=1.0,
    ),
    ScreenshotSlide(
        image="10-final-preview.png",
        step="08 · 确认",
        title="发布前核对时间、费用与来源",
        bullets=(
            "团队预计费用 ¥1,900，两位成员各 ¥950。",
            "发布只锁定当前版本和费用明细，不购票、支付或派车。",
            "待核对时段、风险和官方核价任务都保留在最终行程中。",
        ),
        duration=6.0,
        pan_from=0.38,
        pan_to=0.82,
    ),
    ScreenshotSlide(
        image="11-final-plan.png",
        step="09 · 交付",
        title="共享行程 v1 成为两人共同的计划",
        bullets=(
            "共同时间轴、成员预计费用、任务与风险集中展示。",
            "12306 与百度地图作为官方核价入口，不包装成已支付订单。",
            "后续变化可继续同步；支付、退订和信息共享需要用户明确确认。",
        ),
        duration=6.5,
        pan_from=0.0,
        pan_to=0.52,
    ),
    "closing",
]


def render_frames() -> None:
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
    command = [
        ffmpeg,
        "-y",
        "-f",
        "rawvideo",
        "-vcodec",
        "rawvideo",
        "-pix_fmt",
        "rgb24",
        "-s",
        f"{WIDTH}x{HEIGHT}",
        "-r",
        str(FPS),
        "-i",
        "-",
        "-an",
        "-c:v",
        "h264_amf",
        "-usage",
        "transcoding",
        "-quality",
        "speed",
        "-rc",
        "cqp",
        "-qp_i",
        "20",
        "-qp_p",
        "22",
        "-qp_b",
        "24",
        "-pix_fmt",
        "yuv420p",
        "-movflags",
        "+faststart",
        str(VIDEO_PATH),
    ]
    process = subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL)
    assert process.stdin is not None

    total_duration = sum(
        4.3 if slide == "title" else 4.8 if slide == "closing" else slide.duration
        for slide in SLIDES
    )
    elapsed = 0.0
    poster_saved = False
    try:
        for slide in SLIDES:
            if slide == "title":
                duration = 4.3
                for frame_index in range(round(duration * FPS)):
                    local_t = frame_index / FPS
                    frame = title_frame(local_t, duration)
                    process.stdin.write(frame.tobytes())
                elapsed += duration
                continue
            if slide == "closing":
                duration = 4.8
                for frame_index in range(round(duration * FPS)):
                    local_t = frame_index / FPS
                    frame = closing_frame(local_t, duration)
                    process.stdin.write(frame.tobytes())
                elapsed += duration
                continue

            for frame_index in range(round(slide.duration * FPS)):
                local_t = frame_index / FPS
                global_progress = (elapsed + local_t) / total_duration
                frame = screenshot_frame(slide, local_t, global_progress)
                if not poster_saved:
                    frame.save(POSTER_PATH, quality=95)
                    poster_saved = True
                process.stdin.write(frame.tobytes())
            elapsed += slide.duration
    finally:
        process.stdin.close()
        code = process.wait()
    if code != 0:
        raise RuntimeError(f"ffmpeg failed with exit code {code}")


if __name__ == "__main__":
    os.environ.setdefault("PYTHONHASHSEED", "0")
    render_frames()
    print(VIDEO_PATH)
