# Dashboard V1 Codex Input

This package is the implementation input for a lightweight **Product & Market Intelligence Newsroom** dashboard.

## Goal
Build a customized front-end using the current Google Sheet as the data backbone.

## Data sources
Primary:
- Event_Master
- Recent_30D_Monitoring_View
- Recent_60D_Monitoring_View

Secondary:
- Midsize_Battlefield_View
- Gravity_Battlefield_View
- Air_Battlefield_View
- Global_Company_Move_View
- EV_Tech_Trend_View

## V1 design principles
- Keep the UI light
- Minimize filters
- Default to recent-newsroom reading flow
- Do not expose backend-only scoring logic to the end user
- Optimize for readability over analysis complexity

## Prototype files
- Front-end: `dashboard/index.html`
- Styles: `dashboard/styles.css`
- App logic: `dashboard/app.js`
- Generated data payload: `dashboard/data/newsroom-data.json`
- Browser-friendly payload: `dashboard/data/newsroom-data.js`
- Workbook export script: `scripts/export_workbook_json.py`

## Refresh the data export
Run:

```bash
python3 scripts/export_workbook_json.py
```

This rebuilds the dashboard payload from `input/Automotive Event Intelligence v0 - Shared.xlsx`.
