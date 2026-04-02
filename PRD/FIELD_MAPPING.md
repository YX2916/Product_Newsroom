# Field Mapping

## Core sheets
- Event_Master
- Recent_30D_Monitoring_View
- Recent_60D_Monitoring_View

## Header mapping
- dashboard title -> static text
- last updated -> max(Event_Master.last_update_date)
- total event count -> number of rows in active current monitoring view
- active time window -> UI state
- active market -> UI state

## Filter mapping
### Time Window
- 30D -> Recent_30D_Monitoring_View
- 60D -> Recent_60D_Monitoring_View

### Market
Use the `market` field from the active current monitoring view.
Filtering should use contains-style logic for multi-market rows.

## Main recent feed mapping
- date -> source_publish_date
- brand -> brand
- model -> model
- headline -> headline
- primary view tag -> primary_view
- market -> market
- source -> source_name
- last update -> last_update_date

## Detail panel mapping
- headline -> headline
- summary -> summary
- key change -> key_change
- event type -> event_type
- event subtype -> event_subtype
- market -> market
- brand -> brand
- model -> model
- primary view -> primary_view
- business focus theme -> business_focus_theme
- evidence -> evidence
- analyst note -> analyst_note
- source name -> source_name
- source link -> source_url
- source publish date -> source_publish_date
- last update -> last_update_date
