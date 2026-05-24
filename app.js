/**
 * CAS to Excel Converter - App.js (v2)
 * 100% Client-Side PDF to Excel/JSON Converter
 * Now with structured CAS parsing for MF + Demat statements
 */

// ============================================================
// CONFIGURATION
// ============================================================
const CONFIG = {
    // Replace with your Google Cloud Console credentials
    GOOGLE_CLIENT_ID: 'YOUR_GOOGLE_CLIENT_ID.apps.googleusercontent.com',
    GOOGLE_API_KEY: 'YOUR_GOOGLE_API_KEY',
    GOOGLE_APP_ID: 'YOUR_GOOGLE_APP_ID',
    GOOGLE_SCOPES: 'https://www.googleapis.com/auth/drive.file',
    PDFJS_WORKER_SRC: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js',
    MAX_FILE_SIZE_MB: 50,
};

// ============================================================
// ERROR HANDLER
// ============================================================
const ErrorHandler = {
    show(title, message) {
        document.getElementById('globalError').classList.remove('hidden');
        document.getElementById('errorTitle').textContent = title;
        document.getElementById('errorMessage').textContent = message;
    },
    hide() {
        document.getElementById('globalError').classList.add('hidden');
    },
    showPwdError(msg) {
        const el = document.getElementById('passwordError');
        el.textContent = msg;
        el.classList.remove('hidden');
    },
    hidePwdError() {
        document.getElementById('passwordError').classList.add('hidden');
    },
    classify(error) {
        const msg = error.message || '';
        if (error.name === 'PasswordException' || msg.includes('password')) {
            return { title: 'Wrong Password', message: 'Incorrect password. CAS is usually locked with your PAN number.' };
        }
        if (error.name === 'InvalidPDFException' || msg.includes('Invalid PDF')) {
            return { title: 'Invalid PDF', message: 'The file is corrupted or not a valid PDF.' };
        }
        return { title: 'Error', message: msg || 'An unexpected error occurred.' };
    }
};

// ============================================================
// FILE HANDLER
// ============================================================
const FileHandler = {
    selectedFile: null,
    fileBuffer: null,

    init() {
        const dropZone = document.getElementById('dropZone');
        const fileInput = document.getElementById('fileInput');

        dropZone.addEventListener('click', () => fileInput.click());
        dropZone.addEventListener('dragover', e => { e.preventDefault(); dropZone.classList.add('drop-zone-active'); });
        dropZone.addEventListener('dragleave', e => { e.preventDefault(); dropZone.classList.remove('drop-zone-active'); });
        dropZone.addEventListener('drop', e => {
            e.preventDefault();
            dropZone.classList.remove('drop-zone-active');
            if (e.dataTransfer.files.length) this.handleFile(e.dataTransfer.files[0]);
        });
        fileInput.addEventListener('change', e => {
            if (e.target.files.length) this.handleFile(e.target.files[0]);
        });
        document.getElementById('btnRemoveFile').addEventListener('click', () => this.clear());
    },

    handleFile(file) {
        ErrorHandler.hide();
        if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
            ErrorHandler.show('Invalid File', 'Please select a PDF file.');
            return;
        }
        if (file.size > CONFIG.MAX_FILE_SIZE_MB * 1024 * 1024) {
            ErrorHandler.show('File Too Large', 'Maximum file size is ' + CONFIG.MAX_FILE_SIZE_MB + 'MB.');
            return;
        }
        this.selectedFile = file;
        const reader = new FileReader();
        reader.onload = e => {
            this.fileBuffer = e.target.result;
            this.showInfo(file);
        };
        reader.onerror = () => ErrorHandler.show('Read Error', 'Failed to read the file.');
        reader.readAsArrayBuffer(file);
    },

    setFromDrive(buffer, name, size) {
        this.selectedFile = { name, size };
        this.fileBuffer = buffer;
        this.showInfo({ name, size });
    },

    showInfo(file) {
        document.getElementById('fileName').textContent = file.name;
        document.getElementById('fileSize').textContent = this.fmtSize(file.size);
        document.getElementById('fileSelected').classList.remove('hidden');
        document.getElementById('btnToStep2').classList.remove('hidden');
    },

    clear() {
        this.selectedFile = null;
        this.fileBuffer = null;
        document.getElementById('fileInput').value = '';
        document.getElementById('fileSelected').classList.add('hidden');
        document.getElementById('btnToStep2').classList.add('hidden');
    },

    fmtSize(bytes) {
        if (!bytes) return '0 B';
        const k = 1024, s = ['B', 'KB', 'MB', 'GB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return (bytes / Math.pow(k, i)).toFixed(1) + ' ' + s[i];
    }
};

// ============================================================
// PDF PROCESSOR
// ============================================================
const PDFProcessor = {
    pages: [],

    init() {
        pdfjsLib.GlobalWorkerOptions.workerSrc = CONFIG.PDFJS_WORKER_SRC;
    },

    async extract(arrayBuffer, pwd) {
        this.pages = [];
        // Create a copy to avoid detached ArrayBuffer on retry
        const data = new Uint8Array(arrayBuffer.slice(0));

        const loadingTask = pdfjsLib.getDocument({ data: data, password: pwd });
        let pdf;
        try {
            pdf = await loadingTask.promise;
        } catch (err) {
            if (err.name === 'PasswordException') {
                throw { name: 'PasswordException', message: 'Incorrect password' };
            }
            throw err;
        }

        const total = pdf.numPages;
        UIController.updateProgress(0, 'Extracting text from ' + total + ' pages...');

        for (let i = 1; i <= total; i++) {
            const page = await pdf.getPage(i);
            const tc = await page.getTextContent();
            const text = tc.items.map(it => it.str).join(' ').trim();
            this.pages.push({ pageNumber: i, text });
            UIController.updateProgress(Math.round((i / total) * 90), 'Page ' + i + ' of ' + total);
        }

        if (!this.pages.some(p => p.text.length > 0)) {
            throw new Error('No text extracted. PDF may be image-based (scanned).');
        }

        return this.pages;
    }
};

// ============================================================
// EXPORT MANAGER
// ============================================================
const ExportManager = {
    parsedData: null,
    workbook: null,

    setParsedData(data) {
        this.parsedData = data;
        this.workbook = CASParser.toExcel(data);
    },

    getFileName(ext) {
        const date = new Date().toISOString().split('T')[0];
        const base = FileHandler.selectedFile?.name?.replace('.pdf', '').replace('.PDF', '') || 'CAS';
        return 'CAS_' + base + '_' + date + '.' + ext;
    },

    downloadJSON() {
        if (!this.parsedData) return;
        const json = CASParser.toJSON(this.parsedData);
        const blob = new Blob([json], { type: 'application/json' });
        this._download(blob, this.getFileName('json'));
    },

    downloadExcel() {
        if (!this.workbook) return;
        XLSX.writeFile(this.workbook, this.getFileName('xlsx'));
    },

    getExcelBlob() {
        if (!this.workbook) return null;
        const wbout = XLSX.write(this.workbook, { bookType: 'xlsx', type: 'array' });
        return new Blob([wbout], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    },

    _download(blob, name) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = name;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }
};

// ============================================================
// GOOGLE DRIVE MANAGER
// ============================================================
const GoogleDriveManager = {
    tokenClient: null,
    accessToken: null,

    isConfigured() {
        return CONFIG.GOOGLE_CLIENT_ID !== 'YOUR_GOOGLE_CLIENT_ID.apps.googleusercontent.com';
    },

    init() {
        if (!this.isConfigured()) return;
        try {
            this.tokenClient = google.accounts.oauth2.initTokenClient({
                client_id: CONFIG.GOOGLE_CLIENT_ID,
                scope: CONFIG.GOOGLE_SCOPES,
                callback: (resp) => { if (!resp.error) this.accessToken = resp.access_token; }
            });
            gapi.load('picker', () => {});
        } catch (e) {
            console.warn('Google APIs not available:', e);
        }
    },

    async requestAccess() {
        return new Promise((resolve, reject) => {
            if (!this.isConfigured()) { reject(new Error('Google API not configured.')); return; }
            this.tokenClient.callback = (resp) => {
                if (resp.error) { reject(new Error(resp.error)); return; }
                this.accessToken = resp.access_token;
                resolve(resp.access_token);
            };
            this.tokenClient.requestAccessToken({ prompt: this.accessToken ? '' : 'consent' });
        });
    },

    async openPicker() {
        if (!this.isConfigured()) {
            ErrorHandler.show('Not Configured', 'Set up Google API credentials in app.js. See README.md.');
            return;
        }
        try { await this.requestAccess(); } catch(e) {
            ErrorHandler.show('Login Required', 'Please sign in with Google to import from Drive.');
            return;
        }
        const view = new google.picker.View(google.picker.ViewId.DOCS);
        view.setMimeTypes('application/pdf');
        new google.picker.PickerBuilder()
            .enableFeature(google.picker.Feature.NAV_HIDDEN)
            .setDeveloperKey(CONFIG.GOOGLE_API_KEY)
            .setAppId(CONFIG.GOOGLE_APP_ID)
            .setOAuthToken(this.accessToken)
            .addView(view)
            .setTitle('Select a CAS PDF')
            .setCallback(this._pickerCB.bind(this))
            .build().setVisible(true);
    },

    async _pickerCB(data) {
        if (data.action !== google.picker.Action.PICKED) return;
        const file = data.docs[0];
        UIController.goToStep(3);
        UIController.updateProgress(0, 'Downloading from Google Drive...');
        try {
            const resp = await fetch('https://www.googleapis.com/drive/v3/files/' + file.id + '?alt=media', {
                headers: { 'Authorization': 'Bearer ' + this.accessToken }
            });
            if (!resp.ok) throw new Error('Download failed');
            const buf = await resp.arrayBuffer();
            FileHandler.setFromDrive(buf, file.name, file.sizeBytes || 0);
            UIController.goToStep(2);
        } catch(e) {
            ErrorHandler.show('Download Failed', 'Could not download from Google Drive.');
            UIController.goToStep(1);
        }
    },

    async saveToDrive(blob, fileName) {
        if (!this.isConfigured()) { ErrorHandler.show('Not Configured', 'Google API not set up.'); return false; }
        try { await this.requestAccess(); } catch(e) {
            ErrorHandler.show('Login Required', 'Sign in with Google to save to Drive.');
            return false;
        }
        const form = new FormData();
        form.append('metadata', new Blob([JSON.stringify({ name: fileName, mimeType: blob.type })], { type: 'application/json' }));
        form.append('file', blob);
        const resp = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart', {
            method: 'POST',
            headers: { 'Authorization': 'Bearer ' + this.accessToken },
            body: form
        });
        if (!resp.ok) throw new Error('Upload failed');
        return await resp.json();
    }
};

// ============================================================
// UI CONTROLLER
// ============================================================
const UIController = {
    currentStep: 1,

    init() {
        // Navigation
        document.getElementById('btnToStep2').addEventListener('click', () => this.goToStep(2));
        document.getElementById('btnBackToStep1').addEventListener('click', () => this.goToStep(1));

        // Password toggle
        document.getElementById('btnTogglePassword').addEventListener('click', () => {
            const inp = document.getElementById('pdfPassword');
            const isHidden = inp.type === 'password';
            inp.type = isHidden ? 'text' : 'password';
            document.getElementById('eyeIcon').innerHTML = isHidden
                ? '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.878 9.878L6.59 6.59m7.532 7.532l3.29 3.29M3 3l18 18"/>'
                : '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"/>';
        });

        // Process button
        document.getElementById('btnProcess').addEventListener('click', () => this.startProcessing());
        document.getElementById('pdfPassword').addEventListener('keydown', e => {
            if (e.key === 'Enter') this.startProcessing();
        });

        // Export buttons
        document.getElementById('btnDownloadJSON').addEventListener('click', () => ExportManager.downloadJSON());
        document.getElementById('btnDownloadExcel').addEventListener('click', () => ExportManager.downloadExcel());
        document.getElementById('btnSaveToDrive').addEventListener('click', () => this.saveToGDrive());

        // Start over
        document.getElementById('btnStartOver').addEventListener('click', () => {
            FileHandler.clear();
            document.getElementById('pdfPassword').value = '';
            ExportManager.parsedData = null;
            this.goToStep(1);
        });

        // Error dismiss
        document.getElementById('btnDismissError').addEventListener('click', () => ErrorHandler.hide());

        // Google Drive import
        document.getElementById('btnGoogleDriveImport').addEventListener('click', () => {
            if (!GoogleDriveManager.isConfigured()) {
                ErrorHandler.show('Not Configured', 'Google Drive requires API credentials. See README.md.');
                return;
            }
            GoogleDriveManager.openPicker();
        });

        // Tabs
        document.querySelectorAll('.tab-btn').forEach(btn => {
            btn.addEventListener('click', () => this.switchTab(btn.dataset.tab));
        });
    },

    goToStep(step) {
        this.currentStep = step;
        for (let i = 1; i <= 4; i++) document.getElementById('step' + i).classList.add('hidden');
        document.getElementById('step' + step).classList.remove('hidden');
        document.querySelectorAll('.step-indicator').forEach(ind => {
            const s = parseInt(ind.dataset.step);
            ind.className = 'step-indicator w-8 h-8 rounded-full flex items-center justify-center text-sm font-medium ' +
                (s < step ? 'step-complete' : s === step ? 'step-active' : 'step-inactive');
        });
        ErrorHandler.hide();
        ErrorHandler.hidePwdError();
    },

    updateProgress(pct, msg) {
        document.getElementById('progressBar').style.width = pct + '%';
        document.getElementById('progressText').textContent = pct + '%';
        if (msg) document.getElementById('processingStatus').textContent = msg;
    },

    async startProcessing() {
        const pwdInput = document.getElementById('pdfPassword');
        const pwd = pwdInput.value.toUpperCase().slice(0, 10);
        if (!pwd) { ErrorHandler.showPwdError('Please enter the PDF password.'); return; }
        if (pwd.length !== 10) { ErrorHandler.showPwdError('Password must be exactly 10 characters (PAN number).'); return; }
        if (!FileHandler.fileBuffer) { ErrorHandler.showPwdError('No file selected.'); return; }

        ErrorHandler.hidePwdError();
        this.goToStep(3);

        try {
            // Step 1: Extract text
            const pages = await PDFProcessor.extract(FileHandler.fileBuffer, pwd);
            pwdInput.value = ''; // Clear password immediately

            // Step 2: Parse CAS structure
            this.updateProgress(95, 'Parsing CAS structure...');
            const parsed = CASParser.parse(pages);

            // Step 3: Generate exports
            this.updateProgress(100, 'Generating exports...');
            ExportManager.setParsedData(parsed);

            // Step 4: Show results
            this.showResults(parsed);
            this.goToStep(4);
        } catch (err) {
            pwdInput.value = '';
            const info = ErrorHandler.classify(err);
            if (err.name === 'PasswordException') {
                this.goToStep(2);
                ErrorHandler.showPwdError(info.message);
            } else {
                this.goToStep(2);
                ErrorHandler.show(info.title, info.message);
            }
        }
    },

    showResults(data) {
        // Summary cards
        const dematVal = (data.demat_holdings || []).reduce((s, h) => s + (h.value || 0), 0);
        const totalPortfolio = (data.summary.total_valuation || 0) + dematVal;
        const dematCount = (data.demat_holdings || []).length;
        document.getElementById('statTotal').textContent = '\u20B9' + (totalPortfolio / 100000).toFixed(1) + 'L';
        document.getElementById('statReturns').textContent = data.summary.overall_returns_pct + '%*';
        document.getElementById('statSchemes').textContent = data.summary.total_schemes + ' | ' + dematCount;
        document.getElementById('statCASType').textContent = data.meta.cas_type;

        // Summary text
        const parts = [];
        if (data.investor.name) parts.push(data.investor.name);
        if (data.meta.statement_period.from) parts.push(data.meta.statement_period.from + ' to ' + data.meta.statement_period.to);
        
        document.getElementById('extractionSummary').textContent = parts.join(' • ') || data.meta.total_pages + ' pages processed';

        // Holdings table
        const hBody = document.getElementById('holdingsBody');
        hBody.innerHTML = '';
        let hasHoldings = false;
        for (const h of (data.mutual_funds || [])) {
            hasHoldings = true;
            const tr = document.createElement('tr');
            tr.className = 'border-t border-gray-700 hover:bg-gray-750';
            const plClass = (h.unrealised_pl != null && h.unrealised_pl >= 0) ? 'text-green-400' : 'text-red-400';
            tr.innerHTML = '<td class="px-3 py-2 text-gray-200 max-w-[180px] truncate" title="' + (h.scheme_name || '') + '">' + (h.scheme_name || 'Unknown') + '</td>' +
                '<td class="px-3 py-2"><span class="badge bg-' + this._typeColor(h.type) + '">' + (h.type || '-') + '</span></td>' +
                '<td class="px-3 py-2 text-right text-gray-300 text-xs">' + (h.closing_units != null ? h.closing_units.toFixed(3) : '-') + '</td>' +
                '<td class="px-3 py-2 text-right text-gray-300 text-xs">' + (h.nav != null ? h.nav.toFixed(2) : '-') + '</td>' +
                '<td class="px-3 py-2 text-right text-gray-400 text-xs">' + (h.amount_invested != null ? '\u20B9' + h.amount_invested.toLocaleString('en-IN') : '-') + '</td>' +
                '<td class="px-3 py-2 text-right text-gray-200 font-medium text-xs">' + (h.valuation != null ? '\u20B9' + h.valuation.toLocaleString('en-IN') : '-') + '</td>' +
                '<td class="px-3 py-2 text-right text-xs ' + plClass + '">' + (h.unrealised_pl != null ? '\u20B9' + h.unrealised_pl.toLocaleString('en-IN') : '-') + '</td>' +
                '<td class="px-3 py-2 text-right text-xs ' + plClass + '">' + (h.unrealised_pl_pct != null ? h.unrealised_pl_pct.toFixed(2) + '%' : '-') + '</td>';
            hBody.appendChild(tr);
        }
        document.getElementById('holdingsEmpty').classList.toggle('hidden', hasHoldings);

        // Transactions table
        const tBody = document.getElementById('transactionsBody');
        tBody.innerHTML = '';
        let txnCount = 0;
        for (const txn of (data.transactions || []).slice(0, 50)) {
            txnCount++;
            const tr = document.createElement('tr');
            tr.className = 'border-t border-gray-700 hover:bg-gray-750';
            tr.innerHTML = '<td class="px-3 py-2 text-gray-400 text-xs">' + (txn.date || '-') + '</td>' +
                '<td class="px-3 py-2 text-gray-300 max-w-[150px] truncate text-xs">' + (txn.scheme_name || '') + '</td>' +
                '<td class="px-3 py-2"><span class="badge bg-gray-700 text-gray-300">' + (txn.type || '-') + '</span></td>' +
                '<td class="px-3 py-2 text-right text-gray-300 text-xs">' + (txn.amount != null ? '\u20B9' + txn.amount.toLocaleString('en-IN') : '-') + '</td>' +
                '<td class="px-3 py-2 text-right text-gray-400 text-xs">' + (txn.units != null ? txn.units.toFixed(3) : '-') + '</td>';
            tBody.appendChild(tr);
        }
        document.getElementById('txnEmpty').classList.toggle('hidden', txnCount > 0);

        // Demat (ETF/SGB) table
        const dBody = document.getElementById('dematBody');
        dBody.innerHTML = '';
        let hasDematHoldings = false;
        let dematTotal = 0;
        for (const d of (data.demat_holdings || [])) {
            hasDematHoldings = true;
            if (d.value) dematTotal += d.value;
            const tr = document.createElement('tr');
            tr.className = 'border-t border-gray-700 hover:bg-gray-750';
            tr.innerHTML = '<td class="px-3 py-2 text-gray-200 max-w-[180px] truncate" title="' + (d.name || '') + '">' + (d.name || 'Unknown') + '</td>' +
                '<td class="px-3 py-2 text-gray-400 text-xs">' + (d.isin || '-') + '</td>' +
                '<td class="px-3 py-2"><span class="badge bg-gray-700 text-gray-300">' + (d.type || '-') + '</span></td>' +
                '<td class="px-3 py-2 text-right text-gray-300">' + (d.units != null ? d.units.toFixed(3) : '-') + '</td>' +
                '<td class="px-3 py-2 text-right text-gray-200 font-medium">' + (d.value != null ? '\u20B9' + d.value.toLocaleString('en-IN', {maximumFractionDigits: 2}) : '-') + '</td>';
            dBody.appendChild(tr);
        }
        // Add total row
        if (hasDematHoldings && dematTotal > 0) {
            const totalRow = document.createElement('tr');
            totalRow.className = 'border-t-2 border-gray-600 bg-gray-800/50';
            totalRow.innerHTML = '<td class="px-3 py-2 text-gray-200 font-bold" colspan="4">Total Demat Value</td>' +
                '<td class="px-3 py-2 text-right text-gray-100 font-bold">\u20B9' + dematTotal.toLocaleString('en-IN', {maximumFractionDigits: 2}) + '</td>';
            dBody.appendChild(totalRow);
        }
        document.getElementById('dematEmpty').classList.toggle('hidden', hasDematHoldings);

        // JSON preview
        const jsonStr = CASParser.toJSON(data);
        document.getElementById('jsonPreview').textContent = jsonStr.substring(0, 5000) + (jsonStr.length > 5000 ? '\n\n... (truncated for preview)' : '');

        // Default to holdings tab
        this.switchTab('holdings');
    },

    switchTab(tabId) {
        document.querySelectorAll('.tab-btn').forEach(btn => {
            btn.classList.toggle('tab-active', btn.dataset.tab === tabId);
            btn.classList.toggle('tab-inactive', btn.dataset.tab !== tabId);
        });
        document.querySelectorAll('.tab-content').forEach(el => el.classList.add('hidden'));
        document.getElementById('tab-' + tabId).classList.remove('hidden');
    },

    async saveToGDrive() {
        const statusEl = document.getElementById('driveStatus');
        statusEl.classList.remove('hidden');
        statusEl.className = 'mt-4 rounded-lg p-3 text-sm text-center bg-blue-900/30 border border-blue-800 text-blue-300';
        statusEl.textContent = 'Connecting to Google Drive...';
        try {
            const blob = ExportManager.getExcelBlob();
            if (!blob) throw new Error('No data to upload');
            await GoogleDriveManager.saveToDrive(blob, ExportManager.getFileName('xlsx'));
            statusEl.className = 'mt-4 rounded-lg p-3 text-sm text-center bg-green-900/30 border border-green-800 text-green-300';
            statusEl.textContent = '\u2713 Saved to Google Drive!';
        } catch(e) {
            statusEl.className = 'mt-4 rounded-lg p-3 text-sm text-center bg-red-900/30 border border-red-800 text-red-300';
            statusEl.textContent = '\u2717 ' + (e.message || 'Save failed');
        }
    },

    _typeColor(type) {
        const colors = { 'EQUITY': 'blue-900/50 text-blue-300', 'DEBT': 'yellow-900/50 text-yellow-300', 'HYBRID': 'purple-900/50 text-purple-300', 'INDEX': 'green-900/50 text-green-300' };
        return colors[type] || 'gray-700 text-gray-300';
    }
};

// ============================================================
// INIT
// ============================================================
document.addEventListener('DOMContentLoaded', () => {
    PDFProcessor.init();
    FileHandler.init();
    UIController.init();
    if (typeof google !== 'undefined' && typeof gapi !== 'undefined') {
        try { GoogleDriveManager.init(); } catch(e) {}
    }
});
