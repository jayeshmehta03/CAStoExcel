# CAS to Excel Converter

> 100% client-side web app that converts password-protected CDSL/NSDL CAS PDFs into structured JSON and Excel — entirely within your browser.

![Privacy](https://img.shields.io/badge/Privacy-100%25%20Client--Side-green) ![License](https://img.shields.io/badge/License-MIT-blue) ![Status](https://img.shields.io/badge/Status-Phase%201%20MVP-orange)

## 🔒 Privacy First

| Guarantee | Detail |
|-----------|--------|
| No backend | Everything runs in your browser |
| No uploads | Files never leave your device |
| No storage | Password used once to decrypt, immediately discarded |
| No analytics | Zero tracking, zero telemetry |
| No database | Nothing persisted anywhere |

## ✨ Features

- 📁 Drag-and-drop PDF upload
- 🔗 Google Drive import (optional, requires API setup)
- 🔐 Password-protected PDF support (auto-uppercase, 10-char PAN validation)
- 📊 **MF Holdings** — scheme name, ISIN, folio, units, NAV, invested, valuation, P/L, P/L%
- 📈 **Demat Holdings** — ETFs, SGBs, Bond ETFs with market values
- 📋 **Transactions** — date, type, amount, units, NAV
- 💾 Export as JSON or multi-sheet Excel
- ☁️ Save to Google Drive (optional)
- 📱 Mobile responsive, dark mode UI

## 🚀 Quick Start

```bash
# Option 1: Just open the HTML file
open index.html

# Option 2: Serve locally (needed for Google Drive features)
python -m http.server 8000
# Then visit http://localhost:8000
```

No build step, no npm install, no dependencies to manage.

## 📂 Project Structure

```
cas-to-excel/
├── index.html          # UI — multi-step flow, tabs, summary cards
├── app.js              # App controller — file handling, PDF.js, UI state, exports
├── cas-parser.js       # CAS parsing engine — extracts structured data from text
├── README.md           # This file
└── ARCHITECTURE.md     # Technical deep-dive for developers
```

## 🏗️ Architecture Overview

```
┌─────────────────────────────────────────────────────────────────┐
│                         index.html                               │
│  Upload → Password → Processing → Results (Holdings/Demat/JSON) │
└─────────────────────────┬───────────────────────────────────────┘
                          │
┌─────────────────────────▼───────────────────────────────────────┐
│                          app.js                                   │
│  FileHandler │ PDFProcessor │ UIController │ ExportManager │ GDrive│
└──────────────┬──────────────┬───────────────────────────────────┘
               │              │
               ▼              ▼
┌──────────────────┐  ┌──────────────────────────────────────────┐
│  PDF.js (CDN)    │  │            cas-parser.js                  │
│  Decrypt + Text  │  │  extractFromSummaryTable() → MF Holdings │
│  Extraction      │  │  extractDematHoldings()    → ETF/SGB      │
└──────────────────┘  │  extractTransactions()     → Txn History  │
                      │  toJSON() / toExcel()      → Exports      │
                      └──────────────────────────────────────────┘
```

## 📋 Supported CAS Formats

| Source | Format | Password | Coverage |
|--------|--------|----------|----------|
| **CDSL** | Combined CAS (Demat + MF) | PAN | ✅ Full support |
| NSDL | Combined CAS | PAN | 🔄 Partial (MF works, demat TBD) |
| CAMS | MF-only CAS | PAN | 🔄 Partial (basic parsing) |
| KFintech | MF-only CAS | PAN | 🔄 Partial (basic parsing) |

## 🧪 Testing

1. Open `index.html` in Chrome/Firefox/Edge
2. Upload a CDSL CAS PDF
3. Enter PAN (10 characters, auto-uppercased)
4. Verify:
   - **Holdings tab**: All MF schemes with correct valuations
   - **Demat tab**: ETFs and SGBs with market values
   - **JSON tab**: Structured output
   - **Excel download**: Multi-sheet workbook

### Test Checklist
- [ ] Correct password → extraction works
- [ ] Wrong password → error shown, retry works
- [ ] All MF schemes captured with P/L
- [ ] All demat holdings captured with correct values
- [ ] Summary cards show combined value
- [ ] JSON download works
- [ ] Excel download works (4 sheets)
- [ ] Mobile layout responsive

## 🔧 Tech Stack

| Component | Library | Version | Purpose |
|-----------|---------|---------|---------|
| UI | Tailwind CSS | CDN | Dark-mode responsive styling |
| PDF | PDF.js | 3.11.174 | Client-side PDF decryption & text extraction |
| Excel | SheetJS (xlsx) | 0.20.1 | Client-side spreadsheet creation |
| Auth | Google Identity Services | Latest | OAuth for Drive access (optional) |
| Picker | Google Picker API | Latest | File selection from Drive (optional) |
| Drive | Google Drive API v3 | Latest | Save files to Drive (optional) |

## ⚙️ Google Drive Setup (Optional)

<details>
<summary>Click to expand setup instructions</summary>

### Step 1: Create Google Cloud Project
1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. Create new project → "CAS to Excel Converter"

### Step 2: Enable APIs
- Google Drive API
- Google Picker API

### Step 3: OAuth Consent Screen
- External user type
- Add scope: `https://www.googleapis.com/auth/drive.file`
- Add test users

### Step 4: Create Credentials
- OAuth 2.0 Client ID (Web application)
- Authorized origins: `http://localhost:8000`, your production domain
- API Key (restrict to Drive + Picker APIs)

### Step 5: Configure
Edit `app.js` CONFIG section:
```javascript
const CONFIG = {
    GOOGLE_CLIENT_ID: 'your-client-id.apps.googleusercontent.com',
    GOOGLE_API_KEY: 'AIzaSy...',
    GOOGLE_APP_ID: '123456789012', // Project number
    ...
};
```
</details>

## 🛣️ Roadmap

### Phase 2 — Enhanced Parsing
- [ ] Parse NSDL CAS demat section
- [ ] Parse CAMS/KFintech standalone CAS
- [ ] Handle multi-holder CAS
- [ ] Capture nominee details
- [ ] Parse transaction history from detail pages

### Phase 3 — Portfolio Analytics
- [ ] XIRR calculation per scheme
- [ ] Capital gains computation (FIFO)
- [ ] Asset allocation pie chart
- [ ] Sector/AMC-wise breakdown
- [ ] Historical NAV comparison

### Phase 4 — Advanced Features
- [ ] ITR Schedule 112A CSV export
- [ ] Multi-CAS merge (combine multiple periods)
- [ ] PWA offline support
- [ ] Dark/light theme toggle
- [ ] Custom parsing rules for new CAS formats

## 🐛 Known Limitations

1. **Image-based PDFs** — Won't work with scanned CAS (needs OCR, not supported)
2. **NSDL Demat** — Only CDSL demat section currently parsed; NSDL demat layout differs
3. **Transactions** — Transaction parsing is basic; may miss some entries in complex CAS
4. **Bharat Bond 2025** — Shows as matured (₹0 value) which is correct behavior

## 📄 License

MIT — Free to use, modify, and distribute.

---

Built with ❤️ for the Indian mutual fund investor community.
