# Codex Prompt

Build a lightweight customized front-end called **Product & Market Intelligence Newsroom**.

## Objective
Create a readable newsroom-style dashboard using the current Google Sheet as the data source.

## Product constraints
- Do not overbuild.
- Keep the UI lightweight.
- Keep filters minimal.
- Optimize for readability and monitoring, not complex analytics.

## Required data inputs
Use:
- Event_Master
- Recent_30D_Monitoring_View
- Recent_60D_Monitoring_View

Optional later:
- Midsize_Battlefield_View
- Gravity_Battlefield_View
- Air_Battlefield_View
- Global_Company_Move_View
- EV_Tech_Trend_View

## V1 UI requirements
### Header
Show:
- title
- last updated date
- active window
- active market
- total event count

### Filters
Only include:
- Time Window: 30D / 60D
- Market: All / US / Europe / Middle East

Do not include:
- brand
- model
- lens
- status
- search

### Main feed
Display:
- source_publish_date
- brand
- model
- headline
- primary_view
- market
- source_name
- last_update_date

Sort order:
1. source_publish_date descending
2. last_update_date descending

### Detail panel
Show:
- headline
- summary
- key_change
- event_type
- event_subtype
- market
- brand
- model
- primary_view
- business_focus_theme
- evidence
- analyst_note
- source_name
- source_url
- source_publish_date
- last_update_date

### Light coverage snapshot
Include:
- current event count
- count by market
- count by primary_view

## Technical preference
A simple Streamlit app is acceptable for v1.
The app should be easy to run locally and easy to iterate on.
