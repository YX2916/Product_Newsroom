var INGESTION_CONFIG = {
  SOURCE_MASTER_SHEET: 'Source_Master',
  RAW_SOURCE_LOG_SHEET: 'Raw_Source_Log',
  REQUIRED_SOURCE_COLUMNS: [
    'source_id',
    'source_name',
    'source_url',
    'source_type',
    'status',
    'ingestion_source_type',
    'fetch_method',
    'active_flag',
    'source_feed_url'
  ],
  REQUIRED_RAW_LOG_COLUMNS: [
    'raw_id',
    'fetched_at',
    'source_name',
    'source_url',
    'source_type',
    'fetch_method',
    'item_title',
    'item_url',
    'source_publish_date',
    'raw_snippet',
    'raw_text',
    'dedupe_key',
    'ingestion_status'
  ],
  ACTIVE_FLAG_VALUE: 'yes',
  SUPPORTED_INGESTION_TYPES: {
    rss: true,
    static_html: true
  },
  SUPPORTED_FETCH_METHODS: {
    feed: true,
    html_list: true
  },
  USER_AGENT: 'Mozilla/5.0 (compatible; AutomotiveIntelligenceIngestion/1.0; +GoogleAppsScript)',
  ACCEPT_HEADER: 'text/html,application/xhtml+xml,application/xml,text/xml;q=0.9,*/*;q=0.8',
  MAX_ITEMS_PER_SOURCE: 25,
  MAX_ANCHOR_CANDIDATES: 400,
  MAX_SNIPPET_LENGTH: 500,
  MAX_RAW_TEXT_LENGTH: 5000,
  FETCH_RETRIES: 3,
  RETRY_SLEEP_MS: 1500,
  DEFAULT_TRIGGER_HOUR: 7,
  PROPERTY_LAST_RUN_AT: 'dailyIngestion.lastRunAt',
  PROPERTY_LAST_SUMMARY: 'dailyIngestion.lastSummary',
  PROPERTY_TRIGGER_SET_AT: 'dailyIngestion.triggerSetAt'
};

var SOURCE_PARSER_OVERRIDES = {
  SRC001: {
    blockedUrlPatterns: [
      /\/vehicle\//i,
      /\/products\//i
    ]
  }
};

var GENERAL_BLOCKED_URL_PATTERNS = [
  /^javascript:/i,
  /^mailto:/i,
  /^tel:/i,
  /\/tag\//i,
  /\/tags\//i,
  /\/category\//i,
  /\/categories\//i,
  /\/author\//i,
  /\/authors\//i,
  /\/topic\//i,
  /\/topics\//i,
  /\/privacy/i,
  /\/cookie/i,
  /\/contact/i,
  /\/about/i,
  /\/search/i,
  /\/login/i,
  /\.jpg(\?|$)/i,
  /\.jpeg(\?|$)/i,
  /\.png(\?|$)/i,
  /\.gif(\?|$)/i,
  /\.svg(\?|$)/i,
  /\.pdf(\?|$)/i,
  /#/
];

var ARTICLE_PATH_HINTS = [
  /\/news\//i,
  /\/article\//i,
  /\/articles\//i,
  /\/press\//i,
  /\/release\//i,
  /\/releases\//i,
  /\/story\//i,
  /\/stories\//i,
  /\/newsitem\//i,
  /\/detail\//i,
  /\/content\/pages\/news\//i,
  /\/20\d{2}\//i,
  /-\d{4}-\d{2}-\d{2}\b/i
];

var NAV_TEXT_PATTERNS = [
  /^home$/i,
  /^news$/i,
  /^read more$/i,
  /^learn more$/i,
  /^details$/i,
  /^view all$/i,
  /^more$/i,
  /^menu$/i,
  /^next$/i,
  /^previous$/i
];

function runDailyIngestion() {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);

  var summary = {
    started_at: new Date().toISOString(),
    source_count: 0,
    sources_processed: 0,
    rows_appended: 0,
    new_items: 0,
    duplicate_items: 0,
    fetch_errors: 0,
    source_errors: []
  };

  try {
    var context = loadWorkbookContext_();
    var rawIdFactory = createRawIdFactory_(context.timeZone);
    var existingDedupeKeys = loadExistingDedupeKeys_(context.rawLogRows);
    var activeSources = getActiveSources_(context.sourceRows);
    var rowsToAppend = [];

    summary.source_count = activeSources.length;
    log_('Starting daily ingestion.', {
      spreadsheet: context.spreadsheet.getName(),
      sourceCount: activeSources.length
    });

    activeSources.forEach(function (source) {
      try {
        log_('Fetching source.', {
          source_id: source.source_id,
          source_name: source.source_name,
          ingestion_source_type: source.ingestion_source_type,
          fetch_method: source.fetch_method
        });

        var items = fetchItemsForSource_(source);
        summary.sources_processed += 1;

        if (!items.length) {
          log_('No items extracted for source.', {
            source_id: source.source_id,
            source_name: source.source_name
          });
        }

        items.forEach(function (item) {
          var dedupeKey = buildDedupeKey_(source, item);
          var status = existingDedupeKeys.has(dedupeKey) ? 'duplicate' : 'new';

          if (!existingDedupeKeys.has(dedupeKey)) {
            existingDedupeKeys.add(dedupeKey);
            summary.new_items += 1;
          } else {
            summary.duplicate_items += 1;
          }

          rowsToAppend.push(buildRawLogRow_(context.rawLogHeaders, {
            raw_id: rawIdFactory(),
            fetched_at: new Date(),
            source_name: source.source_name || '',
            source_url: source.source_url || '',
            source_type: source.source_type || '',
            fetch_method: source.fetch_method || '',
            item_title: item.item_title || '',
            item_url: item.item_url || '',
            source_publish_date: item.source_publish_date || '',
            raw_snippet: item.raw_snippet || '',
            raw_text: item.raw_text || '',
            dedupe_key: dedupeKey,
            ingestion_status: status
          }));
        });
      } catch (error) {
        summary.fetch_errors += 1;
        summary.source_errors.push({
          source_id: source.source_id,
          source_name: source.source_name,
          message: error.message
        });

        log_('Source fetch failed.', {
          source_id: source.source_id,
          source_name: source.source_name,
          error: error.message
        });

        rowsToAppend.push(buildRawLogRow_(context.rawLogHeaders, {
          raw_id: rawIdFactory(),
          fetched_at: new Date(),
          source_name: source.source_name || '',
          source_url: source.source_url || '',
          source_type: source.source_type || '',
          fetch_method: source.fetch_method || '',
          item_title: '',
          item_url: '',
          source_publish_date: '',
          raw_snippet: truncateText_('Fetch failed for ' + (source.source_name || source.source_id || 'source') + ': ' + error.message, INGESTION_CONFIG.MAX_SNIPPET_LENGTH),
          raw_text: truncateText_(error.stack || String(error), INGESTION_CONFIG.MAX_RAW_TEXT_LENGTH),
          dedupe_key: 'FETCH_ERROR_' + Utilities.getUuid(),
          ingestion_status: 'fetch_error'
        }));
      }

      Utilities.sleep(250);
    });

    if (rowsToAppend.length) {
      appendRows_(context.rawLogSheet, rowsToAppend);
      summary.rows_appended = rowsToAppend.length;
    }

    persistRunSummary_(summary);
    log_('Daily ingestion complete.', summary);
    return summary;
  } catch (error) {
    log_('Daily ingestion failed fatally.', {
      error: error.message,
      stack: error.stack
    });
    throw error;
  } finally {
    lock.releaseLock();
  }
}

function setupDailyTrigger() {
  var handlerName = 'runDailyIngestion';
  var existingTriggers = ScriptApp.getProjectTriggers();

  existingTriggers.forEach(function (trigger) {
    if (trigger.getHandlerFunction() === handlerName) {
      ScriptApp.deleteTrigger(trigger);
    }
  });

  var trigger = ScriptApp.newTrigger(handlerName)
    .timeBased()
    .everyDays(1)
    .atHour(INGESTION_CONFIG.DEFAULT_TRIGGER_HOUR)
    .create();

  PropertiesService.getScriptProperties().setProperty(
    INGESTION_CONFIG.PROPERTY_TRIGGER_SET_AT,
    new Date().toISOString()
  );

  log_('Daily trigger configured.', {
    handler: handlerName,
    triggerId: trigger.getUniqueId ? trigger.getUniqueId() : 'created',
    hour: INGESTION_CONFIG.DEFAULT_TRIGGER_HOUR
  });
}

function loadWorkbookContext_() {
  var spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  if (!spreadsheet) {
    throw new Error('No active spreadsheet found. Bind this script to the Google Sheets version of the workbook.');
  }

  var sourceSheet = getRequiredSheet_(spreadsheet, INGESTION_CONFIG.SOURCE_MASTER_SHEET);
  var rawLogSheet = getRequiredSheet_(spreadsheet, INGESTION_CONFIG.RAW_SOURCE_LOG_SHEET);
  var sourceData = readSheetAsObjects_(sourceSheet);
  var rawLogData = readSheetAsObjects_(rawLogSheet);

  assertRequiredColumns_(sourceData.headers, INGESTION_CONFIG.REQUIRED_SOURCE_COLUMNS, sourceSheet.getName());
  assertRequiredColumns_(rawLogData.headers, INGESTION_CONFIG.REQUIRED_RAW_LOG_COLUMNS, rawLogSheet.getName());

  return {
    spreadsheet: spreadsheet,
    timeZone: spreadsheet.getSpreadsheetTimeZone() || Session.getScriptTimeZone() || 'GMT',
    sourceSheet: sourceSheet,
    rawLogSheet: rawLogSheet,
    sourceRows: sourceData.rows,
    sourceHeaders: sourceData.headers,
    rawLogRows: rawLogData.rows,
    rawLogHeaders: rawLogData.headers
  };
}

function getRequiredSheet_(spreadsheet, sheetName) {
  var sheet = spreadsheet.getSheetByName(sheetName);
  if (!sheet) {
    throw new Error('Required sheet not found: ' + sheetName);
  }
  return sheet;
}

function readSheetAsObjects_(sheet) {
  var values = sheet.getDataRange().getValues();
  if (!values.length) {
    throw new Error('Sheet has no rows: ' + sheet.getName());
  }

  var headers = values[0].map(function (header) {
    return cleanWhitespace_(String(header || ''));
  });

  var rows = [];
  for (var i = 1; i < values.length; i += 1) {
    var rowValues = values[i];
    if (isBlankRow_(rowValues)) {
      continue;
    }

    var rowObject = {};
    headers.forEach(function (header, index) {
      rowObject[header] = rowValues[index];
    });
    rowObject.__row_number = i + 1;
    rows.push(rowObject);
  }

  return {
    headers: headers,
    rows: rows
  };
}

function assertRequiredColumns_(headers, requiredHeaders, sheetName) {
  var missing = requiredHeaders.filter(function (requiredHeader) {
    return headers.indexOf(requiredHeader) === -1;
  });

  if (missing.length) {
    throw new Error('Missing required columns on ' + sheetName + ': ' + missing.join(', '));
  }
}

function getActiveSources_(sourceRows) {
  return sourceRows.filter(function (row) {
    return normalizeToken_(row.active_flag) === INGESTION_CONFIG.ACTIVE_FLAG_VALUE;
  });
}

function loadExistingDedupeKeys_(rawLogRows) {
  var dedupeKeys = new Set();
  rawLogRows.forEach(function (row) {
    var key = cleanWhitespace_(String(row.dedupe_key || ''));
    if (key) {
      dedupeKeys.add(key);
    }
  });
  return dedupeKeys;
}

function createRawIdFactory_(timeZone) {
  var base = Utilities.formatDate(new Date(), timeZone, "yyyyMMdd'T'HHmmss");
  var suffix = Utilities.getUuid().split('-')[0];
  var counter = 0;

  return function () {
    counter += 1;
    return 'RAW_' + base + '_' + suffix + '_' + padNumber_(counter, 4);
  };
}

function fetchItemsForSource_(source) {
  var ingestionType = normalizeToken_(source.ingestion_source_type);
  var fetchMethod = normalizeToken_(source.fetch_method);

  if (!INGESTION_CONFIG.SUPPORTED_INGESTION_TYPES[ingestionType]) {
    throw new Error('Unsupported ingestion_source_type "' + source.ingestion_source_type + '" for source ' + source.source_id);
  }

  if (!INGESTION_CONFIG.SUPPORTED_FETCH_METHODS[fetchMethod]) {
    throw new Error('Unsupported fetch_method "' + source.fetch_method + '" for source ' + source.source_id);
  }

  if (ingestionType === 'rss' || fetchMethod === 'feed') {
    return fetchFeedItems_(source);
  }

  if (ingestionType === 'static_html' || fetchMethod === 'html_list') {
    return fetchHtmlListItems_(source);
  }

  throw new Error('No fetch strategy matched source ' + source.source_id);
}

function fetchFeedItems_(source) {
  var feedUrl = firstPopulatedString_(source.source_feed_url, source.source_url);
  if (!feedUrl) {
    throw new Error('Feed source is missing source_feed_url and source_url.');
  }

  var response = fetchUrlWithRetries_(feedUrl);
  var xmlText = response.getContentText();
  var document = XmlService.parse(xmlText);
  var root = document.getRootElement();
  var entries = [];

  if (root.getName() === 'rss') {
    var channel = getFirstChildByLocalName_(root, 'channel');
    entries = channel ? getChildrenByLocalName_(channel, 'item') : [];
  } else if (root.getName() === 'feed') {
    entries = getChildrenByLocalName_(root, 'entry');
  } else {
    entries = findDescendantsByLocalName_(root, 'item');
  }

  var items = entries.map(function (entry, index) {
    var title = getFirstTextByLocalName_(entry, ['title']);
    var link = getFeedEntryLink_(entry);
    var publishDate = getFirstTextByLocalName_(entry, ['pubDate', 'published', 'updated', 'date']);
    var body = getFirstTextByLocalName_(entry, ['description', 'summary', 'content', 'encoded']);
    var bodyText = cleanHtmlToText_(body);

    return {
      item_title: cleanWhitespace_(title),
      item_url: resolveUrl_(link, feedUrl),
      source_publish_date: parseDateLoose_(publishDate),
      raw_snippet: truncateText_(bodyText, INGESTION_CONFIG.MAX_SNIPPET_LENGTH),
      raw_text: truncateText_(bodyText, INGESTION_CONFIG.MAX_RAW_TEXT_LENGTH),
      _score: 10,
      _position: index
    };
  });

  return finalizeExtractedItems_(items, source, feedUrl);
}

function fetchHtmlListItems_(source) {
  var pageUrl = firstPopulatedString_(source.source_url, source.source_feed_url);
  if (!pageUrl) {
    throw new Error('HTML source is missing source_url.');
  }

  var response = fetchUrlWithRetries_(pageUrl);
  var html = response.getContentText();
  var candidates = [];

  candidates = candidates.concat(extractItemsFromJsonLd_(html, pageUrl));
  candidates = candidates.concat(extractItemsFromHtmlAnchors_(html, pageUrl, source));

  return finalizeExtractedItems_(candidates, source, pageUrl);
}

function fetchUrlWithRetries_(url) {
  var lastError;

  for (var attempt = 1; attempt <= INGESTION_CONFIG.FETCH_RETRIES; attempt += 1) {
    try {
      var response = UrlFetchApp.fetch(url, {
        muteHttpExceptions: true,
        followRedirects: true,
        headers: {
          'User-Agent': INGESTION_CONFIG.USER_AGENT,
          Accept: INGESTION_CONFIG.ACCEPT_HEADER
        }
      });

      var statusCode = response.getResponseCode();
      if (statusCode >= 200 && statusCode < 300) {
        return response;
      }

      var bodyExcerpt = truncateText_(response.getContentText(), 500);
      var errorMessage = 'HTTP ' + statusCode + ' for ' + url + '. Body: ' + bodyExcerpt;

      if ((statusCode === 429 || statusCode >= 500) && attempt < INGESTION_CONFIG.FETCH_RETRIES) {
        Utilities.sleep(INGESTION_CONFIG.RETRY_SLEEP_MS * attempt);
        continue;
      }

      throw new Error(errorMessage);
    } catch (error) {
      lastError = error;
      if (attempt < INGESTION_CONFIG.FETCH_RETRIES) {
        Utilities.sleep(INGESTION_CONFIG.RETRY_SLEEP_MS * attempt);
      }
    }
  }

  throw lastError || new Error('Unknown fetch error for ' + url);
}

function extractItemsFromJsonLd_(html, baseUrl) {
  var matches = html.match(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>/gi) || [];
  var items = [];

  matches.forEach(function (scriptBlock, index) {
    var jsonText = scriptBlock
      .replace(/^<script\b[^>]*>/i, '')
      .replace(/<\/script>$/i, '')
      .replace(/^\s*<!--/, '')
      .replace(/-->\s*$/, '')
      .trim();

    if (!jsonText) {
      return;
    }

    try {
      var parsed = JSON.parse(jsonText);
      collectJsonLdItems_(parsed, items, baseUrl, index);
    } catch (error) {
      log_('Skipping invalid JSON-LD block.', {
        error: error.message
      });
    }
  });

  return items;
}

function collectJsonLdItems_(node, items, baseUrl, positionSeed) {
  if (!node) {
    return;
  }

  if (Array.isArray(node)) {
    node.forEach(function (child, index) {
      collectJsonLdItems_(child, items, baseUrl, positionSeed + index);
    });
    return;
  }

  if (typeof node !== 'object') {
    return;
  }

  var candidate = toJsonLdCandidate_(node, baseUrl, positionSeed);
  if (candidate) {
    items.push(candidate);
  }

  Object.keys(node).forEach(function (key) {
    if (typeof node[key] === 'object') {
      collectJsonLdItems_(node[key], items, baseUrl, positionSeed);
    }
  });
}

function toJsonLdCandidate_(node, baseUrl, position) {
  var itemNode = node.item && typeof node.item === 'object' ? node.item : null;
  var typeValues = arrayify_(node['@type']).concat(itemNode ? arrayify_(itemNode['@type']) : []);
  var joinedTypes = typeValues.join('|').toLowerCase();
  var looksArticleLike = /newsarticle|article|blogposting|reportage|listitem/i.test(joinedTypes) ||
    ((!joinedTypes || /thing/i.test(joinedTypes)) && (node.headline || node.name || (itemNode && (itemNode.headline || itemNode.name))));

  if (!looksArticleLike) {
    return null;
  }

  var url = firstPopulatedString_(
    node.url,
    node['@id'],
    node.mainEntityOfPage && node.mainEntityOfPage.url,
    node.mainEntityOfPage && node.mainEntityOfPage['@id'],
    itemNode && itemNode.url,
    itemNode && itemNode['@id']
  );

  var title = firstPopulatedString_(
    node.headline,
    node.name,
    node.title,
    itemNode && itemNode.headline,
    itemNode && itemNode.name,
    itemNode && itemNode.title
  );

  var description = firstPopulatedString_(
    node.description,
    node.abstract,
    node.articleBody,
    itemNode && itemNode.description,
    itemNode && itemNode.abstract,
    itemNode && itemNode.articleBody
  );

  var publishDate = firstPopulatedString_(
    node.datePublished,
    node.dateCreated,
    node.dateModified,
    itemNode && itemNode.datePublished,
    itemNode && itemNode.dateCreated,
    itemNode && itemNode.dateModified
  );

  if (!title && !url) {
    return null;
  }

  var descriptionText = cleanHtmlToText_(description);

  return {
    item_title: cleanWhitespace_(title),
    item_url: resolveUrl_(url, baseUrl),
    source_publish_date: parseDateLoose_(publishDate),
    raw_snippet: truncateText_(descriptionText, INGESTION_CONFIG.MAX_SNIPPET_LENGTH),
    raw_text: truncateText_(descriptionText, INGESTION_CONFIG.MAX_RAW_TEXT_LENGTH),
    _score: 8,
    _position: position
  };
}

function extractItemsFromHtmlAnchors_(html, baseUrl, source) {
  var sanitizedHtml = stripNoiseBlocks_(html);
  var anchorRegex = /<a\b([^>]*?)href\s*=\s*(["'])(.*?)\2([^>]*)>([\s\S]*?)<\/a>/gi;
  var items = [];
  var match;
  var scanned = 0;

  while ((match = anchorRegex.exec(sanitizedHtml)) !== null && scanned < INGESTION_CONFIG.MAX_ANCHOR_CANDIDATES) {
    scanned += 1;

    var href = cleanWhitespace_(match[3]);
    var title = cleanHtmlToText_(match[5]);
    var itemUrl = resolveUrl_(href, baseUrl);

    if (!shouldKeepCandidate_(source, itemUrl, title)) {
      continue;
    }

    var contextStart = Math.max(0, match.index - 700);
    var contextEnd = Math.min(sanitizedHtml.length, anchorRegex.lastIndex + 700);
    var contextHtml = sanitizedHtml.substring(contextStart, contextEnd);
    var contextText = cleanHtmlToText_(contextHtml);
    var publishDate = extractPublishDateFromContext_(contextHtml, contextText);
    var snippet = buildContextSnippet_(contextText, title);
    var score = scoreHtmlCandidate_(source, itemUrl, title, publishDate, snippet);

    if (score < 2) {
      continue;
    }

    items.push({
      item_title: title,
      item_url: itemUrl,
      source_publish_date: publishDate,
      raw_snippet: truncateText_(snippet, INGESTION_CONFIG.MAX_SNIPPET_LENGTH),
      raw_text: truncateText_(contextText, INGESTION_CONFIG.MAX_RAW_TEXT_LENGTH),
      _score: score,
      _position: match.index
    });
  }

  return items;
}

function finalizeExtractedItems_(items, source, baseUrl) {
  var bestByKey = {};

  items.forEach(function (item, index) {
    if (!item) {
      return;
    }

    var title = cleanWhitespace_(String(item.item_title || ''));
    var resolvedUrl = resolveUrl_(item.item_url || '', baseUrl);
    var canonicalUrl = canonicalizeUrl_(resolvedUrl) || resolvedUrl;
    var publishDate = parseDateLoose_(item.source_publish_date);
    var snippet = truncateText_(cleanHtmlToText_(item.raw_snippet || item.raw_text || ''), INGESTION_CONFIG.MAX_SNIPPET_LENGTH);
    var rawText = truncateText_(cleanHtmlToText_(item.raw_text || item.raw_snippet || ''), INGESTION_CONFIG.MAX_RAW_TEXT_LENGTH);
    var score = Number(item._score || 0);
    var position = Number(item._position || index);

    if (!shouldKeepCandidate_(source, canonicalUrl, title)) {
      return;
    }

    if (!title && !canonicalUrl) {
      return;
    }

    if (!snippet && rawText) {
      snippet = truncateText_(rawText, INGESTION_CONFIG.MAX_SNIPPET_LENGTH);
    }

    var key = canonicalUrl || (normalizeTextForHash_(title) + '|' + formatCandidateDateKey_(publishDate));
    var candidate = {
      item_title: title,
      item_url: canonicalUrl || '',
      source_publish_date: publishDate,
      raw_snippet: snippet,
      raw_text: rawText,
      _score: score,
      _position: position
    };

    if (!bestByKey[key] || isBetterCandidate_(candidate, bestByKey[key])) {
      bestByKey[key] = candidate;
    }
  });

  var finalizedItems = Object.keys(bestByKey).map(function (key) {
    return bestByKey[key];
  });

  finalizedItems.sort(function (left, right) {
    if (right._score !== left._score) {
      return right._score - left._score;
    }
    return left._position - right._position;
  });

  return finalizedItems.slice(0, INGESTION_CONFIG.MAX_ITEMS_PER_SOURCE).map(function (item) {
    delete item._score;
    delete item._position;
    return item;
  });
}

function shouldKeepCandidate_(source, itemUrl, title) {
  var normalizedTitle = cleanWhitespace_(String(title || ''));
  if (!normalizedTitle || normalizedTitle.length < 12 || normalizedTitle.length > 220) {
    return false;
  }

  if (NAV_TEXT_PATTERNS.some(function (pattern) { return pattern.test(normalizedTitle); })) {
    return false;
  }

  if (!itemUrl || !/^https?:\/\//i.test(itemUrl)) {
    return false;
  }

  if (GENERAL_BLOCKED_URL_PATTERNS.some(function (pattern) { return pattern.test(itemUrl); })) {
    return false;
  }

  var override = SOURCE_PARSER_OVERRIDES[source.source_id];
  if (override && override.blockedUrlPatterns && override.blockedUrlPatterns.some(function (pattern) { return pattern.test(itemUrl); })) {
    return false;
  }

  return /[A-Za-z]/.test(normalizedTitle);
}

function scoreHtmlCandidate_(source, itemUrl, title, publishDate, snippet) {
  var score = 0;

  if (itemUrl) {
    score += 1;
  }
  if (title && title.length >= 20 && title.length <= 160) {
    score += 2;
  }
  if (ARTICLE_PATH_HINTS.some(function (pattern) { return pattern.test(itemUrl || ''); })) {
    score += 3;
  }
  if (publishDate) {
    score += 1;
  }
  if (snippet && snippet.length >= 40) {
    score += 1;
  }
  if (source && normalizeToken_(source.source_type) === 'official') {
    score += 1;
  }
  if (/\/vehicle\//i.test(itemUrl || '')) {
    score -= 3;
  }

  return score;
}

function buildDedupeKey_(source, item) {
  var publishDateKey = '';
  if (item.source_publish_date instanceof Date && !isNaN(item.source_publish_date.getTime())) {
    publishDateKey = Utilities.formatDate(item.source_publish_date, 'GMT', 'yyyy-MM-dd');
  } else {
    publishDateKey = cleanWhitespace_(String(item.source_publish_date || ''));
  }

  var rawValue = [
    cleanWhitespace_(String(source.source_id || '')),
    canonicalizeUrl_(item.item_url || '') || '',
    normalizeTextForHash_(item.item_title || ''),
    publishDateKey
  ].join('||');

  return sha256Hex_(rawValue);
}

function buildRawLogRow_(headers, valuesByHeader) {
  return headers.map(function (header) {
    return Object.prototype.hasOwnProperty.call(valuesByHeader, header) ? valuesByHeader[header] : '';
  });
}

function appendRows_(sheet, rows) {
  var startRow = sheet.getLastRow() + 1;
  var startColumn = 1;

  sheet.getRange(startRow, startColumn, rows.length, rows[0].length).setValues(rows);
}

function persistRunSummary_(summary) {
  var properties = PropertiesService.getScriptProperties();
  properties.setProperty(INGESTION_CONFIG.PROPERTY_LAST_RUN_AT, new Date().toISOString());
  properties.setProperty(INGESTION_CONFIG.PROPERTY_LAST_SUMMARY, JSON.stringify(summary));
}

function getFeedEntryLink_(entry) {
  var linkElements = getChildrenByLocalName_(entry, 'link');
  for (var i = 0; i < linkElements.length; i += 1) {
    var hrefAttribute = linkElements[i].getAttribute('href');
    if (hrefAttribute && hrefAttribute.getValue()) {
      return hrefAttribute.getValue();
    }
    if (linkElements[i].getText()) {
      return linkElements[i].getText();
    }
  }

  return getFirstTextByLocalName_(entry, ['link', 'id']);
}

function getChildrenByLocalName_(element, localName) {
  var children = element.getChildren();
  var matches = [];

  for (var i = 0; i < children.length; i += 1) {
    if (children[i].getName() === localName) {
      matches.push(children[i]);
    }
  }

  return matches;
}

function getFirstChildByLocalName_(element, localName) {
  var children = getChildrenByLocalName_(element, localName);
  return children.length ? children[0] : null;
}

function getFirstTextByLocalName_(element, localNames) {
  var names = Array.isArray(localNames) ? localNames : [localNames];
  for (var i = 0; i < names.length; i += 1) {
    var child = getFirstChildByLocalName_(element, names[i]);
    if (child && child.getText()) {
      return child.getText();
    }
  }
  return '';
}

function findDescendantsByLocalName_(element, localName) {
  var matches = [];
  var children = element.getChildren();

  for (var i = 0; i < children.length; i += 1) {
    if (children[i].getName() === localName) {
      matches.push(children[i]);
    }
    matches = matches.concat(findDescendantsByLocalName_(children[i], localName));
  }

  return matches;
}

function extractPublishDateFromContext_(contextHtml, contextText) {
  var datetimeMatch = contextHtml.match(/\bdatetime=["']([^"']+)["']/i);
  if (datetimeMatch) {
    return parseDateLoose_(datetimeMatch[1]);
  }

  var text = contextText || '';
  var isoMatch = text.match(/\b20\d{2}-\d{2}-\d{2}(?:[T\s]\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:?\d{2})?)?\b/);
  if (isoMatch) {
    return parseDateLoose_(isoMatch[0]);
  }

  var longDateMatch = text.match(/\b(?:Jan|January|Feb|February|Mar|March|Apr|April|May|Jun|June|Jul|July|Aug|August|Sep|Sept|September|Oct|October|Nov|November|Dec|December)\.?\s+\d{1,2},\s+20\d{2}\b/i);
  if (longDateMatch) {
    return parseDateLoose_(longDateMatch[0]);
  }

  return '';
}

function buildContextSnippet_(contextText, title) {
  var text = cleanWhitespace_(contextText || '');
  if (!text) {
    return '';
  }

  if (title) {
    var index = text.toLowerCase().indexOf(String(title).toLowerCase());
    if (index >= 0) {
      var afterTitle = text.substring(index + title.length).trim();
      if (afterTitle) {
        return truncateText_(afterTitle, INGESTION_CONFIG.MAX_SNIPPET_LENGTH);
      }
    }
  }

  return truncateText_(text, INGESTION_CONFIG.MAX_SNIPPET_LENGTH);
}

function stripNoiseBlocks_(html) {
  return String(html || '')
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg\b[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');
}

function cleanHtmlToText_(value) {
  if (value === null || value === undefined) {
    return '';
  }

  var text = String(value)
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/p>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');

  text = decodeHtmlEntities_(text);
  return cleanWhitespace_(text);
}

function decodeHtmlEntities_(text) {
  var decoded = String(text || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>');

  decoded = decoded.replace(/&#(\d+);/g, function (match, code) {
    return String.fromCharCode(Number(code));
  });

  decoded = decoded.replace(/&#x([0-9a-f]+);/gi, function (match, code) {
    return String.fromCharCode(parseInt(code, 16));
  });

  return decoded;
}

function resolveUrl_(url, baseUrl) {
  var value = cleanWhitespace_(String(url || ''));
  if (!value) {
    return '';
  }

  try {
    return new URL(value, baseUrl).toString();
  } catch (error) {
    return resolveRelativeUrlFallback_(value, baseUrl);
  }
}

function canonicalizeUrl_(url) {
  var value = cleanWhitespace_(String(url || ''));
  if (!value) {
    return '';
  }

  try {
    var parsed = new URL(value);
    var removableParams = [
      'utm_source',
      'utm_medium',
      'utm_campaign',
      'utm_term',
      'utm_content',
      'utm_id',
      'fbclid',
      'gclid',
      'mc_cid',
      'mc_eid'
    ];

    removableParams.forEach(function (param) {
      parsed.searchParams.delete(param);
    });

    parsed.hash = '';
    var normalized = parsed.toString();
    return normalized.endsWith('/') ? normalized.slice(0, -1) : normalized;
  } catch (error) {
    return canonicalizeUrlFallback_(value);
  }
}

function parseDateLoose_(value) {
  if (!value) {
    return '';
  }

  if (Object.prototype.toString.call(value) === '[object Date]' && !isNaN(value.getTime())) {
    return value;
  }

  var text = cleanWhitespace_(String(value));
  if (!text) {
    return '';
  }

  var normalizedText = text.replace(/\s+/g, ' ').replace(/\.(?=\s+\d{1,2},)/g, '');
  var parsed = new Date(normalizedText);
  if (!isNaN(parsed.getTime())) {
    return parsed;
  }

  return text;
}

function firstPopulatedString_() {
  for (var i = 0; i < arguments.length; i += 1) {
    if (arguments[i] === null || arguments[i] === undefined) {
      continue;
    }

    var value = cleanWhitespace_(String(arguments[i]));
    if (value) {
      return value;
    }
  }
  return '';
}

function arrayify_(value) {
  if (value === null || value === undefined) {
    return [];
  }
  return Array.isArray(value) ? value : [value];
}

function normalizeToken_(value) {
  return cleanWhitespace_(String(value || '')).toLowerCase();
}

function normalizeTextForHash_(value) {
  return cleanWhitespace_(String(value || '')).toLowerCase();
}

function formatCandidateDateKey_(value) {
  if (value instanceof Date && !isNaN(value.getTime())) {
    return Utilities.formatDate(value, 'GMT', 'yyyy-MM-dd');
  }
  return cleanWhitespace_(String(value || '')).toLowerCase();
}

function cleanWhitespace_(value) {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

function truncateText_(value, maxLength) {
  var text = cleanWhitespace_(String(value || ''));
  if (!text || text.length <= maxLength) {
    return text;
  }
  return text.substring(0, maxLength - 3).trim() + '...';
}

function isBlankRow_(rowValues) {
  return rowValues.every(function (value) {
    return value === '' || value === null;
  });
}

function isBetterCandidate_(candidate, existing) {
  if (candidate._score !== existing._score) {
    return candidate._score > existing._score;
  }
  return (candidate.raw_text || '').length > (existing.raw_text || '').length;
}

function sha256Hex_(value) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(value || ''), Utilities.Charset.UTF_8);
  var output = [];

  for (var i = 0; i < bytes.length; i += 1) {
    var byte = bytes[i];
    var normalized = byte < 0 ? byte + 256 : byte;
    output.push(('0' + normalized.toString(16)).slice(-2));
  }

  return output.join('');
}

function padNumber_(value, width) {
  var text = String(value);
  while (text.length < width) {
    text = '0' + text;
  }
  return text;
}

function resolveRelativeUrlFallback_(value, baseUrl) {
  if (/^https?:\/\//i.test(value)) {
    return value;
  }
  if (!baseUrl) {
    return value;
  }

  var base = String(baseUrl);
  var rootMatch = base.match(/^(https?:\/\/[^/]+)/i);
  var root = rootMatch ? rootMatch[1] : '';

  if (value.indexOf('//') === 0 && rootMatch) {
    var schemeMatch = base.match(/^(https?):\/\//i);
    return (schemeMatch ? schemeMatch[1] : 'https') + ':' + value;
  }

  if (value.charAt(0) === '/' && root) {
    return root + value;
  }

  if (!root) {
    return value;
  }

  var baseWithoutQuery = base.replace(/[?#].*$/, '');
  var baseDir = baseWithoutQuery.replace(/\/[^/]*$/, '/');
  return baseDir + value.replace(/^\.\//, '');
}

function canonicalizeUrlFallback_(value) {
  var stripped = value.replace(/#.*$/, '');
  var parts = stripped.split('?');
  if (parts.length < 2) {
    return stripped.replace(/\/$/, '');
  }

  var trackingKeys = [
    'utm_source',
    'utm_medium',
    'utm_campaign',
    'utm_term',
    'utm_content',
    'utm_id',
    'fbclid',
    'gclid',
    'mc_cid',
    'mc_eid'
  ];

  var keepers = parts[1].split('&').filter(function (pair) {
    var key = pair.split('=')[0];
    return trackingKeys.indexOf(key) === -1;
  });

  var rebuilt = parts[0] + (keepers.length ? '?' + keepers.join('&') : '');
  return rebuilt.replace(/\/$/, '');
}

function log_(message, details) {
  if (details === undefined) {
    Logger.log(message);
    console.log(message);
    return;
  }

  var serialized;
  try {
    serialized = JSON.stringify(details);
  } catch (error) {
    serialized = String(details);
  }

  Logger.log(message + ' ' + serialized);
  console.log(message + ' ' + serialized);
}
