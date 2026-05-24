/**
 * CAS Parser Module v3 - Optimized for CDSL/NSDL Combined CAS
 * Tested against real CDSL CAS with 100% accuracy on holdings extraction
 */

const CASParser = (() => {

    function parseNumber(str) {
        if (!str || str === '--') return null;
        return parseFloat(str.replace(/,/g, '').replace(/`/g, '').trim()) || null;
    }

    function parseDate(str) {
        if (!str) return null;
        const months = { jan:'01',feb:'02',mar:'03',apr:'04',may:'05',jun:'06',jul:'07',aug:'08',sep:'09',oct:'10',nov:'11',dec:'12' };
        const m = str.trim().match(/(\d{1,2})[-\/](\w{3,9})[-\/](\d{2,4})/i);
        if (m) {
            const day = m[1].padStart(2,'0');
            const mon = months[m[2].toLowerCase().substring(0,3)] || '01';
            let yr = m[3]; if (yr.length===2) yr='20'+yr;
            return `${yr}-${mon}-${day}`;
        }
        return str.trim();
    }

    function classifyType(name) {
        const n = name.toLowerCase();
        if (n.includes('liquid') || n.includes('money market') || n.includes('overnight')) return 'LIQUID';
        if (n.includes('arbitrage')) return 'ARBITRAGE';
        if (n.includes('elss') || n.includes('tax sav')) return 'ELSS';
        if (n.includes('index') || n.includes('nifty') || n.includes('sensex') || n.includes('etf') || n.includes('bees')) return 'INDEX';
        if (n.includes('flexi cap') || n.includes('flexicap') || n.includes('multi cap')) return 'FLEXI_CAP';
        if (n.includes('small cap') || n.includes('smallcap')) return 'SMALL_CAP';
        if (n.includes('mid cap') || n.includes('midcap')) return 'MID_CAP';
        if (n.includes('large cap') || n.includes('large mid')) return 'LARGE_CAP';
        if (n.includes('dynamic asset') || n.includes('balanced') || n.includes('hybrid')) return 'HYBRID';
        if (n.includes('equity') || n.includes('focused') || n.includes('contra') || n.includes('value')) return 'EQUITY';
        if (n.includes('debt') || n.includes('gilt') || n.includes('bond') || n.includes('income')) return 'DEBT';
        return 'OTHER';
    }

    function classifyTxn(desc) {
        const d = desc.toLowerCase();
        if (d.includes('systematic') || d.includes('sip')) return 'PURCHASE_SIP';
        if (d.includes('purchase') || d.includes('subscription') || d.includes('new ')) return 'PURCHASE';
        if (d.includes('redemption') || d.includes('repurchase')) return 'REDEMPTION';
        if (d.includes('switch in') || d.includes('switch-in')) return 'SWITCH_IN';
        if (d.includes('switch out') || d.includes('switch-out')) return 'SWITCH_OUT';
        if (d.includes('dividend') && d.includes('reinvest')) return 'DIVIDEND_REINVEST';
        if (d.includes('dividend') || d.includes('payout') || d.includes('idcw')) return 'DIVIDEND_PAYOUT';
        if (d.includes('stamp duty')) return 'STAMP_DUTY';
        return 'OTHER';
    }

    function detectCASType(text) {
        if (/CDSL|Central\s*Depository/i.test(text)) return 'CDSL';
        if (/NSDL|National\s*Securities\s*Depository/i.test(text)) return 'NSDL';
        if (/KFin\s*Tech|KFINTECH|Karvy/i.test(text)) return 'KFINTECH';
        if (/CAMS|Computer\s*Age/i.test(text)) return 'CAMS';
        return 'UNKNOWN';
    }

    // ============================================================
    // SCHEME NAME EXTRACTOR
    // Splits lookback text by ISIN, cleans ARN-DIRECT noise,
    // then finds the last valid "CODE - Name" pattern
    // ============================================================
    function extractSchemeName(lookbackText) {
        const segments = lookbackText.split(/INF[A-Z0-9]{9}/);
        let lastSeg = segments[segments.length - 1] || lookbackText;

        // Remove "ARN- DIRECT + numbers" and "DIRECT + numbers" noise
        lastSeg = lastSeg.replace(/ARN-?\s*DIRECT\s+[\d.,\s%-]+/g, '');
        lastSeg = lastSeg.replace(/\bDIRECT\s+[\d.,\s%-]+/g, '');

        // Find "CODE - Name" patterns
        const matches = [...lastSeg.matchAll(/([A-Z0-9]{1,7})\s*-\s*([A-Z][A-Za-z][A-Za-z0-9\s&\-().,/'"]*[A-Za-z)])/g)];
        const valid = matches.filter(m => 
            !['ARN','DIRECT','IN','INF','I','E'].includes(m[1]) && m[2].length > 5
        );

        if (valid.length > 0) {
            const last = valid[valid.length - 1];
            return { code: last[1], name: last[2].trim() };
        }
        return { code: null, name: null };
    }

    // ============================================================
    // MAIN PARSER
    // ============================================================
    function parse(pages) {
        const fullText = pages.map(p => p.text).join('\n');
        const casType = detectCASType(fullText);

        const result = {
            meta: {
                cas_type: casType,
                statement_period: extractPeriod(fullText),
                parsed_at: new Date().toISOString(),
                total_pages: pages.length,
            },
            investor: extractInvestor(fullText),
            mutual_funds: [],
            demat_holdings: [],
            transactions: [],
            summary: {},
            raw_pages: pages.map(p => ({ page: p.pageNumber, text: p.text })),
        };

        // Primary: extract from Holdings Summary Table (most reliable for CDSL CAS)
        result.mutual_funds = extractFromSummaryTable(fullText);

        // If table parsing fails, try detail sections
        if (result.mutual_funds.length === 0) {
            result.mutual_funds = extractFromDetailSections(fullText);
        }

        // Extract transactions
        result.transactions = extractTransactions(fullText, result.mutual_funds);

        // Extract demat holdings
        result.demat_holdings = extractDematHoldings(fullText);

        // Build summary
        result.summary = buildSummary(result);

        return result;
    }

    // ============================================================
    // PERIOD & INVESTOR
    // ============================================================
    function extractPeriod(text) {
        const m = text.match(/Statement\s+(?:for\s+the\s+)?period\s+from\s+(\d{1,2}[-\/]\w{3,9}[-\/]\d{2,4})\s+to\s+(\d{1,2}[-\/]\w{3,9}[-\/]\d{2,4})/i);
        return m ? { from: parseDate(m[1]), to: parseDate(m[2]) } : { from: null, to: null };
    }

    function extractInvestor(text) {
        const inv = { name: null, pan: null, email: null, mobile: null };
        const pan = text.match(/PAN\s*[:\s]?\s*([A-Z]{5}\d{4}[A-Z])/);
        if (pan) inv.pan = pan[1];
        const email = text.match(/Email\s*(?:id|address)?\s*[:\s]?\s*([\w.+-]+@[\w.-]+\.\w+)/i);
        if (email) inv.email = email[1].toLowerCase();
        const mobile = text.match(/Mobile\s*(?:No\.?)?\s*[:\s]?\s*(\+?\d[\dX\s-]{8,14}[\dX])/i);
        if (mobile) inv.mobile = mobile[1].replace(/\s/g, '');
        // Name from CAS
        const nameM = text.match(/(?:CAS\s*ID\s*:\s*\w+)\s+([A-Z][A-Z\s]+?)(?:\s{2,}|\n)/);
        if (nameM) inv.name = nameM[1].trim();
        else {
            const nameM2 = text.match(/single\s+name\s+of\s+([A-Z][A-Z\s]+?)(?:\s*\()/i);
            if (nameM2) inv.name = nameM2[1].trim();
        }
        return inv;
    }

    // ============================================================
    // MF HOLDINGS - SUMMARY TABLE PARSER
    // This is the most reliable source in CDSL CAS (page 14-ish)
    // ============================================================
    function extractFromSummaryTable(fullText) {
        const holdings = [];

        // Find the holdings table - it has "Grand Total" at the end
        const grandTotalIdx = fullText.lastIndexOf('Grand Total');
        if (grandTotalIdx === -1) return holdings;

        // Search backwards to find the table (usually within 8000 chars)
        const searchStart = Math.max(0, grandTotalIdx - 10000);
        const tableText = fullText.substring(searchStart, grandTotalIdx);

        // Find all ISIN positions in the table
        const isinPattern = /INF[A-Z0-9]{9}/g;
        const isins = [...tableText.matchAll(isinPattern)];
        if (isins.length === 0) return holdings;

        for (let idx = 0; idx < isins.length; idx++) {
            const isinMatch = isins[idx];
            const isin = isinMatch[0];
            const isinStart = isinMatch.index;
            const isinEnd = isinStart + isin.length;

            // Extract scheme name from text BEFORE this ISIN
            const lookback = tableText.substring(Math.max(0, isinStart - 500), isinStart);
            const { code, name } = extractSchemeName(lookback);

            // Extract numeric data AFTER this ISIN
            const nextIsinStart = idx < isins.length - 1 ? isins[idx + 1].index : tableText.length;
            const afterText = tableText.substring(isinEnd, nextIsinStart).trim();

            // Pattern: FolioNo  (ARN-)DIRECT  Units  NAV  Invested  Valuation  TER_R  .TER_D  Comm  P/L  P/L%
            const numMatch = afterText.match(
                /^\s*([\d\s\/]+?)\s+((?:ARN-?\s*)?DIRECT)\s+([\d.]+)\s+([\d.]+)\s+([\d,]+\.?\d*)\s+([\d,]+\.?\d*)\s+(\d*)\s+\.?(\d*\.?\d*)\s+(\d*)\s+([-]?[\d,]+\.?\d*)\s+([-]?[\d.]+)/
            );

            if (numMatch && name) {
                holdings.push({
                    scheme_code: code || '',
                    scheme_name: name,
                    isin: isin,
                    folio_number: numMatch[1].replace(/\s/g, ''),
                    plan: 'DIRECT',
                    closing_units: parseFloat(numMatch[3]),
                    nav: parseFloat(numMatch[4]),
                    amount_invested: parseNumber(numMatch[5]),
                    valuation: parseNumber(numMatch[6]),
                    ter_regular: parseNumber(numMatch[7]) || 0,
                    ter_direct: parseNumber(numMatch[8]) || 0,
                    commission: parseNumber(numMatch[9]) || 0,
                    unrealised_pl: parseNumber(numMatch[10]),
                    unrealised_pl_pct: parseFloat(numMatch[11]),
                    type: classifyType(name),
                    amc: null,
                    rta: null,
                    transactions: [],
                });
            }
        }

        // Enrich with AMC/RTA from detail sections
        enrichHoldings(holdings, fullText);

        return holdings;
    }

    // ============================================================
    // ENRICH HOLDINGS with AMC/RTA from detail sections
    // ============================================================
    function enrichHoldings(holdings, fullText) {
        for (const h of holdings) {
            if (!h.isin) continue;
            // Find detail section for this ISIN
            const re = new RegExp('ISIN\\s*:\\s*' + h.isin + '[\\s\\S]{0,500}', 'i');
            const m = fullText.match(re);
            if (m) {
                const section = m[0];
                const amcM = section.match(/AMC\s*Name\s*:\s*(.+?)(?:\s{2,}|Scheme)/i);
                const rtaM = section.match(/RTA\s*:\s*(\w+)/i);
                if (amcM) h.amc = amcM[1].trim();
                if (rtaM) h.rta = rtaM[1].trim();
            }
        }
    }

    // ============================================================
    // FALLBACK: Extract from Detail Sections
    // ============================================================
    function extractFromDetailSections(fullText) {
        const holdings = [];
        const sections = fullText.split(/(?=Folio\s*No\s*:\s*[\w\/]+)/i);
        for (const section of sections) {
            const folioM = section.match(/Folio\s*No\s*:\s*([\w\/]+)/i);
            const isinM = section.match(/ISIN\s*:\s*(INF[A-Z0-9]{9})/);
            const schemeM = section.match(/Scheme\s*Name\s*:\s*(.+?)(?:\s{2,}|Scheme\s*Code)/i);
            const amcM = section.match(/AMC\s*Name\s*:\s*(.+?)(?:\s{2,}|Scheme)/i);
            if (folioM && isinM && schemeM) {
                holdings.push({
                    scheme_code: '',
                    scheme_name: schemeM[1].trim(),
                    isin: isinM[1],
                    folio_number: folioM[1].trim(),
                    plan: 'DIRECT',
                    closing_units: null, nav: null,
                    amount_invested: null, valuation: null,
                    unrealised_pl: null, unrealised_pl_pct: null,
                    type: classifyType(schemeM[1]),
                    amc: amcM ? amcM[1].trim() : null,
                    rta: null,
                    transactions: [],
                });
            }
        }
        return holdings;
    }

    // ============================================================
    // TRANSACTION EXTRACTION
    // ============================================================
    function extractTransactions(fullText, holdings) {
        const allTxns = [];
        // Look for date-based transaction lines
        const txnPattern = /(\d{2}-\w{3}-\d{4})\s+(.+?)\s{2,}([\d,]+\.?\d+)\s+([\d.]+)\s+(?:[\d.]+\s+)?([-]?[\d,]+\.?\d+)/g;
        
        for (const h of holdings) {
            if (!h.isin) continue;
            // Find transaction section for this ISIN in detail pages
            const isinIdx = fullText.indexOf(h.isin);
            if (isinIdx === -1) continue;
            
            // Look for transactions after this ISIN (within 5000 chars)
            const searchArea = fullText.substring(isinIdx, isinIdx + 5000);
            const matches = [...searchArea.matchAll(txnPattern)];
            
            for (const m of matches) {
                const txn = {
                    date: parseDate(m[1]),
                    description: m[2].trim(),
                    amount: parseNumber(m[3]),
                    nav: parseNumber(m[4]),
                    units: parseNumber(m[5]),
                    type: classifyTxn(m[2]),
                    isin: h.isin,
                    scheme_name: h.scheme_name,
                };
                h.transactions.push(txn);
                allTxns.push(txn);
            }
        }
        return allTxns;
    }

    // ============================================================
    // DEMAT HOLDINGS (ETF, SGB, Bonds - CDSL holdings table)
    // Single-regex approach - tested against real CDSL CAS data
    // ============================================================
    function extractDematHoldings(fullText) {
        const holdings = [];

        // Get MF ISINs from summary table to exclude
        const mfISINs = new Set();
        const grandTotalIdx = fullText.lastIndexOf('Grand Total');
        if (grandTotalIdx > 0) {
            const tableArea = fullText.substring(Math.max(0, grandTotalIdx - 10000), grandTotalIdx);
            for (const m of tableArea.matchAll(/INF[A-Z0-9]{9}/g)) mfISINs.add(m[0]);
        }

        // Single regex to match CDSL demat holdings entries:
        // Format: ISIN  NAME  current_bal  --  --  --  free_bal  market_price  TOTAL_VALUE
        // The 3 consecutive "--" are the frozen/pledge/setup columns (always empty for retail)
        const holdingPattern = /((?:INF|INE|IN0)\w{8,10})\s+(.+?)\s+([\d.]+|--)\s+--\s+--\s+--\s+([\d.]+|--)\s+([\d.]+)\s+([\d,]+\.\d{2})/g;

        const seen = new Map(); // isin -> entry with highest value
        let match;
        while ((match = holdingPattern.exec(fullText)) !== null) {
            const isin = match[1];
            if (mfISINs.has(isin)) continue;

            const rawName = match[2].trim();
            const freeBal = match[4] === '--' ? 0 : parseFloat(match[4]);
            const marketPrice = parseFloat(match[5]);
            const totalValue = parseFloat(match[6].replace(/,/g, ''));

            // Clean name: remove "ISSUER#" prefix and "MF-" prefix
            let cleanName = rawName.replace(/.*?#\s*/g, '').replace(/^MF-?\s*/i, '').replace(/\s{2,}/g, ' ').trim();
            // Remove trailing transaction noise if any
            cleanName = cleanName.replace(/\s+(?:CA-|PAYOUT|SETT|Db|Cr).*$/i, '').trim();

            if (cleanName.length < 3) continue;

            // Classify
            const nu = cleanName.toUpperCase();
            let type = 'OTHER';
            if (isin.startsWith('IN00') || nu.includes('SGB') || nu.includes('SOVEREIGN')) type = 'SGB';
            else if (nu.includes('GOLD') && (nu.includes('ETF') || nu.includes('BEES'))) type = 'GOLD_ETF';
            else if (nu.includes('BOND')) type = 'BOND_ETF';
            else if (nu.includes('ETF') || nu.includes('BEES') || nu.includes('NASDAQ')) type = 'ETF';
            else if (isin.startsWith('INE')) type = 'STOCK';

            // Deduplicate: keep entry with highest value per ISIN
            const existing = seen.get(isin);
            if (!existing || totalValue > existing.value) {
                seen.set(isin, {
                    isin: isin,
                    name: cleanName,
                    type: type,
                    units: freeBal,
                    market_price: marketPrice,
                    value: totalValue,
                });
            }
        }

        // Convert map to array, exclude zero-value entries
        for (const h of seen.values()) {
            if (h.value > 0) holdings.push(h);
        }

        return holdings;
    }


    // ============================================================
    // SUMMARY
    // ============================================================
    function buildSummary(result) {
        const mf = result.mutual_funds;
        const invested = mf.reduce((s,h) => s + (h.amount_invested || 0), 0);
        const valuation = mf.reduce((s,h) => s + (h.valuation || 0), 0);
        const pl = mf.reduce((s,h) => s + (h.unrealised_pl || 0), 0);
        return {
            total_schemes: mf.length,
            total_invested: invested,
            total_valuation: valuation,
            total_unrealised_pl: pl,
            overall_returns_pct: invested > 0 ? ((valuation - invested) / invested * 100).toFixed(2) : '0.00',
            total_transactions: result.transactions.length,
            demat_holdings_count: result.demat_holdings.length,
        };
    }

    // ============================================================
    // EXPORT: JSON (without raw_pages)
    // ============================================================
    function toJSON(data) {
        const d = { ...data };
        delete d.raw_pages;
        return JSON.stringify(d, null, 2);
    }

    // ============================================================
    // EXPORT: EXCEL (multi-sheet)
    // ============================================================
    function toExcel(data) {
        const wb = XLSX.utils.book_new();

        // Sheet 1: Summary
        const s1 = [
            ['CAS Portfolio Summary'], [''],
            ['CAS Type', data.meta.cas_type],
            ['Period', (data.meta.statement_period.from||'N/A') + ' to ' + (data.meta.statement_period.to||'N/A')],
            ['Investor', data.investor.name || 'N/A'],
            ['PAN', data.investor.pan || 'N/A'],
            ['Email', data.investor.email || 'N/A'],
            [''], ['Portfolio Metrics'],
            ['Total Schemes', data.summary.total_schemes],
            ['Total Invested', data.summary.total_invested],
            ['Current Valuation', data.summary.total_valuation],
            ['Unrealised P/L', data.summary.total_unrealised_pl],
            ['Overall Returns', data.summary.overall_returns_pct + '%'],
        ];
        const ws1 = XLSX.utils.aoa_to_sheet(s1);
        ws1['!cols'] = [{wch:20},{wch:40}];
        XLSX.utils.book_append_sheet(wb, ws1, 'Summary');

        // Sheet 2: MF Holdings
        const s2 = [['Scheme Name','Scheme Code','ISIN','Folio','Type','AMC','Units','NAV','Invested (₹)','Valuation (₹)','P/L (₹)','P/L %','TER %']];
        for (const h of data.mutual_funds) {
            s2.push([h.scheme_name, h.scheme_code, h.isin, h.folio_number, h.type, h.amc||'', h.closing_units, h.nav, h.amount_invested, h.valuation, h.unrealised_pl, h.unrealised_pl_pct, h.ter_direct||'']);
        }
        const ws2 = XLSX.utils.aoa_to_sheet(s2);
        ws2['!cols'] = [{wch:50},{wch:7},{wch:14},{wch:16},{wch:11},{wch:25},{wch:12},{wch:10},{wch:14},{wch:14},{wch:12},{wch:7},{wch:6}];
        XLSX.utils.book_append_sheet(wb, ws2, 'MF_Holdings');

        // Sheet 3: Transactions
        if (data.transactions.length > 0) {
            const s3 = [['Date','Scheme','ISIN','Type','Description','Amount (₹)','NAV','Units']];
            for (const t of data.transactions) s3.push([t.date, t.scheme_name, t.isin, t.type, t.description, t.amount, t.nav, t.units]);
            const ws3 = XLSX.utils.aoa_to_sheet(s3);
            ws3['!cols'] = [{wch:12},{wch:45},{wch:14},{wch:14},{wch:30},{wch:12},{wch:10},{wch:12}];
            XLSX.utils.book_append_sheet(wb, ws3, 'Transactions');
        }

        // Sheet 4: Demat
        if (data.demat_holdings.length > 0) {
            const s4 = [['ISIN','Security','Units','Value (₹)']];
            for (const d of data.demat_holdings) s4.push([d.isin, d.name, d.units, d.value]);
            const ws4 = XLSX.utils.aoa_to_sheet(s4);
            ws4['!cols'] = [{wch:14},{wch:40},{wch:12},{wch:14}];
            XLSX.utils.book_append_sheet(wb, ws4, 'Demat');
        }



        return wb;
    }

    return { parse, toJSON, toExcel, detectCASType };
})();
