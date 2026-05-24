# Architecture & Developer Guide

## Module Overview

### `index.html` — UI Layer
- Multi-step wizard (Upload → Password → Processing → Results)
- Tailwind CSS dark theme
- Tabbed results view: Holdings | Transactions | Demat (ETF/SGB) | JSON
- Summary cards: Total Value, Returns%*, MF|Demat count, CAS Type

### `app.js` — Application Controller

| Module | Responsibility |
|--------|---------------|
| `CONFIG` | Google API keys, PDF.js worker URL, file limits |
| `ErrorHandler` | Show/hide global errors and password-specific errors |
| `FileHandler` | Drag-drop upload, file validation, Google Drive import |
| `PDFProcessor` | PDF.js integration — decrypt PDF and extract page text |
| `ExportManager` | Generate JSON blob, Excel workbook (via SheetJS), trigger downloads |
| `GoogleDriveManager` | OAuth flow, Picker API, Drive upload |
| `UIController` | Step navigation, progress bar, tab switching, render results |

### `cas-parser.js` — Parsing Engine

The core intelligence. Converts raw page text into structured portfolio data.

```
Input:  pages[] = [{ pageNumber: 1, text: "..." }, ...]
Output: {
  meta: { cas_type, statement_period, parsed_at, total_pages },
  investor: { name, pan, email, mobile },
  mutual_funds: [{ scheme_name, isin, folio_number, units, nav, invested, valuation, pl, pl_pct, type, ... }],
  demat_holdings: [{ isin, name, type, units, market_price, value }],
  transactions: [{ date, scheme_name, isin, type, description, amount, nav, units }],
  summary: { total_schemes, total_invested, total_valuation, total_unrealised_pl, overall_returns_pct },
  raw_pages: [{ page, text }]
}
```

## Parsing Strategy

### MF Holdings (extractFromSummaryTable)

**Source:** The "Mutual Fund Units Held" summary table near "Grand Total"

**Text pattern:**
```
CODE - Scheme Name   ISINXXXXXXXXXX   FolioNo   DIRECT   Units   NAV   Invested   Valuation   TER_R   .TER_D   Comm   P/L   P/L%
```

**Algorithm:**
1. Find "Grand Total" in text → work backwards up to 10,000 chars
2. Find all ISIN matches (INF + 9 alphanumeric)
3. For each ISIN:
   - **Name extraction:** Split lookback text by ISIN patterns → take last segment → remove "ARN-DIRECT + numbers" noise → find last valid "CODE - Name" pattern
   - **Numeric data:** Regex after ISIN: `folio  DIRECT  units  nav  invested  valuation  ter_r  .ter_d  comm  pl  pl_pct`

**Key insight:** The scheme name for each ISIN appears in the text BETWEEN the previous row's P/L% number and the current ISIN. Noise from "ARN- DIRECT" entries must be cleaned before name extraction.

### Demat Holdings (extractDematHoldings)

**Source:** CDSL "HOLDING STATEMENT AS ON" section

**Text pattern:**
```
ISINXXXXXXXXXX   ISSUER#SECURITY_NAME   current   --   --   --   free_bal   market_price   TOTAL_VALUE
```

**Algorithm:** Single regex captures the entire row:
```javascript
/((?:INF|INE|IN0)\w{8,10})\s+(.+?)\s+([\d.]+|--)\s+--\s+--\s+--\s+([\d.]+|--)\s+([\d.]+)\s+([\d,]+\.\d{2})/g
```

**Key insight:** The three consecutive `--` (frozen/pledge/setup columns) appear ONLY in the holdings table, never in transaction sections. This makes the pattern unambiguous.

**Deduplication:** Same ISIN may match multiple times (transaction + holdings). We keep the entry with the highest total value.

### Transaction Extraction

**Source:** Detail pages with date-based entries

**Pattern:** `DD-Mon-YYYY  Description  Amount  NAV  Units`

Currently basic — captures transactions found near each ISIN in detail sections.

## Data Flow

```
User drops PDF
    → FileHandler.handleFile() → reads as ArrayBuffer
    → UIController.startProcessing()
        → PDFProcessor.extract(buffer, password)
            → pdfjsLib.getDocument({ data: new Uint8Array(buffer.slice(0)), password })
            → page.getTextContent() for each page
            → returns pages[]
        → CASParser.parse(pages)
            → extractFromSummaryTable(fullText) → mutual_funds[]
            → extractDematHoldings(fullText) → demat_holdings[]
            → extractTransactions(fullText) → transactions[]
            → buildSummary() → summary{}
        → ExportManager.setParsedData(parsedData)
        → UIController.showResults(parsedData)
```

## Excel Output (4 sheets)

| Sheet | Columns |
|-------|---------|
| Summary | CAS type, period, investor info, portfolio metrics |
| MF_Holdings | Scheme, Code, ISIN, Folio, Type, AMC, Units, NAV, Invested, Valuation, P/L, P/L%, TER |
| Transactions | Date, Scheme, ISIN, Type, Description, Amount, NAV, Units |
| Demat | ISIN, Security, Type, Units, Market Price, Value |

## Adding Support for New CAS Formats

### To add NSDL CAS support:
1. Get a sample NSDL CAS PDF
2. Extract text with PDF.js and examine page-by-page output
3. Identify the holdings table pattern (likely different column layout)
4. Add a new extraction function in `cas-parser.js`
5. Call it from `parse()` based on `casType === 'NSDL'`

### To add new data fields:
1. Add extraction logic in `cas-parser.js`
2. Add to the `toExcel()` sheet definitions
3. Add column in `index.html` table headers
4. Add rendering in `app.js` `showResults()`

## Error Handling

| Error | Cause | UX |
|-------|-------|-----|
| PasswordException | Wrong PAN | Shows inline error, allows retry |
| Detached ArrayBuffer | PDF.js consumed buffer | Fixed: `buffer.slice(0)` creates copy |
| InvalidPDFException | Corrupted file | Shows global error |
| Empty extraction | Image-based PDF | Shows error message |
| No Grand Total | Non-standard CAS format | Falls back to detail section parsing |

## Browser Compatibility

- Chrome 90+ ✓
- Firefox 90+ ✓
- Safari 15+ ✓
- Edge 90+ ✓

Requires: ES2020+ (matchAll, optional chaining), File API, ArrayBuffer, Blob.

## Security Notes

- Password never stored, logged, or transmitted
- PDF decrypted in browser memory only
- `arrayBuffer.slice(0)` ensures clean copy on each attempt
- No `eval()`, no inline scripts, no external data transmission
- Google Drive features are opt-in and use user's own OAuth consent

---

## Contributing

1. Fork the repo
2. Test with your own CAS PDF
3. If parsing misses data, check the `raw_pages` in JSON output
4. Adjust regex patterns in `cas-parser.js`
5. Submit PR with before/after JSON samples (redact PAN/email)
