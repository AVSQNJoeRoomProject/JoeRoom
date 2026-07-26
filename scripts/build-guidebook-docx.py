from pathlib import Path
import re
from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.shared import Inches, Pt
from docx.oxml.ns import qn
from reportlab.lib.colors import HexColor
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import inch
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer

root = Path(__file__).resolve().parents[1]
source = root / "docs" / "07 - JoeRoom Complete Guidebook.md"
out = root / "docs" / "07 - JoeRoom Complete Guidebook.docx"
pdf_out = root / "docs" / "07 - JoeRoom Complete Guidebook.pdf"

def clean(text):
    return re.sub(r"[`*]", "", text)
doc = Document()
section = doc.sections[0]
section.top_margin = section.bottom_margin = Inches(1)
section.left_margin = section.right_margin = Inches(1)
normal = doc.styles["Normal"]
normal.font.name = "Calibri"
normal._element.rPr.rFonts.set(qn("w:ascii"), "Calibri")
normal._element.rPr.rFonts.set(qn("w:hAnsi"), "Calibri")
normal.font.size = Pt(11)
normal.paragraph_format.space_after = Pt(6)
for level, size, color in ((1, 16, "2E74B5"), (2, 13, "2E74B5"), (3, 12, "1F4D78")):
    style = doc.styles[f"Heading {level}"]
    style.font.name = "Calibri"; style.font.size = Pt(size); style.font.color.rgb = __import__("docx").shared.RGBColor.from_string(color)
    style.paragraph_format.space_before = Pt(14 if level == 1 else 10); style.paragraph_format.space_after = Pt(6)

in_code_block = False
for line in source.read_text(encoding="utf-8").splitlines():
    if line.startswith("```"):
        in_code_block = not in_code_block
        continue
    if not line or line.startswith("| ---"):
        continue
    if in_code_block:
        p = doc.add_paragraph()
        r = p.add_run(line)
        r.font.name = "Consolas"; r._element.rPr.rFonts.set(qn("w:ascii"), "Consolas")
        continue
    if line.startswith("# "):
        p = doc.add_paragraph(); p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        r = p.add_run(clean(line[2:])); r.bold = True; r.font.size = Pt(24); r.font.color.rgb = __import__("docx").shared.RGBColor(31, 78, 121)
    elif line.startswith("### "):
        doc.add_paragraph(clean(line[4:]), style="Heading 3")
    elif line.startswith("## "):
        doc.add_paragraph(clean(line[3:]), style="Heading 1")
    elif line.startswith("- "):
        doc.add_paragraph(clean(line[2:]), style="List Bullet")
    elif line[:2].isdigit() and line[1:3] == ". ":
        doc.add_paragraph(clean(line.split(". ", 1)[1]), style="List Number")
    elif line.startswith("|"):
        doc.add_paragraph(clean(line.replace("|", "  ").strip()))
    else:
        doc.add_paragraph(clean(line))
footer = section.footer.paragraphs[0]
footer.alignment = WD_ALIGN_PARAGRAPH.RIGHT
footer.add_run("JoeRoom Complete Guidebook")
doc.save(out)

styles = getSampleStyleSheet()
styles.add(ParagraphStyle(name="GuideTitle", parent=styles["Title"], fontName="Helvetica-Bold", fontSize=22, leading=27, textColor=HexColor("#1F4E79"), alignment=1, spaceAfter=20))
styles.add(ParagraphStyle(name="GuideH1", parent=styles["Heading1"], fontName="Helvetica-Bold", fontSize=15, leading=19, textColor=HexColor("#2E74B5"), spaceBefore=14, spaceAfter=7))
styles.add(ParagraphStyle(name="GuideH2", parent=styles["Heading2"], fontName="Helvetica-Bold", fontSize=12, leading=15, textColor=HexColor("#1F4D78"), spaceBefore=10, spaceAfter=5))
styles.add(ParagraphStyle(name="GuideBody", parent=styles["BodyText"], fontName="Helvetica", fontSize=10.5, leading=14, spaceAfter=6))
styles.add(ParagraphStyle(name="GuideCode", parent=styles["Code"], fontName="Courier", fontSize=8.5, leading=11, leftIndent=12, spaceAfter=4))
story = []
in_code_block = False
for line in source.read_text(encoding="utf-8").splitlines():
    if line.startswith("```"):
        in_code_block = not in_code_block
        continue
    if not line or line.startswith("| ---"):
        continue
    text = clean(line).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    if in_code_block:
        story.append(Paragraph(text.replace(" ", "&nbsp;"), styles["GuideCode"]))
    elif line.startswith("# "):
        story.append(Paragraph(text[2:], styles["GuideTitle"]))
    elif line.startswith("## "):
        story.append(Paragraph(text[3:], styles["GuideH1"]))
    elif line.startswith("### "):
        story.append(Paragraph(text[4:], styles["GuideH2"]))
    elif line.startswith("- "):
        story.append(Paragraph("• " + text[2:], styles["GuideBody"]))
    elif line.startswith("|"):
        story.append(Paragraph(text.replace("|", "  "), styles["GuideBody"]))
    else:
        story.append(Paragraph(text, styles["GuideBody"]))
    story.append(Spacer(1, 2))
SimpleDocTemplate(str(pdf_out), pagesize=letter, leftMargin=inch, rightMargin=inch, topMargin=inch, bottomMargin=inch).build(story)
print(out)
print(pdf_out)
