"""Portable, in-memory Excel analysis reports and upload templates."""

from io import BytesIO

import xlsxwriter

from analysis import POWER_HEADER, POWER_UNITS, SITES, STEAM_HEADER, STEAM_UNITS

NAVY, BLUE, PALE = "#006B3C", "#006B3C", "#F5F8F6"
NUMBER = '#,##0.00;[Red](#,##0.00);0.00'
NA = "n.a."


def excel_report(source, result):
    output = BytesIO()
    with xlsxwriter.Workbook(output, {"in_memory": True, "strings_to_formulas": False,
                                     "strings_to_urls": False}) as book:
        book.set_properties({"title": "Envolta SheetPulse Utilities Reporting"})
        formats = {
            "title": book.add_format({"font_name": "Inter", "font_size": 15, "bold": True,
                                      "font_color": NAVY, "bottom": 1, "bottom_color": "#CCD8E6"}),
            "subtitle": book.add_format({"font_name": "Inter", "font_color": BLUE}),
            "header": book.add_format({"font_name": "Inter", "bold": True, "font_color": "#FFFFFF",
                                       "bg_color": NAVY, "align": "center", "valign": "vcenter", "text_wrap": True}),
            "date": book.add_format({"font_name": "Inter", "num_format": "dd-mmm-yyyy"}),
        }
        for key, background in enumerate(("#FFFFFF", PALE)):
            style = {"font_name": "Inter", "font_size": 10, "bg_color": background, "valign": "vcenter"}
            formats["text", key] = book.add_format(style)
            formats["number", key] = book.add_format({**style, "num_format": NUMBER, "align": "right"})
            formats["pct", key] = book.add_format({**style, "num_format": "0.0%", "align": "right"})
            formats["wrap", key] = book.add_format({**style, "text_wrap": True})
        if result is None:
            write_template(book, formats)
        else:
            write_analysis(book, formats, source, result)
    return output.getvalue()


def working_sheet(book, styles, name, title, widths):
    sheet = book.add_worksheet(name)
    sheet.hide_gridlines(2)
    sheet.set_column(0, 0, 3)
    for index, width in enumerate(widths, 1):
        sheet.set_column(index, index, width)
        sheet.write_blank(1, index, None, styles["title"])
    sheet.set_row(1, 24)
    sheet.write(1, 1, title, styles["title"])
    sheet.write(2, 1, name, styles["subtitle"])
    return sheet


def header(sheet, styles, row, labels, start=1):
    sheet.set_row(row, 32)
    sheet.write_row(row, start, labels, styles["header"])


def write_template(book, styles):
    guide = working_sheet(book, styles, "Instructions", "Utility reporting upload template", [52, 36, 34])
    instructions = [
        "Populate the four utility sheets using the existing headers and units.",
        "Enter one row per reporting month in each sheet. Use an Excel date on the first day of the month in column A.",
        "Enter zero for sources with no volume or cost. Leave future periods empty.",
        "Power volume is in lakh kWh, steam volume is in tonnes, and costs are in lakh INR.",
        "Totals and rate columns are optional. Recalculate and save input formulas in Excel before uploading.",
    ]
    for index, line in enumerate(instructions, 4):
        guide.write(index, 1, line)
    for site in SITES:
        for kind, headers, units, header_row in (
            ("POWER", POWER_HEADER, POWER_UNITS, 2), ("STEAM", STEAM_HEADER, STEAM_UNITS, 1),
        ):
            sheet = book.add_worksheet(f"{kind}-{site}")
            sheet.set_column(0, 0, 17, styles["date"])
            sheet.set_column(1, len(headers) - 1, 17)
            sheet.write(0, 0, kind)
            header(sheet, styles, header_row, headers, start=0)
            sheet.write_row(header_row + 1, 0, units, styles["text", 1])
            sheet.freeze_panes(header_row + 2, 0)


def write_analysis(book, styles, source, result):
    summary = working_sheet(book, styles, "Executive Summary", "Utilities performance report", [34, 18, 18, 18, 17])
    monthly = working_sheet(book, styles, "Monthly Performance", "Monthly utilities performance", [16, 20, 20, 20, 20, 20, 20])
    inputs = working_sheet(book, styles, "Reported Inputs", "Reported site and utility inputs", [14, 16, 16, *[17] * 9, 39])
    reviews = working_sheet(book, styles, "Review Items", "Executive findings and actions", [19, 34, 92])
    coverage = result["coverage"]
    summary.write(4, 1, f"{result['site']} | {result['fiscal']} | {result['period']}")
    summary.write(5, 1, f"Coverage: {coverage['records']} of {coverage['expected']} expected site-utility month records")
    summary.write(6, 1, f"Comparison: {result['comparison']}" if coverage["comparable"] else "Complete prior-year comparison unavailable")
    summary.write(16, 1, "Weighted rates divide total cost by total quantity. The steam rate converts tonnes to kilograms.")
    summary.write(17, 1, "Recommendations and validation notes appear in Review Items.")
    header(summary, styles, 8, ["Metric", "Current", "Unit", "Prior year", "Year on year"])

    inputs.write(3, 1, f"Source workbook: {source['name']}")
    inputs.write(2, 2, "Source order: grid, diesel and solar for power. Biomass, natural gas and LDO/HSD for steam.")
    header(inputs, styles, 4, [
        "Month", "Site", "Utility", "Source 1 volume", "Source 2 volume", "Source 3 volume",
        "Source 1 cost", "Source 2 cost", "Source 3 cost", "Total volume", "Total cost", "Weighted rate",
        "Workbook reference",
    ])
    inputs.freeze_panes(5, 0)
    for index, item in enumerate(result["details"], 5):
        excel_row, band = index + 1, index % 2
        inputs.write_row(index, 1, [item["month"], item["site"], item["utility"]], styles["text", band])
        inputs.write_row(index, 4, item["volumes"] + item["costs"], styles["number", band])
        multiplier = 100 if item["utility"] == "Steam" else 1
        values = [
            (f"=SUM(E{excel_row}:G{excel_row})", item["volume"]),
            (f"=SUM(H{excel_row}:J{excel_row})", item["cost"]),
            (f'=IF(K{excel_row}=0,"{NA}",L{excel_row}/K{excel_row}*{multiplier})', item["rate"]),
        ]
        for column, (formula, value) in enumerate(values, 10):
            inputs.write_formula(index, column, formula, styles["number", band], NA if value is None else value)
        inputs.write(index, 13, f"{item['utility'].upper()}-{item['site']}, row {item['row']}", styles["text", band])

    header(monthly, styles, 4, [
        "Month", "Power cost (lakh INR)", "Steam cost (lakh INR)", "Total cost (lakh INR)",
        "Power volume (lakh kWh)", "Steam volume (tonnes)", "Prior cost (lakh INR)",
    ])
    monthly.freeze_panes(5, 0)
    last_detail = max(6, len(result["details"]) + 5)
    for index, point in enumerate(result["points"], 5):
        excel_row, band = index + 1, index % 2
        values = point["values"]
        monthly.write(index, 1, point["month"], styles["text", band])
        for column, kind, source_col, metric in (
            (2, "Power", "L", "cost"), (3, "Steam", "L", "cost"),
            (5, "Power", "K", "volume"), (6, "Steam", "K", "volume"),
        ):
            item = values[kind.lower()]
            if item["cost"] is None:
                monthly.write(index, column, NA, styles["number", band])
                continue
            formula = (
                f"=SUMIFS('Reported Inputs'!{source_col}6:{source_col}{last_detail},"
                f"'Reported Inputs'!B6:B{last_detail},B{excel_row},'Reported Inputs'!D6:D{last_detail},\"{kind}\")"
            )
            monthly.write_formula(index, column, formula, styles["number", band], item[metric])
        c, d = f"C{excel_row}", f"D{excel_row}"
        monthly.write_formula(index, 4, f'=IF(COUNT({c}:{d})=0,"{NA}",SUM({c}:{d}))',
                              styles["number", band], NA if values["spend"] is None else values["spend"])
        prior = point["prior"]["spend"]
        monthly.write(index, 7, NA if prior is None else prior, styles["number", band])

    now, prior = result["totals"], result["prior"]
    last_month = len(result["points"]) + 5
    metrics = [
        ("Utility cost", "lakh INR", now["spend"], prior["spend"], "spend", f"=SUM('Monthly Performance'!E6:E{last_month})"),
        ("Total Power Consumption", "GWh", now["power"]["volume"] / 10 if now["power"]["cost"] is not None else None,
         prior["power"]["volume"] / 10, "powerVolume", f"=SUM('Monthly Performance'!F6:F{last_month})/10"),
        ("Total Steam Consumption", "tonnes", now["steam"]["volume"] if now["steam"]["cost"] is not None else None,
         prior["steam"]["volume"], "steamVolume", f"=SUM('Monthly Performance'!G6:G{last_month})"),
        ("Power Rate", "INR/kWh", now["power"]["rate"], prior["power"]["rate"], "power",
         f'=IF(C11=0,"{NA}",SUM(\'Monthly Performance\'!C6:C{last_month})/(C11*10))'),
        ("Weighted steam rate", "INR/kg", now["steam"]["rate"], prior["steam"]["rate"], "steam",
         f'=IF(C12=0,"{NA}",SUM(\'Monthly Performance\'!D6:D{last_month})*100/C12)'),
    ]
    for index, (label, unit, value, previous, metric, formula) in enumerate(metrics, 9):
        excel_row, band = index + 1, index % 2
        summary.write(index, 1, label, styles["text", band])
        summary.write(index, 3, unit, styles["text", band])
        summary.write(index, 4, previous if coverage["comparable"] and previous is not None else NA, styles["number", band])
        if value is None:
            summary.write(index, 2, NA, styles["number", band])
        else:
            summary.write_formula(index, 2, formula, styles["number", band], value)
        delta = result["delta"][metric]
        if delta is None:
            summary.write(index, 5, NA, styles["pct", band])
        else:
            summary.write_formula(index, 5, f'=IF(E{excel_row}=0,"{NA}",C{excel_row}/E{excel_row}-1)',
                                  styles["pct", band], delta / 100)
    header(reviews, styles, 4, ["Priority", "Finding", "Evidence and recommended action"])
    priority = {"critical": "Critical", "warning": "Warning", "info": "Review"}
    rows = [[priority[r["level"]], r["title"], r["text"]] for r in result["findings"]]
    rows.extend([["Data quality", "Workbook validation", note] for note in result["warnings"]])
    for index, row in enumerate(rows, 5):
        reviews.set_row(index, 40)
        reviews.write_row(index, 1, row, styles["wrap", index % 2])
