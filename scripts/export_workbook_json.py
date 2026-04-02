#!/usr/bin/env python3
"""Export the newsroom workbook into browser-friendly JSON and JS payloads."""

from __future__ import annotations

import json
import math
import re
import zipfile
from collections import OrderedDict
from datetime import datetime, timedelta
from pathlib import Path
from typing import Dict, Iterable, List
import xml.etree.ElementTree as ET


ROOT = Path(__file__).resolve().parent.parent
WORKBOOK_PATH = ROOT / "input" / "Automotive Event Intelligence v0 - Shared.xlsx"
OUTPUT_DIR = ROOT / "dashboard" / "data"
JSON_OUTPUT_PATH = OUTPUT_DIR / "newsroom-data.json"
JS_OUTPUT_PATH = OUTPUT_DIR / "newsroom-data.js"

NS = {
    "main": "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
    "pkgrel": "http://schemas.openxmlformats.org/package/2006/relationships",
}

EXPORT_SHEETS = [
    "Event_Master",
    "Recent_30D_Monitoring_View",
    "Recent_60D_Monitoring_View",
    "Midsize_Battlefield_View",
    "Gravity_Battlefield_View",
    "Air_Battlefield_View",
    "Global_Company_Move_View",
    "EV_Tech_Trend_View",
]

DATE_ONLY_FIELDS = {
    "date_detected",
    "source_publish_date",
    "event_date",
    "created_at",
    "updated_at",
}

DATETIME_FIELDS = {
    "last_update_date",
    "fetched_at",
}

KEY_FIELDS = [
    "event_id",
    "headline",
    "summary",
    "key_change",
    "event_type",
    "event_subtype",
    "market",
    "brand",
    "model",
    "primary_view",
    "business_focus_theme",
    "evidence",
    "analyst_note",
    "source_name",
    "source_url",
    "source_publish_date",
    "last_update_date",
]

EXCEL_EPOCH = datetime(1899, 12, 30)
CELL_REF_RE = re.compile(r"([A-Z]+)(\d+)")


def excel_serial_to_datetime(value: float) -> datetime:
    return EXCEL_EPOCH + timedelta(days=value)


def col_to_index(ref: str) -> int:
    match = CELL_REF_RE.match(ref)
    if not match:
        return 0
    col_letters = match.group(1)
    value = 0
    for char in col_letters:
        value = value * 26 + (ord(char) - 64)
    return value - 1


def parse_shared_strings(zf: zipfile.ZipFile) -> List[str]:
    if "xl/sharedStrings.xml" not in zf.namelist():
        return []

    root = ET.fromstring(zf.read("xl/sharedStrings.xml"))
    strings: List[str] = []
    for item in root.findall("main:si", NS):
        text = "".join(node.text or "" for node in item.iterfind(".//main:t", NS))
        strings.append(text)
    return strings


def parse_workbook_map(zf: zipfile.ZipFile) -> OrderedDict[str, str]:
    workbook_root = ET.fromstring(zf.read("xl/workbook.xml"))
    rels_root = ET.fromstring(zf.read("xl/_rels/workbook.xml.rels"))

    rel_map: Dict[str, str] = {}
    for rel in rels_root.findall("pkgrel:Relationship", NS):
        rel_map[rel.attrib["Id"]] = rel.attrib["Target"]

    sheet_map: OrderedDict[str, str] = OrderedDict()
    sheets_root = workbook_root.find("main:sheets", NS)
    if sheets_root is None:
        return sheet_map

    relation_key = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"
    for sheet in sheets_root:
        target = rel_map[sheet.attrib[relation_key]]
        sheet_map[sheet.attrib["name"]] = f"xl/{target}" if not target.startswith("xl/") else target
    return sheet_map


def decode_cell_value(cell: ET.Element, shared_strings: List[str]) -> str:
    cell_type = cell.attrib.get("t")
    if cell_type == "s":
        node = cell.find("main:v", NS)
        if node is None or node.text is None:
            return ""
        return shared_strings[int(node.text)]

    if cell_type == "inlineStr":
        return "".join(node.text or "" for node in cell.iterfind(".//main:t", NS))

    node = cell.find("main:v", NS)
    if node is None or node.text is None:
        return ""
    return node.text


def iter_rows(sheet_root: ET.Element, shared_strings: List[str]) -> Iterable[List[str]]:
    sheet_data = sheet_root.find("main:sheetData", NS)
    if sheet_data is None:
        return

    for row in sheet_data.findall("main:row", NS):
        values: Dict[int, str] = {}
        for cell in row.findall("main:c", NS):
            ref = cell.attrib.get("r", "")
            values[col_to_index(ref)] = decode_cell_value(cell, shared_strings)
        if not values:
            continue
        max_index = max(values)
        yield [values.get(index, "") for index in range(max_index + 1)]


def normalize_value(header: str, value: str):
    cleaned = value.strip()
    if cleaned == "":
        return ""

    if header in DATE_ONLY_FIELDS | DATETIME_FIELDS:
        try:
            numeric = float(cleaned)
        except ValueError:
            return cleaned
        converted = excel_serial_to_datetime(numeric)
        if header in DATE_ONLY_FIELDS:
            return converted.date().isoformat()
        return converted.isoformat(timespec="seconds")

    try:
        numeric = float(cleaned)
    except ValueError:
        return cleaned

    if math.isfinite(numeric) and numeric.is_integer():
        return int(numeric)
    return numeric


def parse_sheet(zf: zipfile.ZipFile, shared_strings: List[str], sheet_path: str) -> List[dict]:
    root = ET.fromstring(zf.read(sheet_path))
    rows = list(iter_rows(root, shared_strings))
    if not rows:
        return []

    headers = [str(header).strip() for header in rows[0]]
    records: List[dict] = []
    for row in rows[1:]:
        record = {}
        for index, header in enumerate(headers):
            record[header] = normalize_value(header, row[index] if index < len(row) else "")
        if any(value != "" for value in record.values()):
            records.append(record)
    return records


def sort_recent_records(records: List[dict]) -> List[dict]:
    return sorted(
        records,
        key=lambda row: (
            row.get("source_publish_date") or "",
            row.get("last_update_date") or "",
            row.get("event_id") or "",
        ),
        reverse=True,
    )


def build_metadata(payload: Dict[str, List[dict]]) -> dict:
    event_master = payload.get("Event_Master", [])
    recent_30 = payload.get("Recent_30D_Monitoring_View", [])
    recent_60 = payload.get("Recent_60D_Monitoring_View", [])
    last_updated = max((row.get("last_update_date") or "" for row in event_master), default="")
    return {
        "title": "Product & Market Intelligence Newsroom",
        "generated_at": datetime.now().isoformat(timespec="seconds"),
        "workbook_name": WORKBOOK_PATH.name,
        "last_updated": last_updated,
        "default_time_window": "30D",
        "default_market": "All",
        "available_markets": ["All", "US", "Europe", "Middle East"],
        "visible_field_order": KEY_FIELDS,
        "row_counts": {
            "Event_Master": len(event_master),
            "Recent_30D_Monitoring_View": len(recent_30),
            "Recent_60D_Monitoring_View": len(recent_60),
        },
    }


def export() -> None:
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(WORKBOOK_PATH) as zf:
        shared_strings = parse_shared_strings(zf)
        workbook_map = parse_workbook_map(zf)

        sheets: Dict[str, List[dict]] = {}
        for sheet_name in EXPORT_SHEETS:
            sheet_path = workbook_map.get(sheet_name)
            if not sheet_path:
                continue
            rows = parse_sheet(zf, shared_strings, sheet_path)
            if sheet_name in {"Recent_30D_Monitoring_View", "Recent_60D_Monitoring_View"}:
                rows = sort_recent_records(rows)
            sheets[sheet_name] = rows

    payload = {
        "metadata": build_metadata(sheets),
        "sheets": sheets,
    }

    JSON_OUTPUT_PATH.write_text(
        json.dumps(payload, ensure_ascii=True, indent=2) + "\n",
        encoding="utf-8",
    )
    JS_OUTPUT_PATH.write_text(
        "window.__NEWSROOM_DATA__ = " + json.dumps(payload, ensure_ascii=True, indent=2) + ";\n",
        encoding="utf-8",
    )


if __name__ == "__main__":
    export()
