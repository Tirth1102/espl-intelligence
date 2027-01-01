"""Template validation and utility performance calculations."""

import calendar
import math
import re
import zipfile
from collections import defaultdict
from datetime import date
from io import BytesIO
from pathlib import PurePosixPath

from openpyxl import load_workbook
from openpyxl.utils import get_column_letter

SITES = ("Ankleshwar", "Vapi", "Sanand", "Halol")
UTILITIES = ("Power", "Steam")
MAX_UPLOAD = 5 * 1024 * 1024
MAX_ROWS = 1300
POWER_HEADER = [
    "Month", "Grid Power", "DG Power", "Solar Power", "Total Power", "Grid -Power Cost",
    "DG -Power Cost", "Solar -Power Cost", "Total -Power Cost", "Grid -Power Rate",
    "DG- Power Rate", "Solar -Power Rate", "Over all Power Rate", "Year", "Month",
]
POWER_UNITS = ["UOM", *["KWh L"] * 4, *["Rs L"] * 4, *["Rs/KWh"] * 4]
STEAM_HEADER = [
    "", "Bio Breq -Steam", "NG -Steam", "LDO/HSD -Steam", "Total -Steam", "Bio Breq - Fuel",
    "NG -Fuel", "LDO/HSD -Fuel", "Bio Breq - Cost", "NG -Cost", "LDO/HSD -Cost", "Total -Cost",
    "Bio Breq - Steam Rate", "NG -Steam Rate", "LDO/HSD -Steam Rate", "Total -Steam Rate",
]
STEAM_UNITS = [
    "UOM", *["Ton"] * 4, "Briq-Ton", "NG- SM3", "Ltr", *["Rs L"] * 4,
    "Rs/KG", "Rs/KG", "Rs / KG", "Rs/KG",
]
SOURCE_NAMES = {
    "Power": ("Grid", "DG", "Green"),
    "Steam": ("Biomass briquettes", "Natural gas", "LDO/HSD"),
}


class ValidationError(ValueError):
    """An issue the uploader can act on."""


def check_package(content):
    if not content or len(content) > MAX_UPLOAD:
        raise ValidationError("Choose an Excel workbook of 5 MB or less.")
    with zipfile.ZipFile(BytesIO(content)) as archive:
        entries = archive.infolist()
        names = {entry.filename.casefold() for entry in entries}
        if len(entries) > 250 or len(names) != len(entries) or sum(e.file_size for e in entries) > 24 * 1024 * 1024:
            raise ValidationError("The workbook exceeds the supported package limits.")
        for entry in entries:
            name = entry.filename.casefold()
            if entry.flag_bits & 1 or name.startswith("/") or "\\" in name or ".." in PurePosixPath(name).parts:
                raise ValidationError("The workbook contains an unsupported package entry.")
            if "vbaproject" in name or name.startswith(("xl/externallinks/", "xl/embeddings/", "xl/activex/")):
                raise ValidationError("Remove macros, external workbook links and embedded objects before uploading.")
            if name.endswith((".xml", ".rels", ".vml")):
                xml = archive.read(entry).replace(b"\x00", b"").upper()
                if b"<!DOCTYPE" in xml or b"<!ENTITY" in xml:
                    raise ValidationError("The workbook contains unsupported XML declarations.")
        types = archive.read("[Content_Types].xml").lower()
        if b"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml" not in types:
            raise ValidationError("Save the workbook as a standard .xlsx file.")


def read_workbook(content, filename):
    if not filename.lower().endswith(".xlsx"):
        raise ValidationError("Upload a standard .xlsx workbook.")
    cached = formulas = None
    try:
        check_package(content)
        cached = load_workbook(BytesIO(content), read_only=True, data_only=True, keep_links=False)
        formulas = load_workbook(BytesIO(content), read_only=True, data_only=False, keep_links=False)
        return read_template(cached, formulas, filename)
    except ValidationError:
        raise
    except Exception as error:
        raise ValidationError("This file could not be read as a valid Excel workbook.") from error
    finally:
        for book in (cached, formulas):
            if book is not None:
                book.close()


def normalize(value):
    return " ".join(str(value or "").lower().split())


def validate_header(sheet, row, expected):
    actual = next(sheet.iter_rows(min_row=row, max_row=row, max_col=len(expected), values_only=True))
    for index, wanted in enumerate(expected):
        if normalize(actual[index]) != normalize(wanted):
            address = f"{get_column_letter(index + 1)}{row}"
            raise ValidationError(f"{sheet.title}!{address} must contain {wanted or 'a blank cell'}. Check the template headers and units.")


def read_template(book, formulas, filename):
    sites = tuple(name.removeprefix("POWER-") for name in book.sheetnames if name.startswith("POWER-"))
    steam_sites = {name.removeprefix("STEAM-") for name in book.sheetnames if name.startswith("STEAM-")}
    if not sites or len(sites) > 20 or any(not site.strip() or site != site.strip() or site in ("Total", "All sites") for site in sites):
        raise ValidationError("Use 1 to 20 paired worksheets named POWER-Plant and STEAM-Plant.")
    missing = {f"STEAM-{site}" for site in set(sites) - steam_sites} | {f"POWER-{site}" for site in steam_sites - set(sites)}
    if missing:
        raise ValidationError(f"Missing required sheets: {', '.join(sorted(missing))}.")
    records, warnings = [], []
    for utility in UTILITIES:
        power = utility == "Power"
        header_row = 3 if power else 2
        indexes = (1, 2, 3, 5, 6, 7) if power else (1, 2, 3, 8, 9, 10)
        total_columns = (4, 8) if power else (4, 11)
        for site in sites:
            name = f"{utility.upper()}-{site}"
            sheet, formula_sheet = book[name], formulas[name]
            validate_header(sheet, header_row, POWER_HEADER if power else STEAM_HEADER)
            validate_header(sheet, header_row + 1, POWER_UNITS if power else STEAM_UNITS)
            for source in (sheet, formula_sheet):
                if source.max_row and source.max_row > MAX_ROWS:
                    raise ValidationError(f"{name} exceeds the {MAX_ROWS:,}-row template limit.")
                source.reset_dimensions()
            options = dict(min_row=header_row + 2, max_col=16, values_only=True)
            seen, populated = set(), 0
            for row_no, (row, formula_row) in enumerate(zip(sheet.iter_rows(**options), formula_sheet.iter_rows(**options)), header_row + 2):
                if row_no > MAX_ROWS:
                    raise ValidationError(f"{name} exceeds the {MAX_ROWS:,}-row template limit.")
                month = row[0]
                if isinstance(month, str) and re.fullmatch(r"\s*(?:FY\s*)?(?:20)?\d{2}\s*[-–/]\s*(?:20)?\d{2}\s*", month, re.I):
                    continue
                if all(formula_row[c] is None for c in indexes + total_columns):
                    continue
                if not isinstance(month, date) or month.day != 1 or not 2000 <= month.year <= 2100:
                    raise ValidationError(f"{name}!A{row_no} must be an Excel date on the first day of the reporting month.")
                key = month.strftime("%Y-%m")
                if key in seen:
                    raise ValidationError(f"{name} contains more than one data row for {key}.")
                seen.add(key)
                values = [row[c] for c in indexes]
                for col, value in zip(indexes, values):
                    if type(value) not in (int, float) or not math.isfinite(value) or not 0 <= value <= 1e12:
                        cell = f"{name}!{get_column_letter(col + 1)}{row_no}"
                        raise ValidationError(f"{cell} needs a valid non-negative number. If it is a formula, recalculate and save the workbook in Excel.")
                for col, value in zip(total_columns, (math.fsum(values[:3]), math.fsum(values[3:]))):
                    if row[col] is not None and (type(row[col]) not in (int, float) or not math.isclose(row[col], value, rel_tol=1e-7, abs_tol=0.0001)):
                        warnings.append(dict(month=key, site=site, utility=utility,
                                             text=f"{name}!{get_column_letter(col + 1)}{row_no} differs from the sum of its components. The report uses the component sum."))
                records.append(dict(month=key, site=site, utility=utility, volumes=values[:3], costs=values[3:], row=row_no))
                populated += 1
            if not populated:
                raise ValidationError(f"{name} has no populated monthly records.")
    # Exact scaling across both cost and volumes merits a provenance check before benchmarking.
    keyed = {(record["month"], record["site"], record["utility"]): record for record in records}
    comparisons = [(sites[0], site, kind) for site in sites[1:] for kind in UTILITIES]
    for base, other_site, utility in comparisons:
        shared = []
        for record in records:
            if record["site"] != base or record["utility"] != utility:
                continue
            other = keyed.get((record["month"], other_site, utility))
            if not other:
                continue
            pairs = list(zip(record["volumes"] + record["costs"], other["volumes"] + other["costs"]))
            positive = [b / a for a, b in pairs if a > 0]
            if len(positive) >= 2 and all(math.isclose(a * positive[0], b, rel_tol=1e-8, abs_tol=1e-8) for a, b in pairs):
                shared.append((record["month"], positive[0]))
        if len(shared) >= 3 and all(math.isclose(ratio, shared[0][1], rel_tol=1e-8) for _, ratio in shared):
            warnings.append(dict(month=None, site=None, utility=utility, text=(
                f"Across {len(shared)} months, {other_site} {utility.lower()} inputs are consistently "
                f"{shared[0][1]:.3f}× {base} inputs. Confirm independent meter and invoice data before comparing plant efficiency."
            )))
    return dict(name=filename, records=records, warnings=warnings, plants=sites)


def fiscal_year(month):
    year, number = map(int, month.split("-"))
    return year if number >= 4 else year - 1


def dataset_metadata(token, dataset):
    records = dataset["records"]
    return dict(token=token, name=dataset["name"], records=len(records), demo=token == "demo",
                first=min(r["month"] for r in records), last=max(r["month"] for r in records),
                warningCount=len(dataset["warnings"]))


def fiscal_label(year):
    return f"FY {year}–{str(year + 1)[-2:]}"


def month_label(month, full=False):
    year, number = map(int, month.split("-"))
    return f"{calendar.month_name[number] if full else calendar.month_abbr[number]} {year}"


def previous(month):
    return f"{int(month[:4]) - 1}{month[4:]}"


def months_between(start, end):
    year, number = map(int, start.split("-"))
    months = []
    while (key := f"{year:04}-{number:02}") <= end:
        months.append(key)
        year, number = (year + 1, 1) if number == 12 else (year, number + 1)
    return months


def totals(records):
    group = {kind: [r for r in records if r["utility"] == kind] for kind in UTILITIES}
    values = {}
    for kind, subset in group.items():
        volume = math.fsum(v for r in subset for v in r["volumes"])
        cost = math.fsum(v for r in subset for v in r["costs"])
        values[kind.lower()] = dict(volume=volume, cost=cost if subset else None,
                                   rate=cost / volume * (1 if kind == "Power" else 100) if volume else None)
    costs = [v["cost"] for v in values.values() if v["cost"] is not None]
    return dict(**values, spend=math.fsum(costs) if costs else None)


def pct(value, baseline):
    return (value / baseline - 1) * 100 if value is not None and baseline else None


def power_sources(records):
    rows = [r for r in records if r["utility"] == "Power"]
    sources = {}
    for index, name in enumerate(SOURCE_NAMES["Power"]):
        volume = math.fsum(r["volumes"][index] for r in rows)
        cost = math.fsum(r["costs"][index] for r in rows)
        sources[name] = dict(volume=volume if rows else None, cost=cost if rows else None,
                             rate=cost / volume if volume else None)
    return sources


def analyze(dataset, selection=None):
    records = dataset["records"]
    years = sorted({fiscal_year(r["month"]) for r in records}, reverse=True)
    selection = selection or {}
    year = selection.get("year", years[0])
    plants = dataset["plants"]
    site = selection.get("site", "Total")
    compare_year = selection.get("compareYear")
    if year not in years or site not in ("Total", *plants):
        raise ValidationError("Choose an available fiscal year and plant.")
    if compare_year is not None and (type(compare_year) is not int or compare_year not in years or compare_year >= year):
        raise ValidationError("Choose an earlier fiscal year from the workbook.")
    active_sites = plants if site == "Total" else (site,)
    scope = [r for r in records if fiscal_year(r["month"]) == year]
    selected_scope = [r for r in scope if r["site"] in active_sites]
    last = max(r["month"] for r in (selected_scope or scope))
    months = months_between(f"{year}-04", last)
    keyed = {(r["month"], r["site"], r["utility"]): r for r in records}
    expected = [(month, place, kind) for month in months for place in active_sites for kind in UTILITIES]
    prior_expected = [(previous(month), place, kind) for month, place, kind in expected]
    current = [keyed[key] for key in expected if key in keyed]
    prior = [keyed[key] for key in prior_expected if key in keyed]
    complete = len(current) == len(expected)
    comparable = complete and len(prior) == len(expected)
    now, before = totals(current), totals(prior)
    delta = {
        "spend": pct(now["spend"], before["spend"]) if comparable else None,
        "powerVolume": pct(now["power"]["volume"], before["power"]["volume"]) if comparable else None,
        "steamVolume": pct(now["steam"]["volume"], before["steam"]["volume"]) if comparable else None,
        "power": pct(now["power"]["rate"], before["power"]["rate"]) if comparable else None,
        "steam": pct(now["steam"]["rate"], before["steam"]["rate"]) if comparable else None,
    }
    points = []
    for month in months:
        rows = [r for r in current if r["month"] == month]
        past = [r for r in prior if r["month"] == previous(month)]
        compare_month = f"{int(month[:4]) + compare_year - year}{month[4:]}" if compare_year is not None else None
        comparison_rows = [keyed[(compare_month, place, "Power")] for place in active_sites if (compare_month, place, "Power") in keyed]
        current_power_count = sum(r["utility"] == "Power" for r in rows)
        points.append(dict(month=month, label=month_label(month).split()[0], powerSources=power_sources(rows),
                           reportedPower=current_power_count,
                           compareSources=power_sources(comparison_rows if len(comparison_rows) == current_power_count == len(active_sites) else []),
                           values=totals(rows), prior=totals(past) if len(past) == len(rows) == len(active_sites) * 2 else totals([])))
    sites = [dict(name=place, **totals([r for r in scope if r["site"] == place and r["month"] in months])) for place in plants]
    mix = []
    for kind in UTILITIES:
        rows = [r for r in current if r["utility"] == kind]
        for i, name in enumerate(SOURCE_NAMES[kind]):
            volume = math.fsum(r["volumes"][i] for r in rows)
            cost = math.fsum(r["costs"][i] for r in rows)
            mix.append(dict(name=name, utility=kind, volume=volume, cost=cost,
                            rate=cost / volume * (1 if kind == "Power" else 100) if volume else None))
    findings = []
    for kind in UTILITIES:
        ranked = []
        for point in points:
            key = kind.lower()
            if not all((point["month"], place, kind) in keyed for place in active_sites):
                continue
            change = pct(point["values"][key]["rate"], point["prior"][key]["rate"])
            if change is not None and change >= 10:
                ranked.append((change, point))
        if ranked:
            change, point = max(ranked, key=lambda item: item[0])
            action = ("Review grid tariffs and diesel dispatch for the affected month." if kind == "Power"
                      else "Review fuel prices, boiler dispatch and the biomass-to-gas mix.")
            findings.append(dict(level="critical" if change >= 25 else "warning", title=f"{kind} rate pressure",
                                 text=f"{month_label(point['month'])} {kind.lower()} rate rose {change:.1f}% versus the same month last year. {action}",
                                 change=change, month=point["month"]))
    findings.sort(key=lambda item: item["change"], reverse=True)
    if comparable and delta["spend"] is not None:
        change = delta["spend"]
        driver = max(UTILITIES, key=lambda kind: abs(now[kind.lower()]["cost"] - before[kind.lower()]["cost"]))
        difference = now[driver.lower()]["cost"] - before[driver.lower()]["cost"]
        direction = "rose" if change > 0 else "fell" if change < 0 else "held steady"
        magnitude = f" {abs(change):.1f}%" if change else ""
        findings.append(dict(level="info", title="Utility cost year on year",
                             text=f"Cost {direction}{magnitude} versus the same months last year. {driver} had the largest absolute swing ({difference:+,.1f} lakh INR). Review cost and volume together in Trends."))
    if not complete:
        findings.insert(0, dict(level="warning", title="Incomplete period coverage",
                                text=f"{len(expected) - len(current)} site-utility month records are missing. Totals reflect reported data. Fill the gaps before comparing periods."))
    if not comparable and complete:
        findings.append(dict(level="info", title="Prior-year baseline unavailable",
                             text="The workbook does not cover every matched month in the prior year. Add those months to enable year-on-year movement."))
    warnings = [w["text"] for w in dataset["warnings"] if (w["month"] is None or w["month"] in months)
                and (w["site"] is None or w["site"] in active_sites)]
    details = [dict(**r, **totals([r])[r["utility"].lower()]) for r in current]
    return dict(year=year, years=years, site=site, plants=plants, compareYear=compare_year,
                powerSources=power_sources(current), fiscal=fiscal_label(year), points=points, totals=now, prior=before,
                delta=delta, sites=sites, mix=mix, findings=findings, warnings=warnings, details=details,
                coverage=dict(months=len(months), records=len(current), expected=len(expected), complete=complete, comparable=comparable),
                period=f"{month_label(months[0])} – {month_label(months[-1])}" if len(months) > 1 else month_label(months[0]),
                comparison=f"{month_label(previous(months[0]))} – {month_label(previous(months[-1]))}" if len(months) > 1 else month_label(previous(months[0])))
