# Changelog

## [1.0.0] - 2026-05-24

### Phase 1 MVP — Initial Release

#### Features
- Upload CAS PDF via drag-and-drop or Google Drive import
- Password input with 10-char PAN validation and auto-uppercase
- PDF decryption and text extraction using PDF.js (client-side)
- **MF Holdings parsing** from CDSL summary table:
  - Scheme name, code, ISIN, folio number
  - Closing units, NAV, amount invested, valuation
  - Unrealised P/L (absolute and percentage)
  - TER (regular/direct)
  - Auto-classification: EQUITY, DEBT, INDEX, FLEXI_CAP, ELSS, LIQUID, etc.
- **Demat Holdings parsing** from CDSL holdings section:
  - ETFs (Gold BeES, Nifty 50 BeES, Nifty Next 50, Nasdaq 100, etc.)
  - SGBs (Sovereign Gold Bonds with correct total value)
  - Bond ETFs (Bharat Bond)
  - Market price and total market value
- **Export options:**
  - Download as JSON (structured, analytics-ready)
  - Download as Excel (4 sheets: Summary, MF_Holdings, Transactions, Demat)
  - Save to Google Drive (optional)
- Summary dashboard: Total portfolio value, Returns%*, MF|Demat count, CAS type
- Dark mode responsive UI with multi-step flow
- Error handling: wrong password, invalid PDF, empty extraction

#### Technical
- 100% client-side (no backend, no database, no file uploads)
- PDF.js 3.11.174 for PDF processing
- SheetJS 0.20.1 for Excel generation
- Tailwind CSS (CDN) for styling
- Password retry bug fixed (ArrayBuffer.slice(0) prevents detachment)
- Tested against real CDSL CAS with 17 MF schemes + 7 demat holdings

### Known Issues
- NSDL CAS demat section not yet supported
- Transaction parsing is basic (captures some, may miss complex entries)
- CAMS/KFintech standalone CAS parsing is minimal
- Image-based (scanned) PDFs not supported
