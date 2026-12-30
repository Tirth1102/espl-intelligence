"""Download generation for the same validated scope shown in the dashboard."""

from io import BytesIO
from xml.sax.saxutils import escape

from reportlab.graphics.shapes import Drawing, Line, Rect, String
from reportlab.lib import colors
from reportlab.lib.enums import TA_RIGHT
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from analysis import month_label
from excel_report import excel_report

NAVY, BLUE, TEAL = map(colors.HexColor, ("#142B49", "#2864B4", "#16A6A0"))
MUTED, PALE, RULE = map(colors.HexColor, ("#53657B", "#F3F5F8", "#DBE3ED"))


def number(value, digits=2):
    return f"{value:,.{digits}f}" if value is not None else "n.a."


def plain(value):
    return str(value).replace("–", "-").replace("—", "-").replace("×", "x").replace("₹", "INR ")


def spend_chart(points, width):
    height, left, right, bottom, top = 135, 48, width - 9, 24, 110
    drawing = Drawing(width, height)
    step = max(25, ((max((p["values"]["spend"] or 0 for p in points), default=0) + 99) // 100) * 25)
    ceiling = step * 4
    for i in range(5):
        y = bottom + (top - bottom) * i / 4
        drawing.add(Line(left, y, right, y, strokeColor=RULE, strokeWidth=0.5))
        drawing.add(String(left - 8, y - 3, number(step * i, 0), fillColor=MUTED, fontName="Helvetica", fontSize=8, textAnchor="end"))
    slot = (right - left) / len(points)
    for i, point in enumerate(points):
        x = left + slot * (i + 0.5)
        current = 0
        for kind, color in (("power", BLUE), ("steam", TEAL)):
            amount = point["values"][kind]["cost"] or 0
            scaled = amount / ceiling * (top - bottom)
            if scaled:
                drawing.add(Rect(x - slot * 0.21, bottom + current, slot * 0.42, scaled, fillColor=color, strokeColor=None))
            current += scaled
        drawing.add(String(x, 9, point["label"], fillColor=MUTED, fontName="Helvetica", fontSize=8, textAnchor="middle"))
    for x, label, color in ((left, "Power", BLUE), (left + 63, "Steam", TEAL)):
        drawing.add(Rect(x, 122, 8, 8, fillColor=color, strokeColor=None))
        drawing.add(String(x + 13, 122, label, fillColor=NAVY, fontName="Helvetica", fontSize=8))
    return drawing


def pdf_report(source, result):
    out = BytesIO()
    doc = SimpleDocTemplate(out, pagesize=(595.28, 841.89), leftMargin=42, rightMargin=42,
                            topMargin=52, bottomMargin=48, title="Utilities Performance Report")
    width = doc.width - 12
    title = ParagraphStyle("Title", fontName="Helvetica-Bold", fontSize=27, leading=32, textColor=NAVY, spaceAfter=7)
    heading = ParagraphStyle("Heading", fontName="Helvetica-Bold", fontSize=13, leading=16, textColor=NAVY, spaceBefore=13, spaceAfter=7, keepWithNext=True)
    body = ParagraphStyle("Body", fontName="Helvetica", fontSize=9.5, leading=14, textColor=NAVY, spaceAfter=6)
    small = ParagraphStyle("Small", parent=body, fontSize=8.5, leading=12, textColor=MUTED)
    right = ParagraphStyle("Right", parent=body, alignment=TA_RIGHT)

    def p(value, style=body):
        return Paragraph(escape(plain(value)), style)

    def table(header, rows, widths):
        data = [[p(item, ParagraphStyle("TableHead", parent=small, textColor=colors.white)) for item in header]]
        data.extend([[p(item, body if i == 0 else right) for i, item in enumerate(row)] for row in rows])
        result_table = Table(data, colWidths=widths, repeatRows=1, hAlign="LEFT")
        result_table.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), NAVY),
            ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, PALE]),
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("TOPPADDING", (0, 0), (-1, -1), 6),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
        ]))
        return result_table

    def decorate(canvas, page):
        canvas.setFillColor(NAVY)
        canvas.rect(0, 830, 595.28, 12, fill=1, stroke=0)
        canvas.setStrokeColor(RULE)
        canvas.line(42, 39, 553, 39)
        canvas.setFillColor(MUTED)
        canvas.setFont("Helvetica", 8)
        canvas.drawString(42, 25, "UTILITIES INTELLIGENCE  /  MANAGEMENT REPORT")
        canvas.drawRightString(553, 25, f"Page {page.page}")

    values = result["totals"]
    flow = [p("Utilities performance report", title),
            p(f"{result['site']}  |  {result['fiscal']}  |  {result['period']}", small)]
    coverage = result["coverage"]
    baseline = f"Comparison covers {result['comparison']}." if coverage["comparable"] else "A complete matched prior-year baseline is unavailable."
    flow.append(p(f"{coverage['records']} of {coverage['expected']} site-utility month records. {baseline}", small))
    metrics = [
        ("Total utility spend", values["spend"], "lakh INR", "spend"),
        ("Weighted power rate", values["power"]["rate"], "INR/kWh", "power"),
        ("Weighted steam rate", values["steam"]["rate"], "INR/kg", "steam"),
        ("Power consumed", values["power"]["volume"] / 10 if values["power"]["cost"] is not None else None, "GWh", "powerVolume"),
        ("Steam produced", values["steam"]["volume"] if values["steam"]["cost"] is not None else None, "tonnes", "steamVolume"),
    ]
    flow.append(table(["Metric", "Result", "Unit", "Year on year"],
                      [(label, number(value), unit, f"{result['delta'][key]:+.1f}%" if result["delta"][key] is not None else "n.a.")
                       for label, value, unit, key in metrics], [width * f for f in (.40, .19, .18, .23)]))
    flow.extend([p("Monthly utility spend", heading), p("Lakh INR", small), spend_chart(result["points"], width),
                 p("Executive findings and recommended actions", heading)])
    for finding in result["findings"]:
        severity = {"critical": "Critical", "warning": "Warning"}.get(finding["level"])
        label = f"{finding['title']} ({severity})" if severity else finding["title"]
        flow.append(Paragraph(f"<b>{escape(plain(label))}.</b> {escape(plain(finding['text']))}", body))
    if result["warnings"]:
        flow.append(p("Data quality", heading))
        flow.extend(p(warning, small) for warning in result["warnings"])
    if source and result["site"] == "All sites":
        flow.extend([p("Site operating metrics", heading),
                     table(["Site", "Utility spend (lakh INR)", "Power rate (INR/kWh)", "Steam rate (INR/kg)"],
                           [(site["name"], number(site["spend"]), number(site["power"]["rate"]), number(site["steam"]["rate"]))
                            for site in result["sites"]], [width * f for f in (.22, .27, .26, .25)])])
    flow.extend([p("Monthly detail", heading),
                 table(["Reporting month", "Power spend\n(lakh INR)", "Steam spend\n(lakh INR)", "Total spend\n(lakh INR)"],
                       [(month_label(point["month"]), number(point["values"]["power"]["cost"]),
                         number(point["values"]["steam"]["cost"]), number(point["values"]["spend"]))
                        for point in result["points"]], [width * f for f in (.31, .23, .23, .23)]),
                 Spacer(1, 8), p(f"Source workbook: {source['name']}", small),
                 p("Rates use total cost divided by total quantity. The steam rate converts tonnes to kilograms. Rate alerts flag matched monthly increases of 10% or more and mark increases of 25% or more as critical.", small)])
    doc.build(flow, onFirstPage=decorate, onLaterPages=decorate)
    return out.getvalue()
