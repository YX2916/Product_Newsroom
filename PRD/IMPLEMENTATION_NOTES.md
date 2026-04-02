# Implementation Notes

## Suggested stack
- Python
- Streamlit
- pandas
- gspread or Google Sheets API client

## Suggested structure
- app.py
- data_loader.py
- config.py
- components/
- utils/

## Reading logic
Primary runtime source:
- Recent_30D_Monitoring_View
- Recent_60D_Monitoring_View

Use Event_Master only when needed for complete detail lookup.

## UI behavior
- default window: 30D
- default market: All
- default sort: source_publish_date desc, then last_update_date desc

## Keep out of v1
- editing workflow
- raw/candidate workflow
- login/auth
- source performance dashboard
- heavy charting
- too many filters
