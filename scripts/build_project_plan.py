from __future__ import annotations

from pathlib import Path
from typing import Iterable, Sequence

from PIL import Image, ImageDraw, ImageFont
from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.table import WD_CELL_VERTICAL_ALIGNMENT, WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK, WD_LINE_SPACING
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Inches, Pt, RGBColor


ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "PROJECT_PLAN.docx"
ASSET_DIR = ROOT / "docs" / "project-plan"
ARCHITECTURE_IMAGE = ASSET_DIR / "architecture.png"
JOURNEY_IMAGE = ASSET_DIR / "journey.png"

NAVY = "17365D"
BLUE = "2F5597"
PALE_BLUE = "EAF0F8"
PALE_GRAY = "F2F2F2"
MID_GRAY = "D9D9D9"
TEXT = RGBColor(35, 35, 35)
MUTED = RGBColor(89, 89, 89)
WHITE = RGBColor(255, 255, 255)


def font_path(*candidates: str) -> str:
    for candidate in candidates:
        if Path(candidate).exists():
            return candidate
    raise FileNotFoundError("No Chinese font found")


FONT_REGULAR = font_path(
    "C:/Windows/Fonts/msyh.ttc",
    "C:/Windows/Fonts/msyh.ttf",
    "C:/Windows/Fonts/simhei.ttf",
)
FONT_BOLD = font_path(
    "C:/Windows/Fonts/msyhbd.ttc",
    "C:/Windows/Fonts/msyhbd.ttf",
    "C:/Windows/Fonts/simhei.ttf",
)


def pil_font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(FONT_BOLD if bold else FONT_REGULAR, size)


def draw_centered_text(
    draw: ImageDraw.ImageDraw,
    box: tuple[int, int, int, int],
    text: str,
    font: ImageFont.FreeTypeFont,
    fill: str = "#202020",
) -> None:
    left, top, right, bottom = box
    bbox = draw.multiline_textbbox((0, 0), text, font=font, spacing=10, align="center")
    width = bbox[2] - bbox[0]
    height = bbox[3] - bbox[1]
    draw.multiline_text(
        ((left + right - width) / 2, (top + bottom - height) / 2),
        text,
        font=font,
        fill=fill,
        spacing=10,
        align="center",
    )


def draw_arrow(
    draw: ImageDraw.ImageDraw,
    start: tuple[int, int],
    end: tuple[int, int],
    color: str = "#64748B",
    width: int = 4,
) -> None:
    draw.line([start, end], fill=color, width=width)
    x1, y1 = start
    x2, y2 = end
    if abs(x2 - x1) >= abs(y2 - y1):
        direction = 1 if x2 > x1 else -1
        points = [(x2, y2), (x2 - direction * 16, y2 - 8), (x2 - direction * 16, y2 + 8)]
    else:
        direction = 1 if y2 > y1 else -1
        points = [(x2, y2), (x2 - 8, y2 - direction * 16), (x2 + 8, y2 - direction * 16)]
    draw.polygon(points, fill=color)


def create_journey_image(path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    image = Image.new("RGB", (1800, 570), "white")
    draw = ImageDraw.Draw(image)
    draw.text((80, 45), "从灵感到执行：一条连续的旅行协作链路", font=pil_font(38, True), fill="#17365D")
    steps = [
        ("01", "需求与邀请", "表单、群聊、截图\n成员通过链接加入"),
        ("02", "共识与冲突", "硬约束、偏好、未知项\n受影响成员分别确认"),
        ("03", "AI 候选方案", "稳妥、体验、预算\n时间、费用、取舍与风险"),
        ("04", "执行与发布", "共同主干、个人分支\n费用、任务和版本"),
        ("05", "行中变化", "天气、延误、取消\n局部修复与定向通知"),
    ]
    box_width = 300
    gap = 52
    left = 70
    top = 165
    for index, (number, title, subtitle) in enumerate(steps):
        x1 = left + index * (box_width + gap)
        box = (x1, top, x1 + box_width, top + 255)
        draw.rounded_rectangle(box, radius=24, fill="#EAF0F8", outline="#92A8C8", width=3)
        draw.ellipse((x1 + 22, top + 22, x1 + 75, top + 75), fill="#2F5597")
        draw_centered_text(draw, (x1 + 22, top + 22, x1 + 75, top + 75), number, pil_font(25, True), "#FFFFFF")
        draw_centered_text(draw, (x1 + 15, top + 90, x1 + box_width - 15, top + 145), title, pil_font(29, True))
        draw_centered_text(draw, (x1 + 20, top + 150, x1 + box_width - 20, top + 235), subtitle, pil_font(22))
        if index < len(steps) - 1:
            draw_arrow(draw, (x1 + box_width + 8, top + 128), (x1 + box_width + gap - 8, top + 128))
    draw.rounded_rectangle((70, 470, 1730, 530), radius=18, fill="#F2F2F2")
    draw_centered_text(
        draw,
        (70, 470, 1730, 530),
        "数据来源透明  ·  用户显式确认  ·  共同主干与个人分支  ·  版本可追溯",
        pil_font(24, True),
        "#4B5563",
    )
    image.save(path, quality=95)


def create_architecture_image(path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    image = Image.new("RGB", (1800, 1120), "white")
    draw = ImageDraw.Draw(image)
    draw.text((80, 42), "系统总体架构", font=pil_font(40, True), fill="#17365D")

    layers = [
        (
            "体验层",
            ["需求表", "共识板", "方案比较", "最终行程", "现场变化"],
            "#EAF0F8",
        ),
        (
            "业务与 AI 编排层",
            ["身份与权限", "旅行 API", "AI 工具循环", "多模态提取", "版本状态机"],
            "#DDE7F5",
        ),
        (
            "确定性规则层",
            ["硬约束冲突", "费用账本", "方案评分", "容量校验", "确认令牌"],
            "#D5E2F1",
        ),
        (
            "Provider 与数据层",
            ["百度地图", "天气", "交通/住宿", "打车", "数据库/对象存储"],
            "#ECECEC",
        ),
    ]
    label_width = 250
    content_left = 330
    content_right = 1710
    top = 145
    layer_height = 180
    layer_gap = 38

    for layer_index, (label, modules, fill) in enumerate(layers):
        y1 = top + layer_index * (layer_height + layer_gap)
        y2 = y1 + layer_height
        draw.rounded_rectangle((70, y1, 1730, y2), radius=20, fill=fill, outline="#B8C2CC", width=3)
        draw.rounded_rectangle((88, y1 + 20, 300, y2 - 20), radius=16, fill="#FFFFFF", outline="#C8D0D8", width=2)
        draw_centered_text(draw, (88, y1 + 20, 300, y2 - 20), label, pil_font(25, True))
        module_gap = 18
        usable = content_right - content_left
        module_width = int((usable - module_gap * (len(modules) - 1)) / len(modules))
        for module_index, module in enumerate(modules):
            x1 = content_left + module_index * (module_width + module_gap)
            x2 = x1 + module_width
            draw.rounded_rectangle(
                (x1, y1 + 42, x2, y2 - 42),
                radius=14,
                fill="#FFFFFF",
                outline="#93A5B9",
                width=2,
            )
            draw_centered_text(draw, (x1 + 8, y1 + 42, x2 - 8, y2 - 42), module, pil_font(21))
        if layer_index < len(layers) - 1:
            draw_arrow(
                draw,
                (900, y2 + 4),
                (900, y2 + layer_gap - 4),
                color="#718096",
                width=4,
            )

    draw.rounded_rectangle((70, 1010, 1730, 1070), radius=16, fill="#17365D")
    draw_centered_text(
        draw,
        (70, 1010, 1730, 1070),
        "原则：AI 负责理解与编排，规则代码负责账目、权限、约束和版本",
        pil_font(24, True),
        "#FFFFFF",
    )
    image.save(path, quality=95)


def set_cell_shading(cell, fill: str) -> None:
    tc_pr = cell._tc.get_or_add_tcPr()
    shd = tc_pr.find(qn("w:shd"))
    if shd is None:
        shd = OxmlElement("w:shd")
        tc_pr.append(shd)
    shd.set(qn("w:fill"), fill)


def set_cell_margins(cell, top=70, start=110, bottom=70, end=110) -> None:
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


def set_table_borders(table, color=MID_GRAY, size=6) -> None:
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
    cant_split = OxmlElement("w:cantSplit")
    tr_pr.append(cant_split)


def repeat_table_header(row) -> None:
    tr_pr = row._tr.get_or_add_trPr()
    tbl_header = OxmlElement("w:tblHeader")
    tbl_header.set(qn("w:val"), "true")
    tr_pr.append(tbl_header)


def set_run_font(run, size: float | None = None, bold: bool | None = None, color=None) -> None:
    run.font.name = "Microsoft YaHei"
    run._element.rPr.rFonts.set(qn("w:eastAsia"), "Microsoft YaHei")
    if size is not None:
        run.font.size = Pt(size)
    if bold is not None:
        run.bold = bold
    if color is not None:
        run.font.color.rgb = color


def configure_styles(doc: Document) -> None:
    styles = doc.styles
    normal = styles["Normal"]
    normal.font.name = "Microsoft YaHei"
    normal._element.rPr.rFonts.set(qn("w:eastAsia"), "Microsoft YaHei")
    normal.font.size = Pt(10.5)
    normal.font.color.rgb = TEXT
    normal.paragraph_format.line_spacing = 1.20
    normal.paragraph_format.space_after = Pt(5)
    normal.paragraph_format.space_before = Pt(0)

    for name, size, color, before, after in (
        ("Title", 25, RGBColor(23, 54, 93), 0, 12),
        ("Heading 1", 16, RGBColor(23, 54, 93), 14, 7),
        ("Heading 2", 13, RGBColor(47, 85, 151), 10, 5),
        ("Heading 3", 11.5, RGBColor(35, 35, 35), 8, 4),
    ):
        style = styles[name]
        style.font.name = "Microsoft YaHei"
        style._element.rPr.rFonts.set(qn("w:eastAsia"), "Microsoft YaHei")
        style.font.size = Pt(size)
        style.font.bold = name != "Title"
        style.font.color.rgb = color
        style.paragraph_format.space_before = Pt(before)
        style.paragraph_format.space_after = Pt(after)
        style.paragraph_format.keep_with_next = True

    title_style = styles["Title"]
    for border in title_style.element.xpath("./w:pPr/w:pBdr/w:bottom"):
        border.set(qn("w:val"), "nil")

    for list_name in ("List Bullet", "List Number"):
        style = styles[list_name]
        style.font.name = "Microsoft YaHei"
        style._element.rPr.rFonts.set(qn("w:eastAsia"), "Microsoft YaHei")
        style.font.size = Pt(10.5)
        style.paragraph_format.line_spacing = 1.2
        style.paragraph_format.space_after = Pt(3)


def add_page_number(paragraph) -> None:
    paragraph.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    run = paragraph.add_run()
    set_run_font(run, 9, False, MUTED)
    field = OxmlElement("w:fldSimple")
    field.set(qn("w:instr"), "PAGE")
    run._r.addnext(field)


def add_header_footer(doc: Document) -> None:
    for section in doc.sections:
        header = section.header
        hp = header.paragraphs[0]
        hp.alignment = WD_ALIGN_PARAGRAPH.LEFT
        hr = hp.add_run("周末共创旅行助手  |  项目计划书  |  匿名评审版")
        set_run_font(hr, 8.5, False, MUTED)
        footer = section.footer
        fp = footer.paragraphs[0]
        fr = fp.add_run("匿名评审材料")
        set_run_font(fr, 8.5, False, MUTED)
        tab = OxmlElement("w:ptab")
        tab.set(qn("w:alignment"), "right")
        tab.set(qn("w:relativeTo"), "margin")
        tab.set(qn("w:leader"), "none")
        fp.add_run()._r.append(tab)
        add_page_number(fp)


def add_body(doc: Document, text: str, bold_prefix: str | None = None) -> None:
    paragraph = doc.add_paragraph()
    paragraph.paragraph_format.first_line_indent = Cm(0.74)
    if bold_prefix and text.startswith(bold_prefix):
        first = paragraph.add_run(bold_prefix)
        set_run_font(first, 10.5, True)
        rest = paragraph.add_run(text[len(bold_prefix):])
        set_run_font(rest, 10.5)
    else:
        run = paragraph.add_run(text)
        set_run_font(run, 10.5)


def add_bullets(doc: Document, items: Iterable[str]) -> None:
    for item in items:
        paragraph = doc.add_paragraph(style="List Bullet")
        run = paragraph.add_run(item)
        set_run_font(run, 10.3)


def add_numbered(doc: Document, items: Iterable[str]) -> None:
    item_list = list(items)
    for index, item in enumerate(item_list, start=1):
        paragraph = doc.add_paragraph()
        paragraph.paragraph_format.left_indent = Cm(0.74)
        paragraph.paragraph_format.first_line_indent = Cm(-0.5)
        paragraph.paragraph_format.space_after = Pt(3)
        paragraph.paragraph_format.keep_with_next = index < len(item_list)
        number = paragraph.add_run(f"{index}. ")
        set_run_font(number, 10.3, True)
        run = paragraph.add_run(item)
        set_run_font(run, 10.3)


def add_table(
    doc: Document,
    headers: Sequence[str],
    rows: Sequence[Sequence[str]],
    widths_cm: Sequence[float] | None = None,
    font_size: float = 9.2,
) -> None:
    table = doc.add_table(rows=1, cols=len(headers))
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.autofit = False
    set_table_borders(table)
    header = table.rows[0]
    repeat_table_header(header)
    keep_row_together(header)
    for index, text in enumerate(headers):
        cell = header.cells[index]
        cell.text = ""
        cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER
        set_cell_shading(cell, NAVY)
        set_cell_margins(cell)
        paragraph = cell.paragraphs[0]
        paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
        paragraph.paragraph_format.keep_with_next = True
        run = paragraph.add_run(text)
        set_run_font(run, font_size, True, WHITE)
        if widths_cm:
            cell.width = Cm(widths_cm[index])
    for row_index, row_data in enumerate(rows):
        row = table.add_row()
        keep_row_together(row)
        for index, text in enumerate(row_data):
            cell = row.cells[index]
            cell.text = ""
            cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.TOP
            set_cell_margins(cell)
            if row_index % 2 == 1:
                set_cell_shading(cell, "F7F9FC")
            paragraph = cell.paragraphs[0]
            paragraph.paragraph_format.space_after = Pt(0)
            paragraph.paragraph_format.line_spacing = 1.15
            run = paragraph.add_run(str(text))
            set_run_font(run, font_size, False)
            if widths_cm:
                cell.width = Cm(widths_cm[index])
    if len(table.rows) <= 6:
        for row in table.rows[:-1]:
            for cell in row.cells:
                for paragraph in cell.paragraphs:
                    paragraph.paragraph_format.keep_with_next = True
    doc.add_paragraph().paragraph_format.space_after = Pt(0)


def add_callout(doc: Document, label: str, text: str, fill=PALE_BLUE) -> None:
    table = doc.add_table(rows=1, cols=1)
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    set_table_borders(table, color="B4C6E7", size=8)
    keep_row_together(table.rows[0])
    cell = table.cell(0, 0)
    set_cell_shading(cell, fill)
    set_cell_margins(cell, 130, 160, 130, 160)
    paragraph = cell.paragraphs[0]
    paragraph.paragraph_format.space_after = Pt(0)
    run = paragraph.add_run(f"{label}  ")
    set_run_font(run, 10, True, RGBColor(23, 54, 93))
    run = paragraph.add_run(text)
    set_run_font(run, 10)
    doc.add_paragraph().paragraph_format.space_after = Pt(0)


def add_caption(doc: Document, text: str) -> None:
    paragraph = doc.add_paragraph()
    paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
    paragraph.paragraph_format.space_after = Pt(8)
    run = paragraph.add_run(text)
    set_run_font(run, 9, False, MUTED)


def add_figure(doc: Document, path: Path, caption: str, width: float = 16.0) -> None:
    paragraph = doc.add_paragraph()
    paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
    paragraph.paragraph_format.keep_with_next = True
    run = paragraph.add_run()
    run.add_picture(str(path), width=Cm(width))
    add_caption(doc, caption)


def add_heading(doc: Document, text: str, level: int = 1) -> None:
    paragraph = doc.add_paragraph(style=f"Heading {level}")
    run = paragraph.add_run(text)
    set_run_font(run, {1: 16, 2: 13, 3: 11.5}[level], True)


def build_cover(doc: Document) -> None:
    for _ in range(4):
        doc.add_paragraph()
    paragraph = doc.add_paragraph(style="Title")
    paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
    run = paragraph.add_run("项目计划书")
    set_run_font(run, 30, True, RGBColor(23, 54, 93))
    paragraph = doc.add_paragraph()
    paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
    paragraph.paragraph_format.space_before = Pt(8)
    run = paragraph.add_run("周末共创旅行助手")
    set_run_font(run, 22, True, RGBColor(47, 85, 151))
    paragraph = doc.add_paragraph()
    paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
    run = paragraph.add_run("面向多人短途旅行的系统级 AI 协作助手")
    set_run_font(run, 12, False, MUTED)
    for _ in range(2):
        doc.add_paragraph()
    table = doc.add_table(rows=4, cols=2)
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    set_table_borders(table, color="B8C2CC", size=4)
    metadata = [
        ("作品类别", "智能终端应用 / 系统级 AI 体验"),
        ("作品形态", "Beta Web 应用与 Agent 服务"),
        ("文档版本", "V1.0"),
        ("提交日期", "2026 年 12 月"),
    ]
    for index, (label, value) in enumerate(metadata):
        left, right = table.rows[index].cells
        for cell in (left, right):
            set_cell_margins(cell, 100, 160, 100, 160)
            cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER
        set_cell_shading(left, PALE_GRAY)
        left.text = ""
        right.text = ""
        lr = left.paragraphs[0].add_run(label)
        set_run_font(lr, 9.5, True)
        rr = right.paragraphs[0].add_run(value)
        set_run_font(rr, 9.5)
    for _ in range(2):
        doc.add_paragraph()
    paragraph = doc.add_paragraph()
    paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
    run = paragraph.add_run("匿名评审版")
    set_run_font(run, 11, True, MUTED)
    paragraph = doc.add_paragraph()
    paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
    run = paragraph.add_run("本材料不包含学校名称和参赛成员姓名")
    set_run_font(run, 9, False, MUTED)
    doc.add_page_break()


def build_document() -> None:
    create_journey_image(JOURNEY_IMAGE)
    create_architecture_image(ARCHITECTURE_IMAGE)

    doc = Document()
    section = doc.sections[0]
    section.page_width = Cm(21.0)
    section.page_height = Cm(29.7)
    section.top_margin = Cm(2.0)
    section.bottom_margin = Cm(1.9)
    section.left_margin = Cm(2.2)
    section.right_margin = Cm(2.2)
    section.header_distance = Cm(0.8)
    section.footer_distance = Cm(0.8)

    configure_styles(doc)
    add_header_footer(doc)
    props = doc.core_properties
    props.title = "周末共创旅行助手项目计划书"
    props.subject = "智能终端应用项目计划书"
    props.author = "匿名评审版"
    props.last_modified_by = "匿名评审版"
    props.keywords = "AI旅行助手, 多人协作, 约束规划, 项目计划书"

    build_cover(doc)

    add_heading(doc, "目录", 1)
    contents = [
        "摘要",
        "1 项目概述",
        "2 产品功能与用户流程",
        "3 技术方案",
        "4 项目计划",
        "5 预期成果与比赛交付",
        "6 总结",
    ]
    for item in contents:
        paragraph = doc.add_paragraph()
        paragraph.paragraph_format.left_indent = Cm(0.5)
        paragraph.paragraph_format.space_after = Pt(3)
        run = paragraph.add_run(item)
        set_run_font(run, 10.5, item == "摘要")

    add_heading(doc, "摘要", 1)
    add_body(
        doc,
        "周末活动与短途旅行往往跨越完整且连续的生活过程：用户先产生目的地灵感，"
        "再协调同行人的时间、预算和偏好；确定方案后，还要处理交通、住宿、费用和任务；"
        "出发后还可能遭遇天气变化、交通延误或预约取消。现有工具通常分别解决聊天、地图、"
        "票务、日历和记账中的一个环节，用户仍需反复复制信息、人工对齐分歧并维护多个版本。",
    )
    add_body(
        doc,
        "本项目提出“约束优先、共同主干、个人分支、局部修复、用户控制”的产品方法。"
        "系统从群聊、截图、收藏和短途旅行表单中提取带出处的时间、预算和偏好，在保护每位"
        "成员硬约束的前提下生成稳妥、体验和预算三类候选方案；方案被确认后形成包含共同行程、"
        "个人分支、费用账本、风险和任务的共享版本；行程中发生变化时，只修复受影响片段、"
        "通知受影响成员并生成新版本。",
    )
    add_body(
        doc,
        "本项目的核心不是让大模型替代用户作决定，而是让 AI 承担信息整理、工具调用、"
        "方案比较和变化解释，让确定性代码负责权限、账目、容量、约束和版本校验。涉及支付、"
        "退订、真实叫车和个人敏感信息共享的操作必须由用户明确确认。当前工程已完成核心"
        "前后端集成，AI 文本和截图理解、百度地图地点搜索与地理编码、多人身份、费用账本、"
        "方案版本和变更服务已具备可运行基础；交通、住宿等供应商受授权条件限制，现阶段使用"
        "明确标识的 Mock、用户确认截图或官方跳转入口。",
    )
    add_figure(doc, JOURNEY_IMAGE, "图 1  连续旅行协作链路", 16.2)

    add_heading(doc, "1 项目概述", 1)
    add_heading(doc, "1.1 背景", 2)
    add_body(
        doc,
        "多人旅行的难点并不只是“找一个景点”。一次五人行周末出行的真实决策通常同时包含"
        "成员可用时间、预算承受范围、舒适度偏好、体力限制、交通与住宿价格变化以及出发后的"
        "异常情况。群聊中的信息零散，截图与收藏难以统一，任何一项被遗漏都可能让方案无法执行。",
    )
    add_bullets(
        doc,
        [
            "成员可用时间不同，返程时间可能存在无法同时满足的硬冲突。",
            "每个人可承受的交通、住宿和活动预算不同，差价需要明确归属。",
            "有人偏好舒适，有人优先节省，也有人对体力活动有明确限制。",
            "群聊、截图和收藏中的需求容易遗漏、混淆或被模型误读。",
            "价格和库存具有时效，计划确认后仍可能发生变化。",
            "行程开始后仍会出现天气和交通异常，需要重新协调成员。",
        ],
    )
    add_body(
        doc,
        "如果系统只输出一份静态攻略，就无法解决“为什么这样安排、谁受到影响、费用由谁承担、"
        "计划改变后怎么办”等问题。因此，本项目将 AI 放入连续的旅行过程，而不是限定在一次问答中。",
    )

    add_heading(doc, "1.2 项目目的", 2)
    add_numbered(
        doc,
        [
            "将旅行需求采集压缩到 1 至 2 分钟，减少反复追问和复制粘贴。",
            "让每位成员通过链接异步加入，无需安装新的应用。",
            "将群聊和截图整理为带来源、可纠错的结构化信号。",
            "生成取舍明确的三种候选方案，并支持成员分别确认。",
            "以共同主干和个人分支承载差异，不强迫所有人完全一致。",
            "在出现变化时保持未受影响行程不变，只通知相关成员。",
            "对所有价格标注来源、时间和可信度。",
            "将支付、退订、叫车和敏感信息共享保留为用户显式操作。",
        ],
    )

    add_heading(doc, "1.3 目标用户与典型场景", 2)
    add_body(
        doc,
        "主要用户为周末临时出游的朋友、情侣、家庭和同事，以及需要统筹多人需求的旅行发起人。"
        "典型场景中，成员甲希望控制预算，成员乙必须提前返程，成员丙希望住宿舒适，其余成员"
        "重视共同体验。系统先确认这些约束，再拆分共同活动与个人返程、住宿或接驳分支。"
        "任何新增费用只由实际使用分支的成员承担，发起人也不能静默改写其他成员的硬约束。",
    )

    add_heading(doc, "1.4 创新点", 2)
    innovations = [
        ("连续过程。", "从灵感整理、多人协商、方案发布到执行任务和行中变化。"),
        ("硬约束优先。", "任何成员已确认的硬约束都不可被发起人静默修改或被简单多数覆盖。"),
        ("共同主干加个人分支。", "共同活动保持同步，返程、房型、坐席和局部接驳允许拆分并对应个人费用。"),
        ("AI 与确定性规则分工。", "AI 负责理解、工具选择和解释，代码负责账目、容量、权限和版本。"),
        ("可信度透明。", "每项数据标注实时、缓存、估算或 Mock，避免把模拟报价描述为真实库存。"),
        ("局部修复。", "天气或延误只影响相关片段、成员和费用，保留其他已确认安排。"),
        ("分级授权。", "AI 可以查询和创建草稿，但不能自主支付、退订、叫车或共享敏感资料。"),
    ]
    for title, text in innovations:
        add_body(doc, title + text, title)

    add_heading(doc, "2 产品功能与用户流程", 1)
    add_heading(doc, "2.1 端到端流程", 2)
    add_callout(
        doc,
        "主流程",
        "创建旅行与邀请成员 → 群聊、截图和表单输入 → 用户确认结构化需求 → 形成共识、"
        "硬约束、未知项和冲突 → 生成三套候选方案 → 比较时间、费用、取舍和风险 → "
        "生成可执行最终行程 → 发布版本 → 行中变化分析、成员确认与局部修复 → "
        "官方预订跳转或订单草稿。",
    )

    add_heading(doc, "2.2 核心功能模块", 2)
    add_table(
        doc,
        ["模块", "主要功能", "用户价值"],
        [
            ["需求采集", "出发地、时间、人数、预算、偏好、硬约束和未知项", "用结构化信息减少反复追问"],
            ["多人加入", "邀请链接、昵称加入、成员会话和本人视角", "每位成员独立补充与确认"],
            ["材料理解", "群聊文本、截图、收藏和表单提取", "将零散内容变成有出处的信号"],
            ["共识板", "共识、偏好、硬约束、未知项和阻塞冲突", "先对齐分歧，再推荐路线"],
            ["候选方案", "稳妥型、体验型、预算型多方案", "让取舍显性化，避免黑箱推荐"],
            ["最终行程", "共同时间轴、个人分支、费用、风险和任务", "将推荐转化为可执行计划"],
            ["费用账本", "共同、分支和个人费用，整数分记录", "明确谁使用、谁承担和是否超预算"],
            ["旅行变化", "天气、延误和取消事件，受影响成员确认", "发生异常时快速形成替代方案"],
            ["版本管理", "发布版本、历史版本只读和并发校验", "每项变化可追溯、可恢复"],
        ],
        widths_cm=[3.0, 7.3, 6.0],
    )

    add_heading(doc, "2.3 AI 助手边界", 2)
    add_body(
        doc,
        "AI 可以提取授权材料、识别缺失信息和潜在冲突、调用只读地点与价格查询工具、综合工具"
        "结果生成候选方案和解释、分析变化影响，并创建未支付的订单草稿。AI 不直接支付、购票、"
        "退订、正式叫车、共享个人敏感信息，也不能覆盖成员硬约束或代替成员确认冲突。",
    )
    add_callout(
        doc,
        "设计原则",
        "模型负责理解、选择和解释；规则代码负责账目、权限、容量、约束和版本；"
        "用户负责具有资金、订单和隐私后果的最终行动。",
    )

    add_heading(doc, "2.4 角色与权限", 2)
    add_table(
        doc,
        ["角色", "主要权限", "限制"],
        [
            ["发起人", "创建旅行、分享邀请、发布方案和版本", "不能静默修改他人硬约束；不能读取他人具体预算金额"],
            ["普通成员", "修改本人信息、确认涉己信号与冲突、查看个人视图", "不能代替其他成员确认，也不能发布全局方案"],
            ["AI 助手", "理解、检索、比较、生成草稿和解释", "不自主执行有资金、订单或隐私后果的操作"],
            ["系统规则", "校验约束、账目、容量、状态和权限", "规则校验不通过时阻止发布或执行"],
        ],
        widths_cm=[3.0, 7.2, 6.1],
    )

    add_heading(doc, "3 技术方案", 1)
    add_heading(doc, "3.1 总体架构", 2)
    add_body(
        doc,
        "系统采用“响应式前端、业务 API、AI 编排、确定性领域规则、外部 Provider、数据与版本"
        "存储”的分层结构。前端不直接持有第三方服务密钥；所有模型、地图和供应商调用均由服务端"
        "代理并校验。模型生成的结构化结果必须经过 Schema 验证，外部报价必须带有来源和查询时间。",
    )
    add_figure(doc, ARCHITECTURE_IMAGE, "图 2  系统总体架构", 16.2)
    add_table(
        doc,
        ["层级", "组成", "职责"],
        [
            ["表现层", "Next.js、React、响应式页面", "需求采集、协作看板、方案比较、最终行程和变化确认"],
            ["业务 API", "Route Handler、HttpOnly 会话、权限校验", "提供稳定契约，隔离前端和外部服务"],
            ["AI 编排层", "DeepSeek、千问视觉、Function Calling、Zod Schema", "理解、工具调用、结构化输出和降级"],
            ["领域规则层", "约束、冲突、费用、评分、容量、版本", "负责可验证计算和不可绕过的业务硬规则"],
            ["Provider 层", "地图、天气、交通、住宿和打车适配器", "将不同供应商统一为标准数据对象"],
            ["数据层", "Prisma、关系数据库、版本快照和运行记录", "保存旅行、成员、信号、方案、费用和版本"],
        ],
        widths_cm=[2.8, 6.8, 6.7],
    )

    add_heading(doc, "3.2 技术栈", 2)
    add_table(
        doc,
        ["领域", "技术选择"],
        [
            ["前端与全栈", "Next.js App Router、React、TypeScript"],
            ["样式与响应式", "Tailwind CSS、项目自定义设计系统"],
            ["数据与校验", "Prisma ORM、SQLite 开发库、PostgreSQL 生产建议、Zod / JSON Schema"],
            ["AI", "DeepSeek 文本模型、千问 VL 多模态模型、OpenAI 兼容接口"],
            ["地图", "百度地图服务端 AK；地点搜索和地理编码已接入"],
            ["质量保障", "Vitest、ESLint、TypeScript、Next.js 生产构建"],
            ["部署", "Node.js、Docker Compose、Secret 环境变量和健康检查"],
        ],
        widths_cm=[4.0, 12.0],
    )

    add_heading(doc, "3.3 关键技术", 2)
    technical_sections = [
        (
            "3.3.1 多模态旅行信号提取",
            "系统将群聊、截图和表单文本视为待解析数据，而不是系统指令。处理流程包括入模前"
            "敏感信息脱敏、识别成员与需求、绑定原文或图片坐标、隔离提示词注入、经过 Schema "
            "校验后生成待确认信号，并在用户确认或修改后进入共识状态。",
        ),
        (
            "3.3.2 Function Calling 与证据约束",
            "模型只输出工具名和参数，后端完成白名单、参数、调用、超时和结果归一化。报价必须"
            "绑定来源、查询时间和可信度；无来源或把 Mock 标为实时价格的结果会被拦截。",
        ),
        (
            "3.3.3 约束、分支与费用规则",
            "硬约束、软偏好和未知项分开处理。共同活动需要时间交集；任一成员的硬约束都必须"
            "纳入判断。无法同时满足时，系统优先寻找新方案，其次拆分个人分支并要求受影响成员确认。"
            "所有金额使用整数分，费用分为共同、分支和个人三类，团队总额严格等于个人费用之和。",
        ),
        (
            "3.3.4 版本与行中局部修复",
            "每次发布形成不可变版本快照，旧版本只读；修改携带基准版本号，避免并发覆盖。天气、"
            "延误或预约取消发生时，系统只识别受影响片段、成员、费用和订单，未受影响的主干和分支"
            "保持稳定；相关成员确认后发布新版本并发送定向通知。",
        ),
        (
            "3.3.5 外部服务适配与可信降级",
            "地图、天气、交通、住宿和打车通过统一 Provider 接入。真实接口不可用时，系统返回"
            "明确标识的 Mock 或估算结果。第一阶段以官方跳转链接、用户确认截图和标准适配器处理"
            "尚未获得授权的平台数据，不抓取第三方私有接口。",
        ),
    ]
    for title, text in technical_sections:
        add_heading(doc, title, 3)
        add_body(doc, text)

    add_heading(doc, "3.4 数据与隐私安全", 2)
    add_bullets(
        doc,
        [
            "API Key 只保存在服务端环境变量或部署平台 Secret 中。",
            "成员身份使用 HttpOnly Cookie，分享链接不直接作为身份。",
            "普通成员只能修改本人信息，发起人不能改写他人硬约束。",
            "个人预算、证件和联系方式按最小必要原则展示。",
            "聊天与截图文本与工具指令隔离，防止提示词注入。",
            "支付、退订、叫车和敏感信息共享需要显式确认。",
            "报价带来源和查询时间，订单确认前必须重新复价。",
            "关键操作保留审计记录，能够定位谁在何时确认了什么。",
        ],
    )

    add_heading(doc, "3.5 当前实现状态", 2)
    add_table(
        doc,
        ["能力", "状态", "说明"],
        [
            ["工程骨架与构建", "已实现", "Next.js、TypeScript、Prisma、测试与 CI"],
            ["文本与截图理解", "已实现", "DeepSeek 与千问视觉服务端接入"],
            ["多人身份与邀请", "已实现", "Cookie 会话、邀请加入和成员权限"],
            ["候选方案生成", "已实现", "Function Calling、三方案校验和候选持久化"],
            ["费用账本", "已实现", "整数分计算、三类费用和预算隐私"],
            ["版本与发布", "已实现", "版本快照、冲突校验和权限控制"],
            ["行中变化与通知", "核心已实现", "页面与真实事件的联调继续完善"],
            ["百度地图", "部分实现", "地点搜索和地址转坐标真实可用"],
            ["路线与天气", "规划中", "下一步扩展路线、距离和天气预报"],
            ["交通与住宿", "Mock / 适配器", "真实库存取决于供应商授权"],
            ["支付与真实派车", "后续阶段", "保留用户确认与官方跳转边界"],
        ],
        widths_cm=[4.2, 3.0, 9.0],
        font_size=8.9,
    )
    add_callout(
        doc,
        "工程验证",
        "当前仓库通过 101 项自动测试，并完成 ESLint、TypeScript 和 Next.js 生产构建。"
        "测试覆盖约束、权限、费用、车型容量、版本、变更、AI 工具护栏和 API 契约。",
    )

    add_heading(doc, "4 项目计划", 1)
    add_heading(doc, "4.1 团队分工", 2)
    add_table(
        doc,
        ["角色", "主要职责", "核心交付"],
        [
            ["产品与 AI 规则", "产品范围、约束规则、Schema、提示词、评测与答辩内容", "业务规则、评测集和演示叙事"],
            ["技术与集成", "架构、数据库、API、AI 调用循环、Provider、测试和部署", "可运行系统、接口契约和安全降级"],
            ["体验与演示", "页面流程、响应式交互、错误状态、演示脚本和录屏", "可连续演示的 Beta 版本和展示材料"],
        ],
        widths_cm=[3.2, 8.0, 5.1],
    )
    add_body(
        doc,
        "三组使用同一套 API 契约和测试数据，按小步合并原则并行开发。所有任务均需在合并前"
        "完成自动测试、人工业务验收和文档同步。",
    )

    add_heading(doc, "4.2 八周迭代计划", 2)
    add_table(
        doc,
        ["周次", "目标", "关键交付", "验收标准"],
        [
            ["第 1 周", "基线整合", "合并前后端、地图与版本分支", "主分支可构建，数据库模式可启动"],
            ["第 2 周", "信息闭环", "截图与群聊确认后写回共识板", "信号有来源，改写需本人确认"],
            ["第 3 周", "决策闭环", "候选方案生成完整最终行程", "方案可校验、计价、保存和发布"],
            ["第 4 周", "地图与天气", "地点、距离、路线和天气预报", "展示来源、更新时间和降级状态"],
            ["第 5 周", "多人协作", "邀请、成员视角、版本冲突与通知", "多浏览器独立身份，刷新保持会话"],
            ["第 6 周", "真实变化", "降雨或延误接入真实变更流程", "只修改受影响片段，相关成员确认"],
            ["第 7 周", "安全与质量", "限流、Secret、隐私、异常和回归测试", "不泄露密钥，失败不伪造成功"],
            ["第 8 周", "比赛交付", "Beta 程序、计划书、演示视频和源码", "全链路可演示，提供断网备份"],
        ],
        widths_cm=[2.1, 3.0, 6.2, 4.9],
        font_size=8.7,
    )

    add_heading(doc, "4.3 里程碑", 2)
    add_numbered(
        doc,
        [
            "M1 可运行基线：主分支完成集成，数据库和演示模式均可启动。",
            "M2 信息闭环：用户材料经过确认后进入共识板。",
            "M3 决策闭环：AI 候选方案可以生成完整最终行程并发布版本。",
            "M4 变化闭环：天气或交通变化可以影响正确成员并生成新版本。",
            "M5 比赛交付：Beta 程序、源码、计划书、演示视频和备份全部就绪。",
        ],
    )

    add_heading(doc, "4.4 可行性分析", 2)
    feasibility = [
        (
            "技术可行性。",
            "项目采用成熟的全栈和模型接口，核心业务规则使用确定性代码实现。当前已完成 101 项"
            "自动测试和生产构建，证明多人身份、费用、方案、版本和 AI 安全护栏可以统一运行。",
        ),
        (
            "产品可行性。",
            "旅行链接即开即用，成员无需安装新应用；表单与异步协作降低会议成本。系统优先处理"
            "时间、预算和硬约束等高风险信息，价值容易在几分钟内被用户理解。",
        ),
        (
            "数据可行性。",
            "AI 文本与视觉、百度地图地点搜索和地理编码已经可真实调用；天气和路线可在获得 Key "
            "后接入。交通和住宿完整库存需要供应商授权，因此项目将真实接口、用户确认截图、估算"
            "和官方跳转分层处理。",
        ),
        (
            "运营可行性。",
            "第一阶段不依赖真实支付和库存，避免供应商审批阻塞主流程。模型和地图调用可通过"
            "服务端降级、限流和额度控制管理成本。",
        ),
        (
            "合规可行性。",
            "项目不抓取第三方私有接口，不把分享链接当身份，不在未确认时支付、退订或共享敏感"
            "信息。外部服务密钥不进入前端和代码仓库。",
        ),
    ]
    for title, text in feasibility:
        add_body(doc, title + text, title)

    add_heading(doc, "4.5 主要风险与应对", 2)
    add_table(
        doc,
        ["风险", "影响", "应对措施"],
        [
            ["交通与住宿接口授权周期长", "无法展示真实库存", "官方深链接、用户确认截图、标准 Provider 和可信度标签"],
            ["模型编造价格或时间", "方案不可信", "工具证据、Schema 校验、报价时间和 Mock 禁用实时标识"],
            ["多人并发修改", "覆盖他人决定", "Cookie 身份、成员权限、基准版本号和冲突返回"],
            ["个人预算泄露", "隐私与信任风险", "预算金额仅本人可见，团队只看风险状态"],
            ["外部服务超时或断网", "演示中断", "超时降级、Mock 模式、缓存和录屏备份"],
            ["多轮 AI 调用延迟", "等待时间过长", "工具轮次上限、并行查询、进度提示和草稿降级"],
            ["真实订单误操作", "资金和权益损失", "模型不可调用支付/退订，用户确认令牌与复价校验"],
        ],
        widths_cm=[4.2, 4.1, 8.0],
        font_size=8.8,
    )

    add_heading(doc, "4.6 质量与评价指标", 2)
    add_table(
        doc,
        ["指标", "目标", "验证方式"],
        [
            ["需求采集时间", "1 至 2 分钟内完成核心输入", "Usability 测试与演示计时"],
            ["信号可追溯率", "100% 带来源或标记为未知", "自动评测与人工抽查"],
            ["费用守恒", "团队总额等于成员费用之和", "单元测试和集成测试"],
            ["硬约束静默修改", "0 次", "权限测试和审计记录"],
            ["五座车超载", "0 次", "容量规则测试"],
            ["越权支付、退订、派车", "0 次", "工具白名单与安全测试"],
            ["外部数据标识", "100% 展示可信度和时间", "页面验收"],
            ["关键页面状态", "加载、空、失败和重试完整", "浏览器端到端验收"],
        ],
        widths_cm=[4.2, 6.3, 5.8],
        font_size=8.9,
    )

    add_heading(doc, "5 预期成果与比赛交付", 1)
    add_heading(doc, "5.1 预期成果", 2)
    add_bullets(
        doc,
        [
            "面向发起人和成员的响应式 Web 应用。",
            "AI 文本与截图理解、Function Calling 和结构化校验。",
            "多人身份、邀请、硬约束、冲突与版本状态。",
            "三套候选方案和完整最终行程。",
            "共同与个人分支、三层费用账本和任务。",
            "地图、天气和外部服务的标准适配器。",
            "行中变化分析、定向通知和新版本。",
            "自动测试、部署说明、演示脚本和备份。",
        ],
    )

    add_heading(doc, "5.2 提交材料对应", 2)
    add_table(
        doc,
        ["大赛要求", "本项目对应材料"],
        [
            ["项目计划书", "本文档"],
            ["Beta 可运行程序与源码", "Git 仓库、运行说明和测试报告"],
            ["作品展示和介绍视频", "5 至 8 分钟连续演示与断网备份"],
            ["匿名评审", "文档和演示材料不出现学校及成员姓名"],
        ],
        widths_cm=[6.0, 10.0],
    )

    add_heading(doc, "5.3 成功标准", 2)
    add_body(doc, "比赛版本应能够连续演示以下故事：")
    add_numbered(
        doc,
        [
            "发起人创建旅行并分享邀请。",
            "两名以上成员以各自身份加入。",
            "导入群聊或截图，用户核对后写入共识板。",
            "系统识别时间或预算冲突，受影响成员分别确认。",
            "AI 生成三套取舍不同的方案。",
            "用户选择方案，生成完整共享行程与个人分支。",
            "发起人发布版本。",
            "模拟或接入一次天气变化，只影响相关片段并生成新版本。",
            "用户通过官方入口完成预订，或生成未支付订单草稿。",
            "全程展示数据来源、可信度、用户确认和版本记录。",
        ],
    )

    add_heading(doc, "6 总结", 1)
    add_body(
        doc,
        "周末共创旅行助手把 AI 从单次问答扩展为贯穿旅行生命周期的协作代理：用多模态"
        "整理降低输入成本，用约束与分支提高可执行性，用确定性账目与版本增强可信度，通过"
        "分级授权把关键行动留给用户。项目把真实服务、可验证规则与清晰交互组织为连续流程，"
        "让每个人被听见、分歧可安排、计划可执行，并在变化中继续同行。",
    )

    doc.save(OUTPUT)


if __name__ == "__main__":
    build_document()
    print(OUTPUT)
