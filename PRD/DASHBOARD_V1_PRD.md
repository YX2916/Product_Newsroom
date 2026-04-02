# Dashboard V1 PRD

## Product name
Product & Market Intelligence Newsroom

## Product objective
Create a lightweight newsroom-style dashboard that lets a user:
1. see what happened recently
2. switch between 30D and 60D windows
3. filter by market
4. open any event to inspect the full detail

## Page structure
### Module 1: Top header
Show:
- dashboard title
- last updated date
- active time window
- active market
- total event count in current view

### Module 2: Global filter bar
Only include:
- Time Window: 30D / 60D
- Market: All / US / Europe / Middle East

Do not include:
- brand
- model
- lens
- status
- search

### Module 3: Main recent feed
Default sort:
1. source_publish_date descending
2. last_update_date descending

Each row should show:
- source_publish_date
- brand
- model
- headline
- primary_view
- market
- source_name
- last_update_date

Do not show:
- importance_score

### Module 4: Event detail panel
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

### Module 5: Light coverage snapshot
Keep this lightweight:
- current event count
- events by market
- events by primary_view

## Default logic
On load:
- window = 30D
- market = All

## Market filter behavior
UI options:
- All
- US
- Europe
- Middle East

Underlying `market` values may contain:
- Global
- US; Europe
- US; Europe; Middle East
- Europe; Global

Filtering rule:
- selecting US includes rows whose market contains US
- selecting Europe includes rows whose market contains Europe
- selecting Middle East includes rows whose market contains Middle East
- selecting All includes all rows
