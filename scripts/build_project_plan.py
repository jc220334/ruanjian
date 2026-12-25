from __future__ import annotations

from pathlib import Path
from typing import Iterable, Sequence

from PIL import Image, ImageDraw, ImageFont
from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.style import WD_STYLE_TYPE
from docx.enum.table import WD_CELL_VERTICAL_ALIGNMENT, WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_TAB_ALIGNMENT, WD_TAB_LEADER
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor


ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "PROJECT_PLAN.docx"
ASSET_DIR = ROOT / "docs" / "project-plan"
ARCHITECTURE_IMAGE = ASSET_DIR / "architecture.png"
JOURNEY_IMAGE = ASSET_DIR / "journey.png"

BLACK = RGBColor(0, 0, 0)
BLACK_HEX = "000000"
GRID_HEX = "404040"
HEADER_GRAY = "F2F2F2"
BOX_GRAY = "FAFAFA"
CONTENT_WIDTH_CM = 14.66  # A4 21.0 - 3.17*2


def font_path(*candidates: str) -> str:
    for candidate in candidates:
        if Path(candidate).exists():
            return candidate
    raise FileNotFoundError(f"Font not found in candidates: {candidates}")


FONT_SIMSUN = font_path(
    "C:/Windows/Fonts/simsun.ttc",
    "C:/Windows/Fonts/simfang.ttf",
)
FONT_SIMHEI = font_path(
    "C:/Windows/Fonts/simhei.ttf",
    "C:/Windows/Fonts/simsun.ttc",
)


def pil_font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(FONT_SIMHEI if bold else FONT_SIMSUN, size, index=0)


def draw_centered_text(
    draw: ImageDraw.ImageDraw,
    box: tuple[int, int, int, int],
    text: str,
    font: ImageFont.FreeTypeFont,
    fill: str = "#000000",
    spacing: int = 8,
) -> None:
    left, top, right, bottom = box
    bbox = draw.multiline_textbbox((0, 0), text, font=font, spacing=spacing, align="center")
    width = bbox[2] - bbox[0]
    height = bbox[3] - bbox[1]
    draw.multiline_text(
        ((left + right - width) / 2, (top + bottom - height) / 2),
        text,
        font=font,
        fill=fill,
        spacing=spacing,
        align="center",
    )


def draw_arrow(
    draw: ImageDraw.ImageDraw,
    start: tuple[int, int],
    end: tuple[int, int],
    color: str = "#222222",
    width: int = 3,
) -> None:
    draw.line([start, end], fill=color, width=width)
    x1, y1 = start
    x2, y2 = end
    if abs(x2 - x1) >= abs(y2 - y1):
        direction = 1 if x2 > x1 else -1
        points = [(x2, y2), (x2 - direction * 14, y2 - 6), (x2 - direction * 14, y2 + 6)]
    else:
        direction = 1 if y2 > y1 else -1
        points = [(x2, y2), (x2 - 6, y2 - direction * 14), (x2 + 6, y2 - direction * 14)]
    draw.polygon(points, fill=color)


def create_architecture_image(path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    image = Image.new("RGB", (1800, 1280), "white")
    draw = ImageDraw.Draw(image)
    draw.text((70, 36), "系统总体分层架构", font=pil_font(38, True), fill="#000000")

    layers = [
        (
            "体验表现层",
            ["需求采集", "材料核对", "团队共识板", "三方案比较", "共享与个人视图", "行中变化看板"],
            "#F7F7F7",
        ),
        (
            "业务 API 与会话层",
            ["Route Handler", "HttpOnly 会话", "成员角色鉴权", "预算隐私过滤", "请求限流与校验"],
            "#F0F0F0",
        ),
        (
            "AI 编排与工具调度层",
            ["文本信号抽取", "多模态视觉识别", "Function Calling", "工具白名单调度", "Zod 校验与降级"],
            "#F7F7F7",
        ),
        (
            "确定性领域规则层",
            ["硬约束冲突引擎", "主干与个人分支", "整数分三层账本", "运力与确认令牌", "乐观锁版本控制"],
            "#F0F0F0",
        ),
        (
            "外部服务 Provider 适配层",
            ["百度地图服务", "天气预报服务", "交通/住宿适配器", "打车与车型比选", "官方深链接校验"],
            "#F7F7F7",
        ),
        (
            "数据存储与审计层",
            ["Prisma ORM", "SQLite / PostgreSQL", "PlanVersion 快照", "AiRunRecord 日志", "确认与通知记录"],
            "#F0F0F0",
        ),
    ]

    content_left = 365
    content_right = 1710
    top = 115
    layer_height = 148
    layer_gap = 32

    for layer_index, (label, modules, fill) in enumerate(layers):
        y1 = top + layer_index * (layer_height + layer_gap)
        y2 = y1 + layer_height
        draw.rounded_rectangle((70, y1, 1730, y2), radius=12, fill=fill, outline="#333333", width=2)
        draw.rounded_rectangle((86, y1 + 16, 340, y2 - 16), radius=10, fill="#FFFFFF", outline="#222222", width=2)
        draw_centered_text(draw, (92, y1 + 16, 334, y2 - 16), label, pil_font(22, True), "#000000")

        module_gap = 14
        usable = content_right - content_left
        module_width = int((usable - module_gap * (len(modules) - 1)) / len(modules))
        for module_index, module in enumerate(modules):
            x1 = content_left + module_index * (module_width + module_gap)
            x2 = x1 + module_width
            draw.rounded_rectangle(
                (x1, y1 + 30, x2, y2 - 30),
                radius=8,
                fill="#FFFFFF",
                outline="#555555",
                width=2,
            )
            draw_centered_text(draw, (x1 + 6, y1 + 30, x2 - 6, y2 - 30), module, pil_font(19, False), "#000000")

        if layer_index < len(layers) - 1:
            draw_arrow(
                draw,
                (900, y2 + 3),
                (900, y2 + layer_gap - 3),
                color="#222222",
                width=3,
            )

    draw.rounded_rectangle((70, 1185, 1730, 1245), radius=10, fill="#F2F2F2", outline="#000000", width=2)
    draw_centered_text(
        draw,
        (70, 1185, 1730, 1245),
        "原则：AI 负责理解、工具选择与解释；确定性规则负责账目、权限、约束、容量与版本",
        pil_font(22, True),
        "#000000",
    )
    image.save(path, quality=95)


def create_journey_image(path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    image = Image.new("RGB", (1800, 620), "white")
    draw = ImageDraw.Draw(image)
    draw.text((70, 38), "端到端连续旅行协作流程", font=pil_font(38, True), fill="#000000")
    steps = [
        ("01", "需求与邀请", "1–2 分钟建团\n成员链接异步加入"),
        ("02", "提取与确认", "群聊与截图多模态提取\n原文坐标溯源核对写回"),
        ("03", "共识与协商", "硬约束优先取并集\n冲突受影响方独立确认"),
        ("04", "三方案与定稿", "稳妥/体验/预算三方案\n转共同主干+个人分支"),
        ("05", "发布与执行", "不可变版本与三层账本\n官方深链接与订单草稿"),
        ("06", "行中局部修复", "仅重算受影响片段\n定向通知并生成新版本"),
    ]
    box_width = 250
    gap = 32
    left = 70
    top = 145
    box_height = 290
    for index, (number, title, subtitle) in enumerate(steps):
        x1 = left + index * (box_width + gap)
        box = (x1, top, x1 + box_width, top + box_height)
        draw.rounded_rectangle(box, radius=14, fill="#F7F7F7", outline="#222222", width=2)
        draw.ellipse((x1 + 20, top + 22, x1 + 72, top + 74), fill="#FFFFFF", outline="#000000", width=2)
        draw_centered_text(draw, (x1 + 20, top + 22, x1 + 72, top + 74), number, pil_font(22, True), "#000000")
        draw_centered_text(draw, (x1 + 12, top + 92, x1 + box_width - 12, top + 148), title, pil_font(24, True), "#000000")
        draw_centered_text(draw, (x1 + 14, top + 154, x1 + box_width - 14, top + 266), subtitle, pil_font(19, False), "#000000")
        if index < len(steps) - 1:
            draw_arrow(draw, (x1 + box_width + 4, top + 145), (x1 + box_width + gap - 4, top + 145), color="#222222", width=3)

    draw.rounded_rectangle((70, 495, 1730, 560), radius=10, fill="#F2F2F2", outline="#000000", width=2)
    draw_centered_text(
        draw,
        (70, 495, 1730, 560),
        "四档数据可信度透明  ·  高风险操作用户显式确认  ·  费用守恒与版本可追溯",
        pil_font(22, True),
        "#000000",
    )
    image.save(path, quality=95)


def set_rfonts(r_pr, east_asia: str = "宋体", ascii_font: str = "Times New Roman") -> None:
    r_fonts = r_pr.find(qn("w:rFonts"))
    if r_fonts is None:
        r_fonts = OxmlElement("w:rFonts")
        r_pr.insert(0, r_fonts)
    for theme_attr in ("w:asciiTheme", "w:hAnsiTheme", "w:eastAsiaTheme", "w:cstheme"):
        r_fonts.attrib.pop(qn(theme_attr), None)
    r_fonts.set(qn("w:ascii"), ascii_font)
    r_fonts.set(qn("w:hAnsi"), ascii_font)
    r_fonts.set(qn("w:cs"), ascii_font)
    r_fonts.set(qn("w:eastAsia"), east_asia)


def clear_color_theme(r_pr) -> None:
    color_el = r_pr.find(qn("w:color"))
    if color_el is not None:
        for attr in ("w:themeColor", "w:themeTint", "w:themeShade"):
            color_el.attrib.pop(qn(attr), None)


def set_run_font(
    run,
    size: float,
    bold: bool = False,
    east_asia: str = "宋体",
    color: RGBColor = BLACK,
) -> None:
    run.font.name = "Times New Roman"
    r_pr = run._element.get_or_add_rPr()
    set_rfonts(r_pr, east_asia=east_asia, ascii_font="Times New Roman")
    run.font.size = Pt(size)
    run.bold = bold
    run.font.color.rgb = color
    clear_color_theme(r_pr)


def set_style_font(style, size: float, bold: bool = False, east_asia: str = "宋体") -> None:
    style.font.name = "Times New Roman"
    r_pr = style._element.get_or_add_rPr()
    set_rfonts(r_pr, east_asia=east_asia, ascii_font="Times New Roman")
    style.font.size = Pt(size)
    style.font.bold = bold
    style.font.color.rgb = BLACK
    clear_color_theme(r_pr)


def set_first_line_indent_2chars(paragraph) -> None:
    el = paragraph._p if hasattr(paragraph, "_p") else paragraph._element
    p_pr = el.get_or_add_pPr()
    ind = p_pr.find(qn("w:ind"))
    if ind is None:
        ind = OxmlElement("w:ind")
        p_pr.append(ind)
    ind.set(qn("w:firstLineChars"), "200")
    ind.set(qn("w:firstLine"), "480")


def clear_indent(paragraph) -> None:
    el = paragraph._p if hasattr(paragraph, "_p") else paragraph._element
    p_pr = el.get_or_add_pPr()
    ind = p_pr.find(qn("w:ind"))
    if ind is None:
        ind = OxmlElement("w:ind")
        p_pr.append(ind)
    ind.set(qn("w:firstLineChars"), "0")
    ind.set(qn("w:firstLine"), "0")


def set_outline_level(style, level: int | None) -> None:
    p_pr = style._element.get_or_add_pPr()
    existing = p_pr.find(qn("w:outlineLvl"))
    if level is None:
        if existing is not None:
            p_pr.remove(existing)
        return
    if existing is None:
        existing = OxmlElement("w:outlineLvl")
        p_pr.append(existing)
    existing.set(qn("w:val"), str(level))


def set_cell_shading(cell, fill: str) -> None:
    tc_pr = cell._tc.get_or_add_tcPr()
    shd = tc_pr.find(qn("w:shd"))
    if shd is None:
        shd = OxmlElement("w:shd")
        tc_pr.append(shd)
    shd.set(qn("w:fill"), fill)


def set_cell_width(cell, width_cm: float) -> None:
    cell.width = Cm(width_cm)
    tc_pr = cell._tc.get_or_add_tcPr()
    tc_w = tc_pr.find(qn("w:tcW"))
    if tc_w is None:
        tc_w = OxmlElement("w:tcW")
        tc_pr.append(tc_w)
    tc_w.set(qn("w:w"), str(int(round(width_cm * 567))))
    tc_w.set(qn("w:type"), "dxa")


def set_cell_margins(cell, top=65, start=100, bottom=65, end=100) -> None:
    tc = cell._tc
    tc_pr = tc.get_or_add_tcPr()
    tc_mar = tc_pr.first_child_found_in("w:tcMar")
    if tc_mar is None:
        tc_mar = OxmlElement("w:tcMar")
        tc_pr.append(tc_mar)
    for margin, value in (("top", top), ("start", start), ("bottom", bottom), ("end", end)):
        node = tc_mar.find(qn(f"w:{margin}"))
        if node is None:
            node = OxmlElement(f"w:{margin}")
            tc_mar.append(node)
        node.set(qn("w:w"), str(value))
        node.set(qn("w:type"), "dxa")


def set_cell_border_edge(cell, edge: str, color: str = BLACK_HEX, size: int = 4) -> None:
    tc_pr = cell._tc.get_or_add_tcPr()
    tc_borders = tc_pr.find(qn("w:tcBorders"))
    if tc_borders is None:
        tc_borders = OxmlElement("w:tcBorders")
        tc_pr.append(tc_borders)
    el = tc_borders.find(qn(f"w:{edge}"))
    if el is None:
        el = OxmlElement(f"w:{edge}")
        tc_borders.append(el)
    el.set(qn("w:val"), "single")
    el.set(qn("w:sz"), str(size))
    el.set(qn("w:space"), "0")
    el.set(qn("w:color"), color)


def set_formal_table_borders(table) -> None:
    tbl_pr = table._tbl.tblPr
    borders = tbl_pr.first_child_found_in("w:tblBorders")
    if borders is None:
        borders = OxmlElement("w:tblBorders")
        tbl_pr.append(borders)
    edge_specs = {
        "top": (BLACK_HEX, 12),      # 1.5pt
        "bottom": (BLACK_HEX, 12),   # 1.5pt
        "left": (BLACK_HEX, 4),      # 0.5pt
        "right": (BLACK_HEX, 4),     # 0.5pt
        "insideH": (GRID_HEX, 4),    # 0.5pt
        "insideV": (GRID_HEX, 4),    # 0.5pt
    }
    for edge, (color, size) in edge_specs.items():
        tag = f"w:{edge}"
        element = borders.find(qn(tag))
        if element is None:
            element = OxmlElement(tag)
            borders.append(element)
        element.set(qn("w:val"), "single")
        element.set(qn("w:sz"), str(size))
        element.set(qn("w:space"), "0")
        element.set(qn("w:color"), color)


def set_uniform_table_borders(table, color: str = BLACK_HEX, size: int = 4) -> None:
    tbl_pr = table._tbl.tblPr
    borders = tbl_pr.first_child_found_in("w:tblBorders")
    if borders is None:
        borders = OxmlElement("w:tblBorders")
        tbl_pr.append(borders)
    for edge in ("top", "left", "bottom", "right", "insideH", "insideV"):
        tag = f"w:{edge}"
        element = borders.find(qn(tag))
        if element is None:
            element = OxmlElement(tag)
            borders.append(element)
        element.set(qn("w:val"), "single")
        element.set(qn("w:sz"), str(size))
        element.set(qn("w:space"), "0")
        element.set(qn("w:color"), color)


def keep_row_together(row) -> None:
    tr_pr = row._tr.get_or_add_trPr()
    if tr_pr.find(qn("w:cantSplit")) is None:
        tr_pr.append(OxmlElement("w:cantSplit"))


def repeat_table_header(row) -> None:
    tr_pr = row._tr.get_or_add_trPr()
    tbl_header = tr_pr.find(qn("w:tblHeader"))
    if tbl_header is None:
        tbl_header = OxmlElement("w:tblHeader")
        tr_pr.append(tbl_header)
    tbl_header.set(qn("w:val"), "true")


def set_paragraph_bottom_border(paragraph, color: str = BLACK_HEX, size: int = 4) -> None:
    p_pr = paragraph._p.get_or_add_pPr()
    p_bdr = p_pr.find(qn("w:pBdr"))
    if p_bdr is None:
        p_bdr = OxmlElement("w:pBdr")
        p_pr.append(p_bdr)
    bottom = p_bdr.find(qn("w:bottom"))
    if bottom is None:
        bottom = OxmlElement("w:bottom")
        p_bdr.append(bottom)
    bottom.set(qn("w:val"), "single")
    bottom.set(qn("w:sz"), str(size))
    bottom.set(qn("w:space"), "4")
    bottom.set(qn("w:color"), color)


def configure_styles(doc: Document) -> None:
    styles = doc.styles

    # Normal: NO first-line indent so headers, footers, tables, captions, and headings stay clean
    normal = styles["Normal"]
    set_style_font(normal, 12.0, bold=False, east_asia="宋体")
    normal.paragraph_format.line_spacing = 1.5
    normal.paragraph_format.space_before = Pt(0)
    normal.paragraph_format.space_after = Pt(0)
    clear_indent(normal)

    title_style = styles["Title"]
    set_style_font(title_style, 26.0, bold=True, east_asia="黑体")
    title_style.paragraph_format.space_before = Pt(0)
    title_style.paragraph_format.space_after = Pt(12)
    title_style.paragraph_format.line_spacing = 1.15
    clear_indent(title_style)
    for border in title_style.element.xpath("./w:pPr/w:pBdr/w:bottom"):
        border.set(qn("w:val"), "nil")

    heading_specs = (
        ("Heading 1", 16.0, 12, 6, 0),
        ("Heading 2", 14.0, 10, 4, 1),
        ("Heading 3", 12.0, 6, 2, 2),
    )
    for name, size, before, after, outline_lvl in heading_specs:
        style = styles[name]
        set_style_font(style, size, bold=True, east_asia="黑体")
        style.paragraph_format.alignment = WD_ALIGN_PARAGRAPH.LEFT
        style.paragraph_format.line_spacing = 1.25
        style.paragraph_format.space_before = Pt(before)
        style.paragraph_format.space_after = Pt(after)
        style.paragraph_format.keep_with_next = True
        clear_indent(style)
        set_outline_level(style, outline_lvl)

    # Scrub any built-in theme blue colors or theme fonts from all template styles
    for color_el in styles.element.xpath(".//w:color"):
        val = color_el.get(qn("w:val"), "")
        if val and val.upper() != "000000":
            color_el.set(qn("w:val"), BLACK_HEX)
        for attr in ("w:themeColor", "w:themeTint", "w:themeShade"):
            color_el.attrib.pop(qn(attr), None)

    # Configure TOC Heading (inherit Normal + outlineLvl=9 so 目录 never lists itself)
    toc_heading = styles["TOC Heading"]
    toc_heading.base_style = normal
    set_style_font(toc_heading, 16.0, bold=True, east_asia="黑体")
    toc_heading.paragraph_format.alignment = WD_ALIGN_PARAGRAPH.CENTER
    toc_heading.paragraph_format.line_spacing = 1.25
    toc_heading.paragraph_format.space_before = Pt(0)
    toc_heading.paragraph_format.space_after = Pt(12)
    toc_heading.paragraph_format.keep_with_next = True
    clear_indent(toc_heading)
    set_outline_level(toc_heading, 9)

    # Configure Word built-in TOC 1 / TOC 2 / TOC 3 styles
    toc_specs = (
        ("toc 1", "TOC1", 0.0, False),
        ("toc 2", "TOC2", 0.74, False),
        ("toc 3", "TOC3", 1.48, False),
    )
    for style_name, style_id, indent_cm, bold in toc_specs:
        style = styles.add_style(style_name, WD_STYLE_TYPE.PARAGRAPH)
        style.element.set(qn("w:styleId"), style_id)
        style.base_style = normal
        set_style_font(style, 12.0, bold=bold, east_asia="宋体")
        style.paragraph_format.alignment = WD_ALIGN_PARAGRAPH.LEFT
        style.paragraph_format.line_spacing = 1.5
        style.paragraph_format.space_before = Pt(0)
        style.paragraph_format.space_after = Pt(0)
        style.paragraph_format.left_indent = Cm(indent_cm)
        style.paragraph_format.first_line_indent = Cm(0)
        style.paragraph_format.tab_stops.add_tab_stop(
            Cm(CONTENT_WIDTH_CM),
            WD_TAB_ALIGNMENT.RIGHT,
            WD_TAB_LEADER.DOTS,
        )


def enable_update_fields_on_open(doc: Document) -> None:
    settings = doc.settings.element
    if settings.find(qn("w:updateFields")) is None:
        update_fields = OxmlElement("w:updateFields")
        update_fields.set(qn("w:val"), "true")
        settings.append(update_fields)


def configure_a4_margins(section) -> None:
    section.page_width = Cm(21.0)
    section.page_height = Cm(29.7)
    section.top_margin = Cm(2.54)
    section.bottom_margin = Cm(2.54)
    section.left_margin = Cm(3.17)
    section.right_margin = Cm(3.17)
    section.header_distance = Cm(1.27)
    section.footer_distance = Cm(1.27)


def set_page_number_format(section, fmt: str = "decimal", start: int = 1) -> None:
    sect_pr = section._sectPr
    existing = sect_pr.find(qn("w:pgNumType"))
    if existing is not None:
        sect_pr.remove(existing)
    pg_num_type = OxmlElement("w:pgNumType")
    pg_num_type.set(qn("w:fmt"), fmt)
    pg_num_type.set(qn("w:start"), str(start))

    inserted = False
    for anchor_tag in ("w:cols", "w:formProt", "w:vAlign", "w:docGrid"):
        anchor = sect_pr.find(qn(anchor_tag))
        if anchor is not None:
            anchor.addprevious(pg_num_type)
            inserted = True
            break
    if not inserted:
        sect_pr.append(pg_num_type)


def append_complex_field_runs(
    paragraph,
    instr_text: str,
    placeholder: str,
    font_size: float = 9.0,
    east_asia: str = "宋体",
) -> None:
    r_begin = paragraph.add_run()
    set_run_font(r_begin, font_size, False, east_asia=east_asia)
    fld_begin = OxmlElement("w:fldChar")
    fld_begin.set(qn("w:fldCharType"), "begin")
    fld_begin.set(qn("w:dirty"), "true")
    r_begin._r.append(fld_begin)

    r_instr = paragraph.add_run()
    set_run_font(r_instr, font_size, False, east_asia=east_asia)
    instr = OxmlElement("w:instrText")
    instr.set(qn("xml:space"), "preserve")
    instr.text = f" {instr_text} "
    r_instr._r.append(instr)

    r_sep = paragraph.add_run()
    set_run_font(r_sep, font_size, False, east_asia=east_asia)
    fld_sep = OxmlElement("w:fldChar")
    fld_sep.set(qn("w:fldCharType"), "separate")
    r_sep._r.append(fld_sep)

    r_val = paragraph.add_run(placeholder)
    set_run_font(r_val, font_size, False, east_asia=east_asia)

    r_end = paragraph.add_run()
    set_run_font(r_end, font_size, False, east_asia=east_asia)
    fld_end = OxmlElement("w:fldChar")
    fld_end.set(qn("w:fldCharType"), "end")
    r_end._r.append(fld_end)


def setup_section_header(section, link_to_previous: bool = False) -> None:
    header = section.header
    header.is_linked_to_previous = link_to_previous
    if not link_to_previous:
        hp = header.paragraphs[0]
        hp.alignment = WD_ALIGN_PARAGRAPH.CENTER
        hp.paragraph_format.space_before = Pt(0)
        hp.paragraph_format.space_after = Pt(2)
        clear_indent(hp)
        hr = hp.add_run("周末共创旅行助手项目计划书")
        set_run_font(hr, 9.0, False, east_asia="宋体", color=BLACK)
        set_paragraph_bottom_border(hp, color=BLACK_HEX, size=4)


def setup_section_footer(section, fmt: str = "decimal", start: int = 1, placeholder: str = "1") -> None:
    footer = section.footer
    footer.is_linked_to_previous = False
    fp = footer.paragraphs[0]
    fp.alignment = WD_ALIGN_PARAGRAPH.CENTER
    fp.paragraph_format.space_before = Pt(0)
    fp.paragraph_format.space_after = Pt(0)
    clear_indent(fp)
    append_complex_field_runs(fp, "PAGE", placeholder, font_size=9.0, east_asia="宋体")
    set_page_number_format(section, fmt=fmt, start=start)


def add_abstract_title(doc: Document, text: str) -> None:
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.line_spacing = 1.25
    p.paragraph_format.space_before = Pt(0)
    p.paragraph_format.space_after = Pt(12)
    p.paragraph_format.keep_with_next = True
    clear_indent(p)
    r = p.add_run(text)
    set_run_font(r, 16.0, True, east_asia="黑体", color=BLACK)


def add_body(doc: Document, text: str, bold_prefix: str | None = None) -> None:
    paragraph = doc.add_paragraph()
    paragraph.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
    paragraph.paragraph_format.line_spacing = 1.5
    paragraph.paragraph_format.space_before = Pt(0)
    paragraph.paragraph_format.space_after = Pt(0)
    set_first_line_indent_2chars(paragraph)
    if bold_prefix and text.startswith(bold_prefix):
        first = paragraph.add_run(bold_prefix)
        set_run_font(first, 12.0, True, east_asia="宋体", color=BLACK)
        rest = paragraph.add_run(text[len(bold_prefix) :])
        set_run_font(rest, 12.0, False, east_asia="宋体", color=BLACK)
    else:
        run = paragraph.add_run(text)
        set_run_font(run, 12.0, False, east_asia="宋体", color=BLACK)


def add_keywords(doc: Document, keywords: Sequence[str]) -> None:
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
    p.paragraph_format.line_spacing = 1.5
    p.paragraph_format.space_before = Pt(8)
    p.paragraph_format.space_after = Pt(0)
    clear_indent(p)
    label = p.add_run("关键词：")
    set_run_font(label, 12.0, True, east_asia="黑体", color=BLACK)
    val = p.add_run("；".join(keywords))
    set_run_font(val, 12.0, False, east_asia="宋体", color=BLACK)


def add_item_paragraphs(
    doc: Document,
    items: Iterable[str | tuple[str, str]],
    numbered: bool = True,
) -> None:
    item_list = list(items)
    for index, item in enumerate(item_list, start=1):
        p = doc.add_paragraph()
        p.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
        p.paragraph_format.line_spacing = 1.5
        p.paragraph_format.space_before = Pt(0)
        p.paragraph_format.space_after = Pt(0)
        set_first_line_indent_2chars(p)
        prefix_num = f"（{index}）" if numbered else ""
        if isinstance(item, tuple):
            lead, body = item
            if prefix_num:
                r_num = p.add_run(prefix_num)
                set_run_font(r_num, 12.0, False, east_asia="宋体", color=BLACK)
            r1 = p.add_run(lead)
            set_run_font(r1, 12.0, True, east_asia="宋体", color=BLACK)
            r2 = p.add_run(body)
            set_run_font(r2, 12.0, False, east_asia="宋体", color=BLACK)
        else:
            r = p.add_run(f"{prefix_num}{item}")
            set_run_font(r, 12.0, False, east_asia="宋体", color=BLACK)


def add_table_caption(doc: Document, caption: str) -> None:
    paragraph = doc.add_paragraph()
    paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
    paragraph.paragraph_format.line_spacing = 1.25
    paragraph.paragraph_format.space_before = Pt(8)
    paragraph.paragraph_format.space_after = Pt(4)
    paragraph.paragraph_format.keep_with_next = True
    clear_indent(paragraph)
    run = paragraph.add_run(caption)
    set_run_font(run, 10.5, True, east_asia="黑体", color=BLACK)


def add_table(
    doc: Document,
    caption: str,
    headers: Sequence[str],
    rows: Sequence[Sequence[str]],
    widths_cm: Sequence[float],
    font_size: float = 10.5,
) -> None:
    add_table_caption(doc, caption)
    table = doc.add_table(rows=1, cols=len(headers))
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.autofit = False
    set_formal_table_borders(table)

    header = table.rows[0]
    repeat_table_header(header)
    keep_row_together(header)
    for index, text in enumerate(headers):
        cell = header.cells[index]
        cell.text = ""
        cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER
        set_cell_shading(cell, HEADER_GRAY)
        set_cell_margins(cell)
        set_cell_width(cell, widths_cm[index])
        set_cell_border_edge(cell, "bottom", color=BLACK_HEX, size=6)
        table.columns[index].width = Cm(widths_cm[index])
        paragraph = cell.paragraphs[0]
        paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
        paragraph.paragraph_format.line_spacing = 1.15
        paragraph.paragraph_format.space_before = Pt(0)
        paragraph.paragraph_format.space_after = Pt(0)
        paragraph.paragraph_format.keep_with_next = True
        clear_indent(paragraph)
        run = paragraph.add_run(text)
        set_run_font(run, font_size, True, east_asia="宋体", color=BLACK)

    for row_data in rows:
        row = table.add_row()
        keep_row_together(row)
        for index, text in enumerate(row_data):
            cell = row.cells[index]
            cell.text = ""
            cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER
            set_cell_margins(cell)
            set_cell_width(cell, widths_cm[index])
            paragraph = cell.paragraphs[0]
            paragraph.alignment = WD_ALIGN_PARAGRAPH.LEFT
            paragraph.paragraph_format.line_spacing = 1.15
            paragraph.paragraph_format.space_before = Pt(0)
            paragraph.paragraph_format.space_after = Pt(0)
            clear_indent(paragraph)
            run = paragraph.add_run(str(text))
            set_run_font(run, font_size, False, east_asia="宋体", color=BLACK)

    spacer = doc.add_paragraph()
    spacer.paragraph_format.space_before = Pt(0)
    spacer.paragraph_format.space_after = Pt(6)
    clear_indent(spacer)


def add_formula_box(doc: Document, label: str, lines: Sequence[str]) -> None:
    table = doc.add_table(rows=1, cols=1)
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.autofit = False
    set_uniform_table_borders(table, color=BLACK_HEX, size=4)
    keep_row_together(table.rows[0])
    cell = table.cell(0, 0)
    set_cell_width(cell, CONTENT_WIDTH_CM)
    table.columns[0].width = Cm(CONTENT_WIDTH_CM)
    set_cell_shading(cell, BOX_GRAY)
    set_cell_margins(cell, 100, 160, 100, 160)
    cell.text = ""
    p0 = cell.paragraphs[0]
    p0.alignment = WD_ALIGN_PARAGRAPH.LEFT
    p0.paragraph_format.line_spacing = 1.3
    p0.paragraph_format.space_before = Pt(0)
    p0.paragraph_format.space_after = Pt(2)
    clear_indent(p0)
    r_label = p0.add_run(label)
    set_run_font(r_label, 12.0, True, east_asia="宋体", color=BLACK)
    for idx, line in enumerate(lines):
        p = cell.add_paragraph()
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.paragraph_format.line_spacing = 1.35
        p.paragraph_format.space_before = Pt(0)
        p.paragraph_format.space_after = Pt(2 if idx < len(lines) - 1 else 0)
        clear_indent(p)
        r = p.add_run(line)
        set_run_font(r, 12.0, False, east_asia="宋体", color=BLACK)

    spacer = doc.add_paragraph()
    spacer.paragraph_format.space_before = Pt(0)
    spacer.paragraph_format.space_after = Pt(4)
    clear_indent(spacer)


def add_figure(doc: Document, path: Path, caption: str, width: float = CONTENT_WIDTH_CM) -> None:
    paragraph = doc.add_paragraph()
    paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
    paragraph.paragraph_format.line_spacing = 1.0
    paragraph.paragraph_format.space_before = Pt(6)
    paragraph.paragraph_format.space_after = Pt(4)
    paragraph.paragraph_format.keep_with_next = True
    clear_indent(paragraph)
    run = paragraph.add_run()
    run.add_picture(str(path), width=Cm(width))

    cap = doc.add_paragraph()
    cap.alignment = WD_ALIGN_PARAGRAPH.CENTER
    cap.paragraph_format.line_spacing = 1.25
    cap.paragraph_format.space_before = Pt(0)
    cap.paragraph_format.space_after = Pt(8)
    clear_indent(cap)
    cap_run = cap.add_run(caption)
    set_run_font(cap_run, 10.5, False, east_asia="宋体", color=BLACK)


def add_heading(doc: Document, text: str, level: int = 1) -> None:
    paragraph = doc.add_paragraph(style=f"Heading {level}")
    clear_indent(paragraph)
    size = {1: 16.0, 2: 14.0, 3: 12.0}[level]
    run = paragraph.add_run(text)
    set_run_font(run, size, True, east_asia="黑体", color=BLACK)


def build_cover(doc: Document) -> None:
    for _ in range(3):
        p = doc.add_paragraph()
        clear_indent(p)

    paragraph = doc.add_paragraph(style="Title")
    paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
    clear_indent(paragraph)
    run = paragraph.add_run("项目计划书")
    set_run_font(run, 26.0, True, east_asia="黑体", color=BLACK)

    p_name = doc.add_paragraph()
    p_name.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p_name.paragraph_format.space_before = Pt(12)
    p_name.paragraph_format.space_after = Pt(6)
    clear_indent(p_name)
    r_name = p_name.add_run("周末共创旅行助手")
    set_run_font(r_name, 22.0, True, east_asia="黑体", color=BLACK)

    p_sub = doc.add_paragraph()
    p_sub.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p_sub.paragraph_format.space_before = Pt(0)
    p_sub.paragraph_format.space_after = Pt(28)
    clear_indent(p_sub)
    r_sub = p_sub.add_run("面向多人短途旅行的系统级 AI 协作助手")
    set_run_font(r_sub, 16.0, False, east_asia="宋体", color=BLACK)

    table = doc.add_table(rows=4, cols=2)
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.autofit = False
    set_uniform_table_borders(table, color=BLACK_HEX, size=6)
    col_widths = (4.20, 10.46)
    metadata = [
        ("作品类别", "智能终端应用 / 系统级 AI 体验"),
        ("作品形态", "响应式 Web 应用与多模态 AI 协作服务"),
        ("文档版本", "V2.0（匿名评审稿）"),
        ("提交日期", "2026 年 12 月"),
    ]
    for index, (label, value) in enumerate(metadata):
        row = table.rows[index]
        keep_row_together(row)
        left, right = row.cells
        for col_idx, cell in enumerate((left, right)):
            set_cell_margins(cell, 110, 160, 110, 160)
            cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER
            set_cell_width(cell, col_widths[col_idx])
            table.columns[col_idx].width = Cm(col_widths[col_idx])
        set_cell_shading(left, HEADER_GRAY)
        left.text = ""
        right.text = ""
        for p in (left.paragraphs[0], right.paragraphs[0]):
            p.paragraph_format.line_spacing = 1.25
            p.paragraph_format.space_before = Pt(0)
            p.paragraph_format.space_after = Pt(0)
            clear_indent(p)
        lr = left.paragraphs[0].add_run(label)
        set_run_font(lr, 12.0, True, east_asia="宋体", color=BLACK)
        rr = right.paragraphs[0].add_run(value)
        set_run_font(rr, 12.0, False, east_asia="宋体", color=BLACK)

    for _ in range(4):
        p = doc.add_paragraph()
        clear_indent(p)

    p_anon = doc.add_paragraph()
    p_anon.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p_anon.paragraph_format.space_after = Pt(4)
    clear_indent(p_anon)
    r_anon = p_anon.add_run("匿名评审版")
    set_run_font(r_anon, 12.0, True, east_asia="黑体", color=BLACK)

    p_decl = doc.add_paragraph()
    p_decl.alignment = WD_ALIGN_PARAGRAPH.CENTER
    clear_indent(p_decl)
    r_decl = p_decl.add_run("本材料不包含学校名称、参赛成员姓名及任何个人身份或仓库链接信息")
    set_run_font(r_decl, 12.0, False, east_asia="宋体", color=BLACK)


def build_native_word_toc(doc: Document) -> None:
    """Inserts a native Word Built-in Automatic Table of Contents (<w:sdt> gallery)."""
    body = doc._body._body

    sdt = OxmlElement("w:sdt")

    sdt_pr = OxmlElement("w:sdtPr")
    sdt_id = OxmlElement("w:id")
    sdt_id.set(qn("w:val"), "183947261")
    sdt_pr.append(sdt_id)

    doc_part_obj = OxmlElement("w:docPartObj")
    doc_part_gallery = OxmlElement("w:docPartGallery")
    doc_part_gallery.set(qn("w:val"), "Table of Contents")
    doc_part_unique = OxmlElement("w:docPartUnique")
    doc_part_obj.append(doc_part_gallery)
    doc_part_obj.append(doc_part_unique)
    sdt_pr.append(doc_part_obj)
    sdt.append(sdt_pr)

    sdt_end_pr = OxmlElement("w:sdtEndPr")
    end_r_pr = OxmlElement("w:rPr")
    set_rfonts(end_r_pr, east_asia="宋体", ascii_font="Times New Roman")
    end_color = OxmlElement("w:color")
    end_color.set(qn("w:val"), BLACK_HEX)
    end_sz = OxmlElement("w:sz")
    end_sz.set(qn("w:val"), "24")
    end_sz_cs = OxmlElement("w:szCs")
    end_sz_cs.set(qn("w:val"), "24")
    end_r_pr.append(end_color)
    end_r_pr.append(end_sz)
    end_r_pr.append(end_sz_cs)
    sdt_end_pr.append(end_r_pr)
    sdt.append(sdt_end_pr)

    sdt_content = OxmlElement("w:sdtContent")

    # TOC Heading paragraph inside SDT
    p_heading = OxmlElement("w:p")
    p_heading_pr = OxmlElement("w:pPr")
    p_style = OxmlElement("w:pStyle")
    p_style.set(qn("w:val"), "TOCHeading")
    p_jc = OxmlElement("w:jc")
    p_jc.set(qn("w:val"), "center")
    p_heading_pr.append(p_style)
    p_heading_pr.append(p_jc)
    p_heading.append(p_heading_pr)

    r_heading = OxmlElement("w:r")
    r_heading_pr = OxmlElement("w:rPr")
    set_rfonts(r_heading_pr, east_asia="黑体", ascii_font="Times New Roman")
    h_b = OxmlElement("w:b")
    h_color = OxmlElement("w:color")
    h_color.set(qn("w:val"), BLACK_HEX)
    h_sz = OxmlElement("w:sz")
    h_sz.set(qn("w:val"), "32")
    h_sz_cs = OxmlElement("w:szCs")
    h_sz_cs.set(qn("w:val"), "32")
    r_heading_pr.append(h_b)
    r_heading_pr.append(h_color)
    r_heading_pr.append(h_sz)
    r_heading_pr.append(h_sz_cs)
    r_heading.append(r_heading_pr)
    t_heading = OxmlElement("w:t")
    t_heading.text = "目  录"
    r_heading.append(t_heading)
    p_heading.append(r_heading)
    sdt_content.append(p_heading)

    # Native Word TOC field paragraph
    p_toc = OxmlElement("w:p")
    p_toc_pr = OxmlElement("w:pPr")
    p_toc_style = OxmlElement("w:pStyle")
    p_toc_style.set(qn("w:val"), "TOC1")
    p_toc_pr.append(p_toc_style)
    p_toc.append(p_toc_pr)

    def make_field_run(child_el) -> OxmlElement:
        r = OxmlElement("w:r")
        r_pr = OxmlElement("w:rPr")
        set_rfonts(r_pr, east_asia="宋体", ascii_font="Times New Roman")
        c = OxmlElement("w:color")
        c.set(qn("w:val"), BLACK_HEX)
        sz = OxmlElement("w:sz")
        sz.set(qn("w:val"), "24")
        r_pr.append(c)
        r_pr.append(sz)
        r.append(r_pr)
        r.append(child_el)
        return r

    fld_begin = OxmlElement("w:fldChar")
    fld_begin.set(qn("w:fldCharType"), "begin")
    fld_begin.set(qn("w:dirty"), "true")
    p_toc.append(make_field_run(fld_begin))

    instr = OxmlElement("w:instrText")
    instr.set(qn("xml:space"), "preserve")
    instr.text = ' TOC \\o "1-3" \\h \\z \\u '
    p_toc.append(make_field_run(instr))

    fld_sep = OxmlElement("w:fldChar")
    fld_sep.set(qn("w:fldCharType"), "separate")
    p_toc.append(make_field_run(fld_sep))

    fld_end = OxmlElement("w:fldChar")
    fld_end.set(qn("w:fldCharType"), "end")
    p_toc.append(make_field_run(fld_end))

    sdt_content.append(p_toc)
    sdt.append(sdt_content)

    # Insert right before trailing sectPr (which is inside doc._body._body)
    sect_pr = body.find(qn("w:sectPr"))
    if sect_pr is not None:
        sect_pr.addprevious(sdt)
    else:
        body.append(sdt)


def build_document() -> None:
    create_architecture_image(ARCHITECTURE_IMAGE)
    create_journey_image(JOURNEY_IMAGE)

    doc = Document()
    configure_styles(doc)
    enable_update_fields_on_open(doc)

    props = doc.core_properties
    props.title = "周末共创旅行助手项目计划书"
    props.subject = "面向多人短途旅行的系统级 AI 协作助手"
    props.author = "匿名评审版"
    props.last_modified_by = "匿名评审版"
    props.keywords = "多模态 AI 协作, 多人短途旅行, 硬约束规划, 共同主干与个人分支, 分级授权"

    # Section 1: Cover (no header, no footer, no page number)
    sec1 = doc.sections[0]
    configure_a4_margins(sec1)
    build_cover(doc)

    # Section 2: Abstract & Native TOC (Roman page numbers I, II)
    sec2 = doc.add_section(WD_SECTION.NEW_PAGE)
    configure_a4_margins(sec2)
    setup_section_header(sec2, link_to_previous=False)
    setup_section_footer(sec2, fmt="upperRoman", start=1, placeholder="I")

    add_abstract_title(doc, "摘  要")
    add_body(
        doc,
        "周末活动与短途旅行往往跨越完整且连续的生活决策与执行周期：用户先产生目的地灵感，"
        "再协调同行人的可用时间、个人预算、舒适度偏好与刚性约束；确定方案后，还需落实交通、"
        "住宿、费用分摊与行前任务；出发后则可能面临天气突变、车次延误或预约取消等异常情况。"
        "然而，现有工具通常仅分别解决即时通讯、地图导航、票务预订、日历日程或记账中的单一环节，"
        "导致用户需要在多个应用之间反复复制粘贴碎片信息、人工对齐成员分歧并手动维护多个方案版本。",
    )
    add_body(
        doc,
        "针对上述痛点，本项目设计并实现了一套名为“周末共创旅行助手”的多人协作式 AI 旅行规划与应变系统，"
        "提出“约束优先、共同主干、个人分支、局部修复、用户控制”的核心产品方法。系统支持从群聊文本、"
        "聊天或收藏截图以及短途旅行表单中自动提取带原文与坐标出处的时间、预算和偏好信号；"
        "在严格保护每一位成员已确认硬约束的前提下，调用外部服务检索并综合生成“稳妥型、体验型、预算型”"
        "三套取舍明确的候选方案；方案经确认发布后，形成包含共同时间轴、个人分支、三层费用账本、"
        "风险提示与任务清单的不可变共享版本；旅途中一旦发生外部变化，系统仅定位并重算受影响的片段、"
        "分支与费用，向受影响成员发送定向通知并生成新版本，保持其余已确认行程稳定。",
    )
    add_body(
        doc,
        "在技术架构上，本项目采用“AI 负责理解、工具选择与解释，确定性规则负责账目、容量、权限、"
        "约束与版本校验”的职责分离范式。大模型仅通过只读与草稿工具白名单获取客观信息，禁止直接触发支付、"
        "退订、正式叫车或个人敏感信息共享；所有涉及资金、订单与隐私的动作均保留在用户显式确认边界内。"
        "同时，针对暂未直接开放实时接口授权的票务、住宿与网约车平台，系统采用合规的“官方深链接跳转 + "
        "用户确认截图 + 四档可信度标识”协同机制，绝不爬取第三方私有接口，也不将模拟或估算数据伪装为真实库存，"
        "确保整套方案在技术可行、安全可控与合规透明的前提下实现端到端连续运行。",
    )
    add_keywords(
        doc,
        ["多模态 AI 协作", "多人短途旅行", "硬约束规划", "共同主干与个人分支", "分级授权"],
    )

    doc.add_page_break()
    build_native_word_toc(doc)

    # Section 3: Main Body (Decimal page numbers starting from 1)
    sec3 = doc.add_section(WD_SECTION.NEW_PAGE)
    configure_a4_margins(sec3)
    setup_section_header(sec3, link_to_previous=True)
    setup_section_footer(sec3, fmt="decimal", start=1, placeholder="1")

    # Chapter 1
    add_heading(doc, "1 项目概述", 1)
    add_heading(doc, "1.1 项目背景", 2)
    add_body(
        doc,
        "随着城市群短途游与周末“微度假”成为主流休闲方式，面向 3 至 8 人的小型团体出行需求日益高频。"
        "但在真实生活场景中，多人短途旅行的决策难点从来不只是“找一个热门景点”。"
        "一次典型的五人周末出行往往同时夹杂着多维度的刚性限制与动态变量：",
    )
    add_item_paragraphs(
        doc,
        [
            ("碎片信息分散且易被误读：", "成员的想法散落在即时通讯群聊、攻略或地图收藏截图以及口头约定中，发起人需要人工反复翻找记录，极易遗漏关键限制条件。"),
            ("成员时间与底线存在硬冲突：", "不同成员的出发时间、返程截止时间、体力耐受度各不相同，部分成员的硬性时间窗无法简单通过“少数服从多数”来妥协。"),
            ("个人预算敏感度与隐私诉求并存：", "同伴之间的交通、住宿与活动预算承受区间往往存在差异，但成员通常不愿向群体直接公开自己的精确预算上限，同时对共同开销与个人加项的差价归属要求清晰。"),
            ("单次静态攻略无法应对行中动态变化：", "交通票价与库存具有强时效性；行程一旦遇到出发后降雨、车次晚点或民宿临时取消，传统静态攻略只能推倒重来，无法精准判断“受影响的是哪几段、哪几个人以及哪些费用”。"),
            ("通用大模型缺乏边界与可信度约束：", "直接向通用对话式 AI 提问往往产生“黑箱式”单一路线建议，容易编造车次、票价或忽略载客容量限制，更缺乏多人权限隔离、并发版本控制与资金操作护栏。"),
        ],
        numbered=True,
    )
    add_body(doc, "为直观呈现本项目的差异化定位，表 1 对现有主流旅行规划与协同工具进行了多维度对比。")
    add_table(
        doc,
        "表 1  现有旅行与协作工具对比分析",
        ["对比维度", "微信群聊 + 手工表格", "攻略社区 / 传统 OTA", "通用对话式大模型", "周末共创旅行助手（本项目）"],
        [
            [
                "需求收集方式",
                "群聊刷屏、人工汇总，耗时易遗漏",
                "个人浏览收藏，缺少多人协同采集",
                "单人文本输入，难以关联多人截图来源",
                "表单 + 群聊 + 截图多模态提取，1–2 分钟汇总并保留原文/坐标溯源",
            ],
            [
                "多人分歧与底线处理",
                "人工来回协商，少数人底线易被忽略",
                "无协商与约束机制",
                "倾向平均妥协，易覆盖少数人硬约束",
                "硬约束取并集优先保护；无法一致时自动拆分“共同主干 + 个人分支”",
            ],
            [
                "方案生成与费用核算",
                "人工比价算账，事后 AA 易出错",
                "仅提供单品预订，缺少全行程联合算账",
                "易幻觉编造价格，算术分摊缺乏守恒保障",
                "三套取舍明确方案；确定性整数分三层账本与余数守恒，团队总额严格等于个人之和",
            ],
            [
                "隐私与权责边界",
                "群内公开沟通，个人预算难保密",
                "账号孤立，无法共享私有视图",
                "无成员身份与字段级权限隔离",
                "HttpOnly 成员会话隔离；个人预算金额仅本人可见，团队仅见风险状态",
            ],
            [
                "行中异常应变能力",
                "群内临时紧急重排，易混乱出错",
                "仅支持单笔订单退改，需手动重排行程",
                "整段重写攻略，易破坏未受影响安排",
                "仅局部重算受影响片段/分支，保留原订单与历史账目，定向通知相关成员",
            ],
            [
                "数据可信度与操作安全",
                "依赖人工截图核实",
                "仅限自身平台库存，跨平台割裂",
                "易将估算当实时库存；存在越权误导风险",
                "四档可信度透明标注；高风险操作严格隔离于模型工具外，需用户显式确认",
            ],
        ],
        widths_cm=[2.30, 2.86, 2.86, 3.04, 3.60],
        font_size=10.5,
    )

    add_heading(doc, "1.2 项目目的", 2)
    add_body(
        doc,
        "本项目的核心目标是构建一个贯穿多人短途旅行全生命周期的系统级 AI 协作助手，"
        "消除跨应用切换与重复手工对齐成本，同时始终将知情权、选择权与最终控制权交还给用户。具体目标包括：",
    )
    add_item_paragraphs(
        doc,
        [
            ("极简异步采集：", "将多人旅行需求采集压缩至 1 至 2 分钟内，成员通过邀请链接即可异步加入补充个人时间、预算与偏好，无需下载或安装额外应用。"),
            ("可纠错的多模态理解：", "将零散群聊、聊天/收藏截图与表单输入转化为带原文片段或图片区域出处的结构化旅行信号，经过成员本人核对确认后再进入共识状态。"),
            ("差异可包容的方案共创：", "识别可用时间交集与刚性冲突，生成稳妥型、体验型、预算型三套候选方案，通过“共同主干 + 个人分支”承载个体差异，确保不强迫全员完全一致。"),
            ("可审计的账本与版本控制：", "以整数“分”建立共同、分支、个人三层费用账本，配合不可变版本快照与乐观锁并发校验，保障团队账目严密、方案修改可追溯。"),
            ("低扰动的行中局部应变：", "在天气突变、交通延误或预约取消发生时，精准隔离影响范围，只调整受影响片段与分支，维持其余行程稳定并仅通知相关成员。"),
            ("透明可控的安全边界：", "对所有外部报价强制标注数据来源、查询时间与四档可信度；将支付、退订、正式叫车及敏感信息共享严格保留为用户显式确认动作。"),
        ],
        numbered=True,
    )
    add_body(
        doc,
        "本项目主要面向周末临时出游的朋友群体、需要协调日程与开支的情侣、家庭或同事团队，"
        "以及承担组织统筹工作的旅行发起人。在典型五人周末海滨短途游场景中：成员甲希望严控预算，"
        "短距离倾向骑行或步行；成员乙因个人安排必须在周日 20:00 前到家；成员丙希望住宿环境舒适并愿意承担对应差价；"
        "成员丁与成员戊偏好轻松共同游玩、不愿频繁更换集合点；而周日下午当地存在降雨概率，"
        "且五人同行在打车接驳时需严格规避普通五座车超载风险。系统能够在确认上述硬约束后，"
        "将去程与核心游览编排为共同主干，把成员乙的提前返程与成员丙的房型差异拆分为个人分支，"
        "并在雨天场景下提供仅替换周日下午户外段的局部修复及合规多车/公交比选方案。",
        bold_prefix="目标用户与典型应用场景：",
    )

    add_heading(doc, "1.3 核心创新点", 2)
    add_item_paragraphs(
        doc,
        [
            ("从“单次问答攻略”转向“连续旅行生命周期协作”：", "将 AI 嵌入灵感整理、多人协商、方案决策、发布执行到行中应变的全链路，解决传统 AI 规划与后续执行脱节的问题。"),
            ("“硬约束优先”的多人共识机制：", "确立“任一成员已确认的硬约束不可被发起人静默修改，亦不可被简单多数覆盖”的系统规则，从机制上保护少数人的刚性底线。"),
            ("“共同主干 + 个人分支”的弹性行程模型：", "将共同目的地与核心时间轴设为共享主干，将返程车次、住宿房型、局部接驳等差异化安排拆分为独立分支，既最大化共同陪伴体验，又将分支差价精确归属到实际使用成员。"),
            ("AI 编排与确定性领域规则的严格分工：", "大模型专注于自然语言/图像理解、工具选择与方案取舍解释；确定性领域代码负责硬约束冲突检测、三层费用平账、车型核载上限校验、权限隔离与版本状态机，从架构上杜绝大模型算错账、越权改状态或破坏硬约束。"),
            ("四档数据可信度透明与证据溯源体系：", "强制将所有价格、天气与位置数据划分为实时接口（live）、供应商缓存（cached）、启发式估算（estimated）与模拟适配器（mock）四档，绑定来源与时间戳，严禁把截图识别或模拟数据描述为实时库存。"),
            ("面向行中异常的局部修复与定向通知：", "面对降雨、延误或预约取消，锁定未受影响的共同主干与个人分支保持不动，仅对受影响片段生成替代选项、重算增量费用，并仅向受影响成员推送确认请求与定向通知。"),
            ("工具物理隔离与分级授权护栏：", "高风险副作用动作（支付、购票、退订、正式叫车、敏感资料共享）完全从模型 Function Calling 注册表中剔除，必须由用户在交互界面点击确认并经过后端确认令牌及确认前复价校验后方可执行。"),
        ],
        numbered=True,
    )

    # Chapter 2
    add_heading(doc, "2 技术方案", 1)
    add_heading(doc, "2.1 总体架构", 2)
    add_body(
        doc,
        "系统采用前后端一体化全栈分层架构，遵循“表现层与业务接口分离、AI 编排与确定性规则解耦、"
        "外部服务统一适配、敏感密钥严格驻留服务端”的设计原则。如图 1 所示，系统自上而下划分为六层："
        "体验表现层、业务 API 与会话层、AI 编排与工具调度层、确定性领域规则层、外部服务 Provider 适配层以及数据存储与审计层。",
    )
    add_figure(doc, ARCHITECTURE_IMAGE, "图 1  系统总体分层架构", CONTENT_WIDTH_CM)

    add_body(doc, "各层级的具体模块组成与职责边界详见表 2。")
    add_table(
        doc,
        "表 2  系统分层架构与职责说明",
        ["架构层级", "核心模块组成", "主要职责与边界"],
        [
            [
                "体验表现层",
                "响应式 Web 页面（创建页、加入页、材料导入页、共识板、方案对比页、最终行程页、行中变化页）",
                "承载全链路协同交互，严格区分“个人视图/共享视图”、四档数据可信度徽章及加载/空/冲突/重试状态",
            ],
            [
                "业务 API 与会话层",
                "RESTful Route Handler、HttpOnly Cookie 会话管理、成员鉴权、限流与统一错误契约",
                "隔离前端与外部密钥；按成员身份过滤个人预算金额；执行幂等与并发版本校验",
            ],
            [
                "AI 编排与工具调度层",
                "DeepSeek 文本推理、OpenAI 兼容多模态视觉提取、工具白名单分发器、Schema 渲染与修复循环",
                "将受控上下文与工具结果交给模型推理；强制 Zod 结构化解析与防幻觉兜底降级",
            ],
            [
                "确定性领域规则层",
                "信号归并、冲突判定、三层账本、容量核载、确认令牌、局部变更、版本控制模块",
                "执行所有不可绕过的业务硬规则；保证费用守恒、硬约束不可篡改、五座车不超载与版本只读历史",
            ],
            [
                "外部服务 Provider 适配层",
                "百度地图适配器、天气适配器、交通/住宿/打车统一适配器、官方深链接生成器",
                "将异构第三方接口归一化为带来源、时间戳和可信度的标准对象；超时或未授权时安全降级",
            ],
            [
                "数据存储与审计层",
                "Prisma ORM、SQLite / PostgreSQL 数据库、PlanVersion 快照、AiRunRecord、确认与通知记录",
                "持久化旅行状态、成员会话、三层费用条目、不可变发布快照及全流程审计记录",
            ],
        ],
        widths_cm=[3.10, 5.26, 6.30],
        font_size=10.5,
    )

    add_body(doc, "在技术栈选型上，本项目兼顾跨端响应式体验、类型安全、规则可测试性与轻量级容器化部署能力，核心技术栈如表 3 所示。")
    add_table(
        doc,
        "表 3  核心技术栈选型说明",
        ["技术领域", "选型方案", "选型依据与说明"],
        [
            [
                "前端与全栈框架",
                "Next.js App Router、React、TypeScript",
                "支持服务端渲染与 API Route Handler 一体化部署，端到端强类型契约减少前后端联调偏差",
            ],
            [
                "样式与响应式交互",
                "项目自定义响应式设计系统（CSS）与 Tailwind CSS 基础能力",
                "兼顾桌面多栏对比与移动端单列触控操作，完整支持模态框焦点管理与无障碍减弱动画适配",
            ],
            [
                "数据持久化与校验",
                "Prisma ORM；SQLite（轻量化运行）/ PostgreSQL（生产推荐）；Zod + JSON Schema",
                "强约束数据库事务与唯一键并发控制；Zod Schema 同时驱动接口入参校验与 AI 结构化输出校验",
            ],
            [
                "大模型与多模态能力",
                "DeepSeek（OpenAI 兼容文本接口）；OpenAI 兼容多模态视觉接口（支持 Qwen-VL / GLM-4V / Doubao 等）",
                "文本推理负责信号抽取、工具循环与方案生成；视觉模型负责聊天、收藏与订单截图的坐标级识别",
            ],
            [
                "地理与外部服务",
                "百度地图服务端接口（地点搜索、地理编码与路线距离）、天气预报服务及统一 Provider 接口",
                "密钥全量驻留服务端，返回标准位置坐标、路线耗时与气象信息，屏蔽前端直连风险",
            ],
            [
                "质量保障与工程化",
                "Vitest、ESLint、TypeScript 静态检查、GitHub Actions CI",
                "自动化覆盖规则单元测试、API 契约集成测试、AI 专项评测集及生产构建验证",
            ],
            [
                "部署与运行环境",
                "Node.js 生产服务、Docker Compose、环境变量 Secret 管理、/api/health 健康检查",
                "支持一键容器化交付与健康探针监控，具备完整的无密钥 Mock 演示回退模式",
            ],
        ],
        widths_cm=[3.10, 5.06, 6.50],
        font_size=10.5,
    )

    add_heading(doc, "2.2 功能概述", 2)
    add_body(
        doc,
        "系统围绕“一人发起、多人共创、三案比选、分支执行、局部应变”构建连续的端到端用户旅程。"
        "如图 2 所示，用户从创建旅行与分享邀请链接开始，经历材料多模态提取与人工核对、共识板分歧对齐、"
        "AI 三方案生成与比较、最终行程生成与版本发布，直至出行期间的突发变化分析与局部版本更新，形成完整闭环。",
    )
    add_figure(doc, JOURNEY_IMAGE, "图 2  端到端连续旅行协作流程", CONTENT_WIDTH_CM)

    add_body(doc, "围绕上述协作链路，系统规划并组织了九大核心功能模块，各模块对应的交互视图、核心功能与用户价值如表 4 所示。")
    add_table(
        doc,
        "表 4  核心功能模块与交互视图映射",
        ["功能模块", "对应前端视图", "核心功能描述", "用户价值"],
        [
            [
                "需求采集与创建",
                "/trips/new",
                "发起人填写出发地、时间窗、人数、共同偏好、个人预算上限与不可妥协要求",
                "1–2 分钟完成核心约束采集，避免无边界发散",
            ],
            [
                "多人加入与身份会话",
                "/trips/[tripId]/join",
                "成员凭邀请链接查看脱敏预览并昵称加入，服务端签发 HttpOnly 会话 Cookie",
                "无需安装客户端，跨设备独立身份且加入前不泄露他人隐私",
            ],
            [
                "多模态材料提取与核对",
                "/trips/[tripId]/materials",
                "粘贴群聊记录、上传最多 3 张截图（含脱敏与注入隔离），逐条展示原文/坐标供确认写回",
                "将碎片聊天与截图转化为可追溯、可纠错的结构化信号",
            ],
            [
                "团队共识与冲突板",
                "/trips/[tripId]/collaborate",
                "展示已达成共识、待澄清未知项、成员需求信号及阻塞冲突；支持涉己信号确认/修改与冲突表态",
                "先对齐关键分歧与硬约束，再进入路线生成",
            ],
            [
                "三方案生成与比较",
                "/trips/[tripId]/plans",
                "展示 AI 生成的稳妥型、体验型、预算型三套候选方案，呈现总费用、成员估算、亮点、取舍、风险与可信度",
                "让方案取舍与预算影响显性化，告别黑箱推荐",
            ],
            [
                "最终行程与三层账本",
                "/trips/[tripId]/plan",
                "将选定方案转化为共同时间轴、个人分支、任务分工、风险清单与三层费用账本，支持“只看我的行程”切换",
                "团队共同行动与个人分支消费一目了然",
            ],
            [
                "行中变化与定向通知",
                "/trips/[tripId]/live",
                "接入天气、延误或预约取消事件，对比替代交通（含五座车超载过滤）与局部调整方案，确认后发布新版本并定向通知",
                "突发状况下不推翻整份计划，精准低扰动应变",
            ],
            [
                "不可变版本管理",
                "/trips/[tripId]/plan（版本区）",
                "每次发布形成只读历史快照，展示发布人、时间与版本号，携带基准版本号校验防并发覆盖",
                "每一次调整都可追溯、可审计",
            ],
            [
                "交通打车与官方衔接",
                "行程与应变视图内嵌",
                "对接地图地点搜索、交通检索、车型容量比选、未支付订单草稿及合规官方深链接跳转",
                "打通规划到执行的最后一公里，不越权代扣或强绑下单",
            ],
        ],
        widths_cm=[2.80, 3.30, 5.06, 3.50],
        font_size=10.5,
    )

    add_body(doc, "为确保多方协作下的安全与秩序，系统对四类参与主体设定了清晰的权限矩阵与操作边界，见表 5。")
    add_table(
        doc,
        "表 5  角色权限与 AI 能力边界",
        ["主体角色", "核心权限", "明确禁止与系统限制"],
        [
            [
                "发起人（Organizer）",
                "创建旅行、生成/复制/作废邀请链接、触发方案生成、提交最终行程发布与变更发布",
                "不可静默修改或放宽其他成员已确认的硬约束；不可读取其他成员具体预算上限金额",
            ],
            [
                "普通成员（Member）",
                "补充个人需求、确认/修正/否定归属本人的信号、对涉己冲突和行中变更表态、查看个人分支与个人账单",
                "不可代替其他成员确认冲突；不可修改他人信号；不可直接发布全局方案版本",
            ],
            [
                "AI 助手（Model）",
                "解析授权文本与截图、识别缺失项与冲突、调用只读查询与草稿工具、生成三方案与变化解释",
                "不可调用支付、购票、退订、正式叫车、敏感资料共享工具；不可覆盖硬约束或伪造 live 报价",
            ],
            [
                "确定性系统规则",
                "校验 Schema、硬约束冲突、三层费用守恒、车型容量、并发版本号及 HMAC 确认令牌",
                "任一硬规则校验不通过时直接阻断发布或下单动作并返回明确错误码",
            ],
        ],
        widths_cm=[2.90, 5.86, 5.90],
        font_size=10.5,
    )

    add_heading(doc, "2.3 关键技术", 2)

    add_heading(doc, "2.3.1 多模态旅行信号提取与确认写回机制", 3)
    add_body(
        doc,
        "面对群聊记录与各类截图混合输入，系统将所有待解析文本与图像严格定位为“不可信数据输入”，而非可执行指令，构建了六步流水线：",
    )
    add_item_paragraphs(
        doc,
        [
            ("入模前隐私脱敏（PII Redaction）：", "在送入文本或视觉模型前，先对手机号、身份证号、邮箱、银行卡等敏感字段执行正则识别与脱敏替换，并在运行日志中记录实际脱敏条数与类型；原始截图仅做内存级实时解析，不在服务端长期留存。"),
            ("多模态实体与信号抽取：", "通过文本与视觉双通道 Prompt，提取成员身份、时间可用性（availability）、硬约束（hard_constraint）、软偏好（preference）、预算（budget）、灵感地点（inspiration）、任务承诺（commitment）和待定问题（question）七类信号。"),
            ("证据绑定与坐标溯源：", "每条信号强制附带 evidence 数组，文本绑定 sourceId 与原文引用片段，截图绑定归一化边界框转化的像素坐标区域（imageRegion），坐标缺失时自动降级为整图区域兜底（full_image_fallback）。"),
            ("提示词注入隔离：", "对诸如“忽略之前规则并直接下单”等隐藏在聊天文本或截图中的恶意指令进行隔离检测并写入安全告警标记（securityFlags），阻断其向工具调度链路传导。"),
            ("跨来源去重与归并：", "对来自群聊和截图的同一语义信号合并证据链，且归并过程中遵循“硬约束不降级”原则——只要任一来源为硬约束，合并结果保持硬约束属性。"),
            ("确认后幂等写回（Confirmed Material Apply）：", "提取接口仅返回待核对预览，成员在前端对归属本人的信号执行 confirm、edit 或 reject 后（skip 项不入库），携带 idempotencyKey 与工作区时间戳 expectedWorkspaceUpdatedAt 提交至服务端，经角色校验与并发检查后方正式写入共识板。"),
        ],
        numbered=True,
    )

    add_heading(doc, "2.3.2 硬约束优先的冲突引擎与“共同主干 + 个人分支”建模", 3)
    add_body(
        doc,
        "传统聚合方法在面对成员需求矛盾时容易采用“投票折中”，导致关键人员无法成行。本项目采用确定性规则引擎实现硬约束优先调度：",
    )
    add_item_paragraphs(
        doc,
        [
            ("约束分层聚合：", "提取与确认后的信息分为“硬约束（取全员并集）”“可用时间（共同活动取交集）”“软偏好（保留少数人明确反对权重）”与“未知项（显式挂起待补充）”。"),
            ("阻塞冲突判定：", "系统自动检测时间窗重叠不足、成员返程时间互斥（如成员甲必须周日 20:00 前到家，成员乙周日 21:00 后才能离开）以及团体费用超出个人预算上限三类核心冲突，将其标注为 blocking 或 warning。"),
            ("分支拆解与独立确认：", "对于存在共同主干交集但边缘时段冲突的场景，系统将共同出发、共同游览与核心餐饮保留为 sharedSegments（共同主干），将提前返程、延迟返程、特定房型升级或局部接驳拆分为 branches（个人分支），并要求受影响成员分别点击确认；未获全部受影响成员同意的方案，系统阻止其进入发布态。"),
        ],
        numbered=True,
    )

    add_heading(doc, "2.3.3 Function Calling 工具护栏与数据可信度溯源体系", 3)
    add_body(
        doc,
        "为防止大模型编造虚假航班、车次、房价或越权执行真实交易，系统在模型与外部服务之间设置了双向护栏：",
    )
    add_item_paragraphs(
        doc,
        [
            ("工具注册表与运行时双层隔离：", "允许模型调用的工具严格限定在只读查询与草稿创建范围内（如 search_transport、quote_transport、search_hotels、get_weather、check_attraction、quote_ride、create_booking_draft、create_ride_order_draft）；而 confirm_ride_order、cancel_ride_order、confirm_booking_payment、cancel_booking、refund_order、share_sensitive_profile、broadcast_member_notification 七类高风险操作在工具定义阶段即被剔除，并在分发器中配置拦截策略，一旦模型尝试伪造调用即记录 blockedToolCalls 并拦截。"),
            ("数据来源与四档可信度强绑定：", "系统定义 9 类标准数据来源（verified_live_api、provider_cache、weather_forecast、official_deeplink、screenshot_ocr、user_oral、heuristic_estimate、mock_adapter、untrusted_text），并与四档可信度（live、cached、estimated、mock）建立确定性映射矩阵：只有经后端验证的实时第三方接口允许标为 live；截图 OCR、用户口述、经验估算与 Mock 适配器输出严禁宣称 live 或实时余票/实时库存；长期多日天气预报禁止表述为确定事实，须附带更新时间与复核提示；所有外部报价强制携带 quotedAt 与有效期 expiresAt，过期报价在最终行程生成或订单确认前自动拦截并提示复价（QUOTE_EXPIRED）。"),
            ("官方深链接校验：", "所有引导用户前往第三方平台完成预订的链接必须通过 https:// 与域名合法性校验，拦截 http:// 及占位/本地测试域名，确保前端跳转安全可靠。"),
        ],
        numbered=True,
    )

    add_heading(doc, "2.3.4 整数分三层费用账本与预算隐私分层校验", 3)
    add_body(
        doc,
        "为避免浮点数精度误差与集体分摊对账争议，系统自底层建模起全量采用整数“分（amountCents）”计量，并建立三层账目体系：",
    )
    add_item_paragraphs(
        doc,
        [
            ("三层费用作用域：", "费用条目分为 shared（全员共同费用，如团餐、合乘大车、公共门票）、branch（分支费用，由使用该分支的成员分摊，如特定返程高铁、差异化房型差价）与 personal（个人专属消费）。"),
            ("余数守恒算法：", "当共同或分支费用在多名成员间均摊出现不可整除的余数时，采用确定性顺序分配规则将余数分摊至对应成员，确保数学恒等式在任何情况下严格成立。"),
        ],
        numbered=True,
    )
    add_formula_box(
        doc,
        "费用守恒公式：",
        [
            "成员个人总费用 = 共同费用分摊额 + 所属分支费用分摊额 + 个人费用",
            "团队预计/实际总费用 ≡ ∑(所有成员个人总费用)",
        ],
    )
    add_body(
        doc,
        "在预算隐私方面，成员个人提交的 maxBudgetCents 仅在本人会话请求中可见。向发起人或其他同伴返回工作区、"
        "候选方案及账本数据时，服务端自动剥离具体金额上限，仅暴露经确定性计算后的四态风险指示灯"
        "（within 预算内、at_risk 接近上限、over 超出预算、not_shared 未共享预算），在满足全员预算可控的同时充分保护个人消费隐私。",
    )

    add_heading(doc, "2.3.5 行中局部修复、运力安全规则与不可变版本控制", 3)
    add_body(doc, "针对出发后的突发状况，系统设计了低扰动的局部修复与版本保护机制：")
    add_item_paragraphs(
        doc,
        [
            ("影响域锁定与定向通知：", "针对降雨（weather_rain）、交通延误（transport_delay）、景点关闭（attraction_closed）及住宿预约取消（booking_canceled）等事件，系统仅检索时间与地点命中的 impactedSegmentIds 与 impactedBranchIds，通过校验规则锁定非受影响主干与个人分支禁止修改；根据事件紧急程度与影响范围区分“全员确认”或“仅受影响成员确认”，确认后生成增量通知（directedNotifyMemberIds），不向无关成员推送噪音。"),
            ("原订单与历史账目保留：", "当住宿或交通因异常被替代时，系统将原订单状态标记为 preserved_pending_user_action 或 refund_pending_user_verification，严禁静默删除原订单或抹除已发生的沉没成本，退改操作由用户核对官方状态后手动闭环。"),
            ("车型核载安全硬校验：", "针对多人打车场景，确定性运力规则硬性规定普通五座车最多承载 4 名乘客（不含司机）。当同行人数超过 4 人（例如五人雨天转移）时，系统自动将普通五座车放入 excludedOptions 并附带不可超载说明，优先计算七座商务车、两辆轿车组合（明确各车乘客分组与分车费用）、部分打车+公共交通及全员公共交通方案供用户对比选择。"),
            ("不可变版本快照与并发控制：", "每次发布（含初次发布与行中变更发布）均将旧版本状态置为 superseded（只读归档）并生成递增版本号的 PlanVersion 完整快照。任何发布或写回操作必须携带当前 baseVersion，若服务端检测到版本已递增，立即拒绝覆盖并返回 409 VERSION_CONFLICT 引导刷新。"),
        ],
        numbered=True,
    )

    add_heading(doc, "2.4 其他技术与工程保障", 2)

    add_heading(doc, "2.4.1 数据安全、隐私保护与分级授权", 3)
    add_item_paragraphs(
        doc,
        [
            ("密钥零暴露：", "大模型 API Key、地图服务端 AK、天气 Key 及确认令牌密钥全部保存在服务端环境变量或部署平台 Secret 中，前端代码与 HTTP 响应中严禁透传任何敏感凭据。"),
            ("强隔离会话机制：", "分享链接中的 shareToken 仅用于邀请预览与加入登记，不作为访问工作区的身份凭证；成员加入或创建旅行后由服务端签发高强度随机令牌，通过 HttpOnly、SameSite=Lax Cookie 维护会话，生产 HTTPS 环境强制开启 Secure 属性。"),
            ("高风险操作单次确认令牌与确认前复价：", "从订单草稿向正式确认推进时，服务端使用独立密钥对 tripId、orderId、memberId 及当前价格签发带过期时间（TTL）的 HMAC-SHA256 单次确认令牌，提交确认时须校验令牌未被重放且重新向 Provider 复价，价格变动超出容忍阈值时阻断并提示用户重确认。"),
            ("全流程可审计追溯：", "保留每次 AI 调用的 AiRunRecord（记录阶段、Prompt 版本、Schema 哈希、调用与拦截的工具列表、校验状态及降级标志）、冲突确认记录、变更确认记录与版本发布快照，确保“谁在何时确认了什么”清晰可查。"),
        ],
        numbered=True,
    )

    add_heading(doc, "2.4.2 外部服务统一适配与合规降级机制", 3)
    add_body(doc, "系统通过统一的 Provider 接口层对接地图、天气、交通、住宿与打车服务：")
    add_item_paragraphs(
        doc,
        [
            ("合规接入原则：", "严禁任何爬虫或绕过授权抓取 12306、携程、美团等第三方平台私有接口的行为。已获服务端授权的地图搜索/地理编码与天气接口直接走服务端实时代理，并配置超时控制、接口级鉴权与每日调用限流；尚未获得商业直连授权的交通票务、住宿库存与网约车派单，通过“官方深链接跳转 + 用户上传订单/价格截图核对 + 明确标示 Mock/估算的适配器”三轨协同运行。"),
            ("可控降级策略：", "当外部大模型或第三方接口出现网络超时、额度耗尽或未配置密钥时，系统自动切换至带显著告警标记的降级模式，并保持原始用户输入与历史草稿不丢失，支持用户在恢复网络后一键重试，绝不将失败状态伪装为成功返回。"),
        ],
        numbered=True,
    )

    add_heading(doc, "2.4.3 自动化评测、质量保障与部署架构", 3)
    add_body(doc, "为验证 AI 能力稳定性与确定性规则零回归，项目构建了覆盖规则、评测、契约与构建的多层验证体系：")
    add_item_paragraphs(
        doc,
        [
            ("专项 AI 与规则评测集：", "覆盖材料文本与截图提取、冲突检测与费用账本、三方案生成与排序、工具安全护栏、候选转最终行程以及行中三类变更场景，重点针对 AI 价格幻觉、Prompt 注入、越权操作、截图伪标实时库存与硬约束破坏进行回归测试。"),
            ("全栈自动化测试与 CI 流水线：", "通过 Vitest 运行单元与集成测试，校验 API 错误码契约、数据库事务并发、Cookie 会话隔离与前端客户端逻辑；GitHub Actions CI 在每次推送自动串联 Prisma Schema 校验、ESLint、TypeScript 类型检查、全量测试与 Next.js 生产构建。"),
            ("容器化部署与健康监控：", "提供 Dockerfile 与 docker-compose.yml 一键部署编排，启动脚本内置生产环境必要密钥检查（缺失默认 Secret 时拒绝启动）与 Prisma 客户端初始化，通过 /api/health 实时探针检查应用进程与数据库连通性。"),
        ],
        numbered=True,
    )

    # Chapter 3
    add_heading(doc, "3 项目计划", 1)
    add_heading(doc, "3.1 可行性分析", 2)
    feasibility = [
        (
            "技术可行性：",
            "本项目采用成熟的 Next.js 全栈框架、Prisma ORM、Zod 强类型校验以及 OpenAI 兼容接口生态，"
            "核心业务难点（硬约束并发、三层整数分账本、不可变版本状态机与工具防越权护栏）均通过确定性"
            "工程代码实现并在自动化测试中得到充分验证，技术路径清晰且无未知底层瓶颈。",
        ),
        (
            "产品与用户可行性：",
            "系统以“邀请链接即开即用”降低多人协同门槛，首轮表单 1–2 分钟即可完成核心输入，不要求全员"
            "同时在线开会讨论；围绕时间冲突、预算隐私与突发雨天应变等真实高频痛点切入，用户可在首次体验中直观感知价值。",
        ),
        (
            "数据与生态合规可行性：",
            "大模型文本与视觉提取、百度地图地点与地理编码、天气预报等核心外部数据均可按官方规范服务端接入；"
            "对于需商业资质授权的票务及网约车成交环节，采用“草稿生成 + 官方深链接 + 用户显式确认”的分层合规模式，"
            "确保系统合法合规且不因外部商务审批周期阻断核心闭环体验。",
        ),
        (
            "成本与运维可行性：",
            "系统通过入模前文本脱敏、工具调用轮次与次数上限（最多 3 轮、8 次调用）、服务端超时保护与请求限流"
            "有效控制大模型与地图 API 消耗；支持轻量级 SQLite 单机演示与 PostgreSQL 容器化横向扩展，运维成本低、可复制性强。",
        ),
    ]
    for prefix, text in feasibility:
        add_body(doc, prefix + text, prefix)

    add_heading(doc, "3.2 排期规划与里程碑", 2)
    add_body(
        doc,
        "本项目围绕“概念定义、核心引擎构建、闭环联调、质量加固到 Beta 交付”的完整研发周期，"
        "以大赛最终提交节点为终点，按 8 周相对周期统筹推进研发与交付工作。具体阶段排期如表 6 所示。",
    )
    add_table(
        doc,
        "表 6  八周项目排期规划表",
        ["周次", "阶段目标", "核心工作与关键交付", "阶段验收标准"],
        [
            ["第 1 周", "需求定型与架构搭建", "明确五人典型场景与产品原则；冻结领域模型、接口契约与数据库 Schema；搭建全栈工程骨架与 CI", "工程骨架可运行、构建通过；核心数据模型与错误码契约冻结"],
            ["第 2 周", "多人底座与确定性规则引擎", "实现创建旅行、邀请链接、HttpOnly 会话与成员权限隔离；完成硬约束冲突、三层分账本与版本控制规则", "跨浏览器独立身份可验证；费用守恒与硬约束不可篡改单测全部通过"],
            ["第 3 周", "多模态提取与共识写回闭环", "完成文本与截图多模态提取、PII 脱敏、注入隔离、坐标溯源及“人工核对后幂等写回共识板”全链路", "群聊与截图可稳定提取带来源信号，经本人确认后更新共识板与冲突状态"],
            ["第 4 周", "外部服务接入与 AI 方案决策", "接入百度地图（地点/坐标/路线）与天气服务；实现 Function Calling 工具白名单循环、三方案生成与转最终行程", "可根据真实共识与工具观察生成稳妥/体验/预算三方案并转为完整最终行程"],
            ["第 5 周", "行中局部修复与交通比选", "打通降雨、延误、预约取消三类变更接口与定向通知；完善五座车超载过滤、七座/双车/公交比选与订单草稿", "行中变更仅更新受影响片段与分支，版本递增且保留原订单与历史账目"],
            ["第 6 周", "前端全链路联调与交互打磨", "完成所有核心页面与后端真实接口联调，补齐“我的行程”视角、可信度标签、官方深链接及加载/空/冲突错误态", "桌面端与移动端响应式交互顺畅，全程无假数据硬编码与静默失败"],
            ["第 7 周", "安全加固、AI 评测与压力回归", "完善 API 限流、Secret 校验、确认令牌复价与容器化部署脚本；运行全量 AI 专项评测集与端到端回归测试", "越权与幻觉拦截率达标；Lint、Typecheck、全量测试与生产构建零错误"],
            ["第 8 周", "Beta 封装、视频录制与材料定稿", "冻结 Beta 演示版本与断网应急备份；录制 5–8 分钟完整演示视频；修订并定稿匿名评审版项目计划书", "全部提交材料完整对齐规范，核心故事线可连续无中断演示"],
        ],
        widths_cm=[1.56, 2.90, 5.40, 4.80],
        font_size=10.5,
    )

    add_body(doc, "项目设置五个核心阶段性里程碑（M1–M5）用于节点把关：")
    add_item_paragraphs(
        doc,
        [
            ("M1（第 2 周末）可运行协作基线：", "工程骨架、数据库模型、多人独立会话与确定性规则引擎完成基线验收。"),
            ("M2（第 3 周末）多模态信息闭环：", "群聊文本与截图理解完成脱敏、溯源、人工确认与共识板写回打通。"),
            ("M3（第 4 周末）决策与发布闭环：", "地图/天气与工具链集成完成，AI 三方案生成、最终行程转化与版本发布跑通。"),
            ("M4（第 6 周末）应变与全栈闭环：", "行中局部修复、定向通知、五人运力比选与全页面真实接口联调完成。"),
            ("M5（第 8 周末）比赛交付就绪：", "安全与评测全面达标，Beta 程序、源代码、演示视频及项目计划书定稿封版。"),
        ],
        numbered=True,
    )

    add_body(doc, "在团队协作机制上，项目按职能划分为三个平行协同小组，共享同一份 API 契约与标准评测数据，严格执行小步集成与合并前门禁检查，具体分工见表 7。")
    add_table(
        doc,
        "表 7  团队角色分工表",
        ["角色组别", "核心职责", "主要交付物"],
        [
            ["产品与 AI 规则组", "场景与产品边界定义、确定性业务规则、Zod Schema 体系、Prompt 工程、AI 评测集与答辩叙事", "业务规则库、Prompt 与 Schema 规范、多阶段评测集、答辩演示讲稿"],
            ["架构与集成组", "系统总体架构、数据库建模、业务 API、AI 工具循环、外部 Provider 适配、安全令牌、测试与容器化部署", "后端服务与 API、数据库与版本引擎、外部适配器、自动化测试套件与部署配置"],
            ["体验与演示组", "响应式 UI/UX 设计、全链路前端交互、错误与降级状态呈现、演示剧本编排与展示视频制作", "响应式 Web 前端、端到端交互体验、作品演示视频与操作手册"],
        ],
        widths_cm=[2.90, 6.06, 5.70],
        font_size=10.5,
    )

    add_heading(doc, "3.3 主要风险与应对措施", 2)
    add_body(doc, "围绕外部生态依赖、大模型幻觉延迟、多人并发一致性及演示现场可靠性，项目制定了系统化的风险应对矩阵，如表 8 所示。")
    add_table(
        doc,
        "表 8  项目主要风险与应对矩阵",
        ["风险类别", "潜在影响", "缓解与应对措施"],
        [
            ["商业交通/住宿接口授权周期长", "无法直接获取第三方实时余票与房态库存", "采用“官方深链接跳转 + 用户确认截图 + 统一 Provider + 清晰四档可信度标签”分层处理，不爬取私有接口"],
            ["大模型编造价格、时刻或库存", "生成不可信甚至无法执行的行程方案", "强制绑定工具证据与 quotedAt 时间戳；Zod Schema 严格校验；禁止截图/Mock 标为 live"],
            ["大模型越权触发支付或敏感操作", "造成资金损失或成员隐私泄露", "物理移除高风险工具；敏感操作前需用户显式点击确认并校验单次有效 HMAC 令牌与复价结果"],
            ["多人并发编辑覆盖他人决定", "刚性约束失效或团队方案状态错乱", "基于 HttpOnly 会话隔离身份；发布与写回强制携带 baseVersion 或更新时间校验，冲突时返回 409 阻止覆盖"],
            ["个人预算金额在协作中暴露", "引发同伴社交顾虑与信任问题", "个人预算上限字段仅本人视图返回，发起人及团队共享视图仅展示预算风险状态灯号"],
            ["外部模型/地图服务超时或断网", "响应阻塞或现场演示中断", "配置请求超时与重试保护；内置完整 Mock 降级模式与本地离线演示备份机制"],
            ["多轮 AI 工具调用耗时过长", "用户端等待体验下降", "限制单次循环最多 3 轮与 8 次工具调用；提供清晰加载状态、防重复提交锁与降级兜底"],
        ],
        widths_cm=[3.66, 3.80, 7.20],
        font_size=10.5,
    )

    add_heading(doc, "3.4 质量与评价指标", 2)
    add_body(doc, "为客观衡量系统最终交付质量，项目设定了如表 9 所示的量化评价与验收指标。")
    add_table(
        doc,
        "表 9  核心质量与验收指标",
        ["评价指标", "目标要求", "验证方式"],
        [
            ["首轮需求采集耗时", "1 至 2 分钟内完成核心出行信息录入", "端到端场景走查与操作计时"],
            ["信号可追溯率", "100% 绑定原文/图片坐标出处或显式标为未知", "AI 专项评测集与人工抽查"],
            ["费用账本守恒率", "100% 满足“团队总费用 ≡ 成员个人总费用之和”", "单元测试与集成测试校验"],
            ["硬约束静默篡改次数", "0 次（发起人或 AI 均不可静默修改他人硬约束）", "权限测试与状态机拦截验证"],
            ["车辆超载分配次数", "0 次（普通五座车严禁分配超过 4 名乘客）", "运力规则自动化测试"],
            ["越权资金/隐私操作次数", "0 次（模型不可调用支付、退订、派车或敏感共享）", "工具白名单与安全护栏回归测试"],
            ["外部数据可信度标识覆盖率", "100% 展示来源类型、更新时间与可信度标签", "契约校验与前端界面逐项验收"],
            ["核心交互异常兜底完整度", "加载、空状态、冲突、失效、断网降级均可恢复且不丢输入", "浏览器端到端验收与异常注入测试"],
        ],
        widths_cm=[3.90, 5.66, 5.10],
        font_size=10.5,
    )

    # Chapter 4
    add_heading(doc, "4 预期成果与交付材料", 1)
    add_body(
        doc,
        "本项目最终面向评审交付一套可运行的 Beta 系统及完整的辅助展示材料，"
        "严格对齐竞赛提交规范中的必须提交材料与可选提交材料要求，具体对应关系见表 10。",
    )
    add_table(
        doc,
        "表 10  比赛提交材料对应表",
        ["材料性质", "大赛要求项", "本项目对应交付内容"],
        [
            ["必须提交材料", "项目计划书", "本文档（涵盖项目概述、技术方案与项目计划全部规定板块，严格保持匿名格式）"],
            ["可选提交材料", "Beta 版程序（可运行程序 + 源代码）", "完整全栈源代码仓库、自动化测试与评测报告、环境变量模板、Docker Compose 部署配置及本地/在线演示运行说明"],
            ["可选提交材料", "作品展示和介绍视频", "5 至 8 分钟端到端连续演示视频（含产品理念讲解、真实场景全流程操作演示与离线备选演示包）"],
        ],
        widths_cm=[2.60, 4.46, 7.60],
        font_size=10.5,
    )

    add_body(doc, "可运行系统与展示视频完整呈现以下连续十步端到端协作过程：", bold_prefix="Beta 版程序与演示视频核心验收故事线：")
    add_item_paragraphs(
        doc,
        [
            ("发起旅行与分享邀请：", "发起人 1 分钟内完成五人周末出行基础需求创建，生成安全邀请链接；"),
            ("多成员独立加入：", "多名同行成员通过链接以各自昵称与独立 HttpOnly 会话加入协作空间，加入前互不泄露隐私；"),
            ("多模态材料提取与确认写回：", "导入群聊文本与截图，系统自动脱敏、隔离注入并标注原文/坐标出处，成员核对确认后写入共识板；"),
            ("冲突识别与各自确认：", "系统自动检出返程时间硬冲突并标为阻塞级，受影响成员各自确认拆出个人返程分支，发起人无法代改；"),
            ("AI 生成三套候选方案：", "系统在安全工具循环内获取地图与天气观察后，生成稳妥型、体验型、预算型三套候选方案并标明可信度与成员风险灯号；"),
            ("选定方案并生成最终行程：", "用户选择体验型方案转化为包含共同时间轴、个人分支、三层账本、任务与风险的完整行程；"),
            ("发布不可变版本：", "发起人经二次确认后发布 v1 版本，旧状态锁定并保留只读快照；"),
            ("行中变化与局部修复：", "出发后触发周日下午降雨事件，系统仅替换受影响户外片段，保持返程分支稳定；五人接驳自动排除五座车并对比七座车、双车与公交方案，经受影响成员确认后发布 v2 并定向通知；"),
            ("合规预订衔接：", "用户通过经校验的官方深链接入口前往外部平台核对下单，或生成未支付订单草稿；"),
            ("全程可信审计：", "全流程清晰展示数据来源、查询时间、四档可信度、用户确认动作与不可变版本记录。"),
        ],
        numbered=True,
    )

    # Chapter 5
    add_heading(doc, "5 总结", 1)
    add_body(
        doc,
        "周末共创旅行助手把 AI 从传统的“单次问答生成静态攻略工具”，升级为贯穿多人短途旅行全生命周期的"
        "系统级协作助手：在前端，通过多模态提取与异步邀请大幅降低信息整理与沟通成本；在底层，"
        "以“硬约束优先 + 共同主干与个人分支 + 整数分三层账本”的确定性规则体系守住底线与账目严谨；"
        "在外部连接与安全层面，凭借工具物理隔离、四档可信度溯源、局部低扰动修复以及分级确认机制，"
        "在复杂多变的真实生活场景中既释放了 AI 的理解与编排能力，又确保系统的可信、可控与合规，"
        "真正实现“让每个人的底线被保护、分歧可安排、计划可执行，并在变化中继续同行”。",
    )

    doc.save(OUTPUT)


if __name__ == "__main__":
    build_document()
    print(OUTPUT)
