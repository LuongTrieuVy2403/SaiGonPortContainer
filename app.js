/**
 * ============================================================================
 * PORT GATE QR SYSTEM - FRONTEND APPLICATION (VANILLA JS)
 * Tương thích Vercel Static Hosting + Google Apps Script Web App API
 * ============================================================================
 */

(function () {
  'use strict';

  // Nếu muốn cố định URL Web App cho cả cảng dùng chung không cần nhập tay,
  // hãy dán URL deploy từ Apps Script vào hằng số bên dưới:
  var DEFAULT_API_URL = 'https://script.google.com/macros/s/AKfycbwPQphdMU2CBJwrl16W26XzdI6SKNV1o3ByaYNYWThj-mo1fy9oLs-jxK4D9oXX64XF/exec';

  var STORAGE_KEYS = {
    API_URL: 'port_qr_api_url',
    DEMO_MODE: 'port_qr_demo_mode',
    ROLE: 'port_qr_role',
    THEME: 'port_qr_theme',
    DEMO_DB: 'port_qr_demo_db_v1'
  };

  var ROLES = {
    GATE_IN: { id: 'GATE_IN', label: 'Bảo vệ cổng vào' },
    TALLY: { id: 'TALLY', label: 'Tally cầu cảng' },
    GATE_OUT: { id: 'GATE_OUT', label: 'Bảo vệ cổng ra' }
  };

  var STATUS_TRIP = {
    IN_PORT: 'DANG_TRONG_CANG',
    WEIGHED: 'DA_CAN_CHO_RA',
    EXITED: 'DA_RA_CONG'
  };

  var state = {
    apiUrl: localStorage.getItem(STORAGE_KEYS.API_URL) || DEFAULT_API_URL,
    demoMode: localStorage.getItem(STORAGE_KEYS.DEMO_MODE) === 'true',
    currentRole: localStorage.getItem(STORAGE_KEYS.ROLE) || '',
    theme: localStorage.getItem(STORAGE_KEYS.THEME) || 'light',
    gateInContext: null,
    tallyContext: null,
    gateOutContext: null,
    lastRegisteredVehicle: null,
    scanner: {
      instance: null,
      activeTarget: null,
      isHandling: false
    }
  };

  // ==========================================================================
  // DOM ELEMENTS
  // ==========================================================================
  var el = {};

  function cacheElements() {
    el.currentRoleLabel = document.getElementById('currentRoleLabel');
    el.connectionBadge = document.getElementById('connectionBadge');
    el.apiSetupBanner = document.getElementById('apiSetupBanner');
    el.workspaceToolbar = document.getElementById('workspaceToolbar');
    el.activeCountBadge = document.getElementById('activeCountBadge');
    el.activeTripsDrawer = document.getElementById('activeTripsDrawer');
    el.activeTripsList = document.getElementById('activeTripsList');

    // Screens
    el.roleScreen = document.getElementById('roleScreen');
    el.gateInScreen = document.getElementById('gateInScreen');
    el.tallyScreen = document.getElementById('tallyScreen');
    el.gateOutScreen = document.getElementById('gateOutScreen');

    // Home stats
    el.statInPort = document.getElementById('statInPort');
    el.statWaitingExit = document.getElementById('statWaitingExit');
    el.statExitedToday = document.getElementById('statExitedToday');
    el.statTotalVehicles = document.getElementById('statTotalVehicles');

    // Gate In
    el.gateInScanTab = document.getElementById('gateInScanTab');
    el.gateInRegisterTab = document.getElementById('gateInRegisterTab');
    el.gateInManualId = document.getElementById('gateInManualId');
    el.gateInResultCard = document.getElementById('gateInResultCard');
    el.gateInAlertBox = document.getElementById('gateInAlertBox');
    el.gateInVehicleInfo = document.getElementById('gateInVehicleInfo');
    el.gateInQuickEditBox = document.getElementById('gateInQuickEditBox');
    el.qeBienSoDauKeo = document.getElementById('qeBienSoDauKeo');
    el.qeBienSoRomooc = document.getElementById('qeBienSoRomooc');
    el.qeTenTaiXe = document.getElementById('qeTenTaiXe');
    el.qeLoaiHang = document.getElementById('qeLoaiHang');
    el.qeSyncProfile = document.getElementById('qeSyncProfile');
    el.gateInForceBox = document.getElementById('gateInForceBox');
    el.chkForceCheckIn = document.getElementById('chkForceCheckIn');
    el.btnGateInConfirm = document.getElementById('btnGateInConfirm');

    // Register Form & QR
    el.registerForm = document.getElementById('registerForm');
    el.regBienSoDauKeo = document.getElementById('regBienSoDauKeo');
    el.regBienSoRomooc = document.getElementById('regBienSoRomooc');
    el.regTenTaiXe = document.getElementById('regTenTaiXe');
    el.regSoGPLX = document.getElementById('regSoGPLX');
    el.regTenPhuXe = document.getElementById('regTenPhuXe');
    el.regCCCDPhuXe = document.getElementById('regCCCDPhuXe');
    el.regTenDoanXe = document.getElementById('regTenDoanXe');
    el.regLoaiHang = document.getElementById('regLoaiHang');
    el.regNgayVao = document.getElementById('regNgayVao');
    el.regNgayHetHan = document.getElementById('regNgayHetHan');
    el.btnRegisterSubmit = document.getElementById('btnRegisterSubmit');

    el.qrResultCard = document.getElementById('qrResultCard');
    el.qrCodeBox = document.getElementById('qrCodeBox');
    el.qrDisplayId = document.getElementById('qrDisplayId');
    el.qrDisplayTractor = document.getElementById('qrDisplayTractor');
    el.qrDisplayTrailer = document.getElementById('qrDisplayTrailer');
    el.qrDisplayDriver = document.getElementById('qrDisplayDriver');
    el.qrDisplayCargo = document.getElementById('qrDisplayCargo');
    el.qrDisplayExpiry = document.getElementById('qrDisplayExpiry');

    // Tally
    el.tallyManualId = document.getElementById('tallyManualId');
    el.tallySuccessBanner = document.getElementById('tallySuccessBanner');
    el.tallySuccessDetail = document.getElementById('tallySuccessDetail');
    el.tallyFormCard = document.getElementById('tallyFormCard');
    el.tallyAlertBox = document.getElementById('tallyAlertBox');
    el.tallyVehicleSummary = document.getElementById('tallyVehicleSummary');
    el.tallyForm = document.getElementById('tallyForm');
    el.tallyWeightValue = document.getElementById('tallyWeightValue');
    el.tallyWeightUnit = document.getElementById('tallyWeightUnit');
    el.tallyCargoEdit = document.getElementById('tallyCargoEdit');
    el.tallyNotes = document.getElementById('tallyNotes');
    el.btnTallySubmit = document.getElementById('btnTallySubmit');

    // Gate Out
    el.gateOutManualId = document.getElementById('gateOutManualId');
    el.gateOutResultCard = document.getElementById('gateOutResultCard');
    el.gateOutAlertBox = document.getElementById('gateOutAlertBox');
    el.gateOutTallyHighlight = document.getElementById('gateOutTallyHighlight');
    el.gateOutWeightDisplay = document.getElementById('gateOutWeightDisplay');
    el.gateOutTallyMeta = document.getElementById('gateOutTallyMeta');
    el.gateOutVehicleInfo = document.getElementById('gateOutVehicleInfo');
    el.btnGateOutConfirm = document.getElementById('btnGateOutConfirm');

    // Modals & Overlays
    el.scannerModal = document.getElementById('scannerModal');
    el.scannerStatusText = document.getElementById('scannerStatusText');
    el.scannerCameraSelectRow = document.getElementById('scannerCameraSelectRow');
    el.cameraSelect = document.getElementById('cameraSelect');

    el.settingsModal = document.getElementById('settingsModal');
    el.inputApiUrl = document.getElementById('inputApiUrl');
    el.chkDemoMode = document.getElementById('chkDemoMode');

    el.loadingOverlay = document.getElementById('loadingOverlay');
    el.loadingMessage = document.getElementById('loadingMessage');
    el.toastContainer = document.getElementById('toastContainer');
    el.homeStatusHint = document.getElementById('homeStatusHint');
  }

  // ==========================================================================
  // INITIALIZATION & EVENT BINDINGS
  // ==========================================================================
  document.addEventListener('DOMContentLoaded', function () {
    cacheElements();
    applyTheme(state.theme);
    setDefaultRegistrationDates();
    bindEvents();
    updateConnectionUI();

    if (state.currentRole && ROLES[state.currentRole]) {
      selectRole(state.currentRole);
    } else {
      showRoleScreen();
    }

    if (hasValidBackend()) {
      refreshSummaryQuietly();
    }
  });

  function bindEvents() {
    // Topbar
    document.getElementById('btnSwitchRole').addEventListener('click', showRoleScreen);
    document.getElementById('btnToggleTheme').addEventListener('click', toggleTheme);
    document.getElementById('btnOpenSettings').addEventListener('click', openSettingsModal);
    el.connectionBadge.addEventListener('click', openSettingsModal);

    // Setup Banner
    document.getElementById('btnBannerConfig').addEventListener('click', openSettingsModal);
    document.getElementById('btnBannerDemo').addEventListener('click', enableDemoQuickly);

    // Role Selection Cards
    document.querySelectorAll('[data-role]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        selectRole(btn.getAttribute('data-role'));
      });
    });

    // Toolbar role switch pills
    document.querySelectorAll('[data-switch-role]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        selectRole(btn.getAttribute('data-switch-role'));
      });
    });

    // Home Stats & Active Drawer
    document.getElementById('btnRefreshHomeStats').addEventListener('click', function () {
      loadSummary(true);
    });
    document.getElementById('btnToggleActiveDrawer').addEventListener('click', toggleActiveDrawer);
    document.getElementById('btnRefreshActiveTrips').addEventListener('click', function () {
      loadSummary(true);
    });
    document.getElementById('btnCloseActiveDrawer').addEventListener('click', function () {
      el.activeTripsDrawer.classList.add('hidden');
    });

    // Gate In Subtabs
    document.querySelectorAll('[data-gatein-tab]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        switchGateInTab(btn.getAttribute('data-gatein-tab'));
      });
    });

    // Gate In Scan & Check-In
    document.getElementById('btnGateInOpenCam').addEventListener('click', function () {
      openQrScanner('GATE_IN');
    });
    document.getElementById('btnGateInLookup').addEventListener('click', function () {
      lookupGateIn(el.gateInManualId.value);
    });
    el.gateInManualId.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        lookupGateIn(el.gateInManualId.value);
      }
    });
    document.getElementById('btnToggleQuickEdit').addEventListener('click', function () {
      el.gateInQuickEditBox.classList.toggle('hidden');
    });
    el.chkForceCheckIn.addEventListener('change', updateGateInConfirmButtonState);
    el.btnGateInConfirm.addEventListener('click', submitGateInCheckIn);

    // Gate In Registration
    el.registerForm.addEventListener('submit', submitRegistration);
    document.getElementById('btnDownloadQr').addEventListener('click', downloadQrPng);
    document.getElementById('btnPrintQr').addEventListener('click', printQrTicket);

    // Tally
    document.getElementById('btnTallyOpenCam').addEventListener('click', function () {
      openQrScanner('TALLY');
    });
    document.getElementById('btnTallyLookup').addEventListener('click', function () {
      lookupTally(el.tallyManualId.value);
    });
    el.tallyManualId.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        lookupTally(el.tallyManualId.value);
      }
    });
    el.tallyForm.addEventListener('submit', submitTallyWeight);
    document.getElementById('btnTallyNextScan').addEventListener('click', function () {
      el.tallySuccessBanner.classList.add('hidden');
      el.tallyManualId.value = '';
      openQrScanner('TALLY');
    });

    // Gate Out
    document.getElementById('btnGateOutOpenCam').addEventListener('click', function () {
      openQrScanner('GATE_OUT');
    });
    document.getElementById('btnGateOutLookup').addEventListener('click', function () {
      lookupGateOut(el.gateOutManualId.value);
    });
    el.gateOutManualId.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        lookupGateOut(el.gateOutManualId.value);
      }
    });
    el.btnGateOutConfirm.addEventListener('click', submitGateOutConfirm);

    // Scanner Modal
    document.getElementById('btnCloseScanner').addEventListener('click', closeQrScanner);
    document.getElementById('scannerBackdrop').addEventListener('click', closeQrScanner);
    el.cameraSelect.addEventListener('change', function () {
      restartScannerWithCamera(el.cameraSelect.value);
    });

    // Settings Modal
    document.getElementById('btnCloseSettings').addEventListener('click', closeSettingsModal);
    document.getElementById('settingsBackdrop').addEventListener('click', closeSettingsModal);
    document.getElementById('btnSaveSettings').addEventListener('click', saveSettings);
    document.getElementById('btnTestConnection').addEventListener('click', testApiConnection);
    document.getElementById('btnInitSheets').addEventListener('click', initializeSheetsApi);
    document.getElementById('btnSeedDemoData').addEventListener('click', function () {
      DemoBackend.resetSeed();
      showToast('Đã nạp lại dữ liệu mẫu Demo.', 'success');
      loadSummary(false);
    });
  }

  // ==========================================================================
  // THEME, ROLE NAVIGATION & SETTINGS UI
  // ==========================================================================
  function applyTheme(theme) {
    var t = theme === 'dark' ? 'dark' : 'light';
    state.theme = t;
    document.documentElement.setAttribute('data-theme', t);
    localStorage.setItem(STORAGE_KEYS.THEME, t);
    document.getElementById('btnToggleTheme').textContent = t === 'dark' ? '☀️ LIGHT' : '🌙 DARK';
  }

  function toggleTheme() {
    applyTheme(state.theme === 'dark' ? 'light' : 'dark');
  }

  function showRoleScreen() {
    state.currentRole = '';
    localStorage.removeItem(STORAGE_KEYS.ROLE);
    el.currentRoleLabel.textContent = 'KIỂM SOÁT RA VÀO';
    el.roleScreen.classList.remove('hidden');
    el.workspaceToolbar.classList.add('hidden');
    el.activeTripsDrawer.classList.add('hidden');
    el.gateInScreen.classList.add('hidden');
    el.tallyScreen.classList.add('hidden');
    el.gateOutScreen.classList.add('hidden');
    if (hasValidBackend()) {
      refreshSummaryQuietly();
    }
  }

  function selectRole(roleId) {
    if (!ROLES[roleId]) return;
    state.currentRole = roleId;
    localStorage.setItem(STORAGE_KEYS.ROLE, roleId);
    el.currentRoleLabel.textContent = ROLES[roleId].label;

    el.roleScreen.classList.add('hidden');
    el.workspaceToolbar.classList.remove('hidden');
    el.gateInScreen.classList.toggle('hidden', roleId !== 'GATE_IN');
    el.tallyScreen.classList.toggle('hidden', roleId !== 'TALLY');
    el.gateOutScreen.classList.toggle('hidden', roleId !== 'GATE_OUT');

    document.querySelectorAll('[data-switch-role]').forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-switch-role') === roleId);
    });

    if (hasValidBackend()) {
      refreshSummaryQuietly();
    }
  }

  function switchGateInTab(tabName) {
    document.querySelectorAll('[data-gatein-tab]').forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-gatein-tab') === tabName);
    });
    el.gateInScanTab.classList.toggle('hidden', tabName !== 'scan');
    el.gateInRegisterTab.classList.toggle('hidden', tabName !== 'register');
  }

  function hasValidBackend() {
    return state.demoMode || Boolean(state.apiUrl && state.apiUrl.trim());
  }

  function updateConnectionUI() {
    if (state.demoMode) {
      el.connectionBadge.textContent = 'CHẾ ĐỘ DEMO';
      el.connectionBadge.className = 'pill-chip conn-demo';
      el.apiSetupBanner.classList.add('hidden');
      if (el.homeStatusHint) el.homeStatusHint.textContent = 'Đang chạy Chế độ Demo (dữ liệu mẫu trên trình duyệt)';
    } else if (state.apiUrl && state.apiUrl.trim()) {
      el.connectionBadge.textContent = 'GOOGLE SHEETS LIVE';
      el.connectionBadge.className = 'pill-chip conn-ok';
      el.apiSetupBanner.classList.add('hidden');
      if (el.homeStatusHint) el.homeStatusHint.textContent = 'Đã kết nối Google Sheets • Sẵn sàng quét QR';
    } else {
      el.connectionBadge.textContent = 'CHƯA CẤU HÌNH API';
      el.connectionBadge.className = 'pill-chip conn-warn';
      el.apiSetupBanner.classList.remove('hidden');
      if (el.homeStatusHint) el.homeStatusHint.textContent = 'Vui lòng nhập URL Google Apps Script hoặc bật Demo để bắt đầu';
    }
  }

  function openSettingsModal() {
    el.inputApiUrl.value = state.apiUrl || '';
    el.chkDemoMode.checked = state.demoMode;
    el.settingsModal.classList.remove('hidden');
  }

  function closeSettingsModal() {
    el.settingsModal.classList.add('hidden');
  }

  function saveSettings() {
    var url = el.inputApiUrl.value.trim();
    var demo = el.chkDemoMode.checked;

    if (!demo && !url) {
      showToast('Vui lòng dán Google Apps Script URL hoặc bật Chế độ Demo.', 'warning');
      return;
    }

    state.apiUrl = url;
    state.demoMode = demo;
    localStorage.setItem(STORAGE_KEYS.API_URL, url);
    localStorage.setItem(STORAGE_KEYS.DEMO_MODE, String(demo));

    updateConnectionUI();
    closeSettingsModal();
    showToast('Đã lưu cài đặt kết nối!', 'success');
    if (hasValidBackend()) {
      loadSummary(false);
    }
  }

  function enableDemoQuickly() {
    state.demoMode = true;
    localStorage.setItem(STORAGE_KEYS.DEMO_MODE, 'true');
    updateConnectionUI();
    showToast('Đã bật chế độ Demo với dữ liệu mẫu!', 'info');
    loadSummary(false);
  }

  // ==========================================================================
  // API CLIENT (GOOGLE APPS SCRIPT + DEMO FALLBACK)
  // ==========================================================================
  function apiGet(action, params) {
    if (state.demoMode) {
      return DemoBackend.handleGet(action, params || {});
    }
    if (!state.apiUrl) {
      return Promise.reject(new Error('Chưa cấu hình Google Apps Script Web App URL. Vào ⚙️ Cài đặt để nhập URL hoặc bật Demo.'));
    }

    var query = new URLSearchParams(Object.assign({ action: action }, params || {}));
    var url = state.apiUrl + (state.apiUrl.indexOf('?') === -1 ? '?' : '&') + query.toString();
    return fetchWithTimeout(url, { method: 'GET', redirect: 'follow' });
  }

  function apiPost(action, bodyObj) {
    if (state.demoMode) {
      return DemoBackend.handlePost(action, bodyObj || {});
    }
    if (!state.apiUrl) {
      return Promise.reject(new Error('Chưa cấu hình Google Apps Script Web App URL. Vào ⚙️ Cài đặt để nhập URL hoặc bật Demo.'));
    }

    var payload = Object.assign({ action: action }, bodyObj || {});
    return fetchWithTimeout(state.apiUrl, {
      method: 'POST',
      redirect: 'follow',
      // Dùng text/plain để trình duyệt gửi Simple Request, không vướng CORS Preflight trên GAS
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload)
    });
  }

  function fetchWithTimeout(url, options) {
    var controller = new AbortController();
    var timer = setTimeout(function () {
      controller.abort();
    }, 25000);

    var fetchOpts = Object.assign({}, options, { signal: controller.signal });

    return fetch(url, fetchOpts)
      .then(function (res) {
        if (!res.ok) {
          throw new Error('Máy chủ trả về mã lỗi HTTP ' + res.status);
        }
        return res.json();
      })
      .catch(function (err) {
        if (err.name === 'AbortError') {
          throw new Error('Mạng 4G quá chậm (hết thời gian chờ 25 giây). Vui lòng bấm thử lại.');
        }
        throw err;
      })
      .finally(function () {
        clearTimeout(timer);
      });
  }

  function testApiConnection() {
    var tempUrl = el.inputApiUrl.value.trim();
    if (!tempUrl) {
      showToast('Hãy nhập URL Google Apps Script trước khi kiểm tra.', 'warning');
      return;
    }
    showLoading('Đang kiểm tra kết nối tới Google Apps Script...');
    fetchWithTimeout(tempUrl + (tempUrl.indexOf('?') === -1 ? '?' : '&') + 'action=ping', {
      method: 'GET',
      redirect: 'follow'
    })
      .then(function (res) {
        if (res.success) {
          showToast('Kết nối thành công! Giờ máy chủ: ' + (res.serverTime || ''), 'success');
        } else {
          showToast(res.error || 'Kết nối thất bại.', 'error');
        }
      })
      .catch(function (err) {
        showToast('Lỗi kết nối: ' + err.message, 'error');
      })
      .finally(hideLoading);
  }

  function initializeSheetsApi() {
    var tempUrl = el.inputApiUrl.value.trim();
    if (!tempUrl) {
      showToast('Hãy nhập URL Google Apps Script trước.', 'warning');
      return;
    }
    showLoading('Đang khởi tạo 2 sheet DANH_SACH_XE và NHAT_KY_RA_VAO...');
    fetchWithTimeout(tempUrl + (tempUrl.indexOf('?') === -1 ? '?' : '&') + 'action=setup', {
      method: 'GET',
      redirect: 'follow'
    })
      .then(function (res) {
        if (res.success) {
          showToast(res.message || 'Khởi tạo sheet thành công!', 'success');
        } else {
          showToast(res.error || 'Không thể khởi tạo sheet.', 'error');
        }
      })
      .catch(function (err) {
        showToast('Lỗi: ' + err.message, 'error');
      })
      .finally(hideLoading);
  }

  // ==========================================================================
  // SUMMARY & ACTIVE TRIPS DRAWER
  // ==========================================================================
  function refreshSummaryQuietly() {
    loadSummary(false);
  }

  function loadSummary(showSpinner) {
    if (!hasValidBackend()) return;
    if (showSpinner) showLoading('Đang tải danh sách xe tại cảng...');

    apiGet('getSummary')
      .then(function (res) {
        if (!res.success) throw new Error(res.error || 'Không tải được thống kê');
        var s = res.stats || {};
        el.statInPort.textContent = s.inPort != null ? s.inPort : 0;
        el.statWaitingExit.textContent = s.waitingExit != null ? s.waitingExit : 0;
        el.statExitedToday.textContent = s.exitedToday != null ? s.exitedToday : 0;
        el.statTotalVehicles.textContent = s.totalVehicles != null ? s.totalVehicles : 0;

        var active = res.activeTrips || [];
        el.activeCountBadge.textContent = active.length;
        renderActiveTripsList(active);
      })
      .catch(function (err) {
        if (showSpinner) showToast(err.message, 'error');
      })
      .finally(function () {
        if (showSpinner) hideLoading();
      });
  }

  function toggleActiveDrawer() {
    var willOpen = el.activeTripsDrawer.classList.contains('hidden');
    el.activeTripsDrawer.classList.toggle('hidden');
    if (willOpen) {
      loadSummary(true);
    }
  }

  function renderActiveTripsList(trips) {
    if (!trips || trips.length === 0) {
      el.activeTripsList.innerHTML = '<p class="muted">Hiện không có xe nào đang trong cảng.</p>';
      return;
    }

    el.activeTripsList.innerHTML = trips.map(function (t) {
      var isWeighed = t.TrangThai === STATUS_TRIP.WEIGHED;
      var badgeClass = isWeighed ? 'badge-success' : 'badge-warning';
      var statusText = isWeighed ? 'ĐÃ CÂN CHỜ RA (' + escapeHtml(t.TrongLuongHang) + ')' : 'ĐANG TRONG CẢNG (CHỜ TALLY)';
      return (
        '<div class="trip-row-item">' +
          '<div class="trip-row-main">' +
            '<strong>' + escapeHtml(t.ID_XE) + ' • ' + escapeHtml(t.BienSoDauKeo) + '</strong>' +
            '<div class="trip-row-sub">' +
              'Tài xế: ' + escapeHtml(t.TenTaiXe) + ' | Hàng: ' + escapeHtml(t.LoaiHang) + '<br/>' +
              'Vào lúc: ' + escapeHtml(t.ThoiGianVao) +
            '</div>' +
            '<span class="badge ' + badgeClass + '">' + statusText + '</span>' +
          '</div>' +
          '<button type="button" class="btn btn-md btn-primary" data-pick-vehicle="' + escapeHtml(t.ID_XE) + '">Chọn xe</button>' +
        '</div>'
      );
    }).join('');

    el.activeTripsList.querySelectorAll('[data-pick-vehicle]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var idXe = btn.getAttribute('data-pick-vehicle');
        el.activeTripsDrawer.classList.add('hidden');
        routeScannedCodeToCurrentRole(idXe);
      });
    });
  }

  // ==========================================================================
  // VAI TRÒ 1A: ĐĂNG KÝ XE MỚI & TẠO MÃ QR
  // ==========================================================================
  function setDefaultRegistrationDates() {
    var today = getLocalDateIso();
    el.regNgayVao.value = today;

    var nextMonth = new Date();
    nextMonth.setDate(nextMonth.getDate() + 30);
    el.regNgayHetHan.value = formatDateIso(nextMonth);
  }

  function submitRegistration(e) {
    e.preventDefault();

    var payload = {
      BienSoDauKeo: el.regBienSoDauKeo.value.trim().toUpperCase(),
      BienSoRomooc: el.regBienSoRomooc.value.trim().toUpperCase(),
      TenTaiXe: el.regTenTaiXe.value.trim(),
      SoGPLX: el.regSoGPLX.value.trim(),
      TenPhuXe: el.regTenPhuXe.value.trim(),
      CCCDPhuXe: el.regCCCDPhuXe.value.trim(),
      TenDoanXe: el.regTenDoanXe.value.trim(),
      LoaiHang: el.regLoaiHang.value.trim(),
      NgayVao: el.regNgayVao.value,
      NgayHetHan: el.regNgayHetHan.value
    };

    if (!payload.BienSoDauKeo || !payload.TenTaiXe || !payload.SoGPLX || !payload.LoaiHang || !payload.NgayHetHan) {
      showToast('Vui lòng nhập đầy đủ các trường bắt buộc (*).', 'warning');
      return;
    }

    el.btnRegisterSubmit.disabled = true;
    showLoading('Đang lưu hồ sơ xe và khởi tạo mã QR...');

    apiPost('registerVehicle', { data: payload })
      .then(function (res) {
        if (!res.success) throw new Error(res.error || 'Đăng ký xe thất bại.');

        state.lastRegisteredVehicle = res.vehicle;
        renderQrTicket(res.vehicle);
        el.registerForm.reset();
        setDefaultRegistrationDates();
        showToast('Đã tạo mã QR: ' + res.vehicle.ID_XE, 'success');
        refreshSummaryQuietly();
      })
      .catch(function (err) {
        showToast(err.message, 'error');
      })
      .finally(function () {
        el.btnRegisterSubmit.disabled = false;
        hideLoading();
      });
  }

  function renderQrTicket(vehicle) {
    el.qrResultCard.classList.remove('hidden');
    el.qrDisplayId.textContent = vehicle.ID_XE;
    el.qrDisplayTractor.textContent = vehicle.BienSoDauKeo || '-';
    el.qrDisplayTrailer.textContent = vehicle.BienSoRomooc || '-';
    el.qrDisplayDriver.textContent = vehicle.TenTaiXe || '-';
    el.qrDisplayCargo.textContent = vehicle.LoaiHang || '-';
    el.qrDisplayExpiry.textContent = vehicle.NgayHetHan || '-';

    // QUAN TRỌNG: Mã QR CHỈ chứa ID_XE
    el.qrCodeBox.innerHTML = '';
    if (typeof QRCode !== 'undefined') {
      new QRCode(el.qrCodeBox, {
        text: vehicle.ID_XE,
        width: 190,
        height: 190,
        colorDark: '#000000',
        colorLight: '#ffffff',
        correctLevel: QRCode.CorrectLevel.H
      });
    } else {
      el.qrCodeBox.textContent = vehicle.ID_XE;
    }

    el.qrResultCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function downloadQrPng() {
    var v = state.lastRegisteredVehicle;
    if (!v) return;

    var sourceCanvas = el.qrCodeBox.querySelector('canvas');
    var sourceImg = el.qrCodeBox.querySelector('img');
    var qrDrawable = sourceCanvas || sourceImg;
    if (!qrDrawable) {
      showToast('Không tìm thấy hình ảnh QR để tải.', 'error');
      return;
    }

    // Vẽ thẻ QR đầy đủ thông tin lên canvas để tài xế lưu ảnh rõ ràng
    var cardCanvas = document.createElement('canvas');
    cardCanvas.width = 560;
    cardCanvas.height = 700;
    var ctx = cardCanvas.getContext('2d');

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, cardCanvas.width, cardCanvas.height);

    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 6;
    ctx.strokeRect(12, 12, cardCanvas.width - 24, cardCanvas.height - 24);

    ctx.fillStyle = '#0f172a';
    ctx.fillRect(12, 12, cardCanvas.width - 24, 72);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 24px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('PHIẾU QR XE RA VÀO CẢNG', cardCanvas.width / 2, 57);

    // Vẽ mã QR ở giữa
    var qrSize = 300;
    var qrX = (cardCanvas.width - qrSize) / 2;
    ctx.drawImage(qrDrawable, qrX, 108, qrSize, qrSize);

    // Mã ID_XE
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 34px Arial, sans-serif';
    ctx.fillText(v.ID_XE, cardCanvas.width / 2, 452);

    // Thông tin xe
    ctx.textAlign = 'left';
    ctx.font = 'bold 21px Arial, sans-serif';
    var startX = 48;
    ctx.fillText('Đầu kéo: ' + (v.BienSoDauKeo || '-'), startX, 502);
    ctx.fillText('Rơ-moóc: ' + (v.BienSoRomooc || '-'), startX, 536);
    ctx.fillText('Tài xế: ' + (v.TenTaiXe || '-'), startX, 570);
    ctx.fillText('Loại hàng: ' + (v.LoaiHang || '-'), startX, 604);
    ctx.fillStyle = '#b91c1c';
    ctx.fillText('Hạn vào cảng: ' + (v.NgayHetHan || '-'), startX, 638);

    var link = document.createElement('a');
    link.download = 'QR-' + v.ID_XE + '.png';
    link.href = cardCanvas.toDataURL('image/png');
    link.click();
  }

  function printQrTicket() {
    var v = state.lastRegisteredVehicle;
    if (!v) return;

    document.getElementById('printIdXe').textContent = v.ID_XE;
    document.getElementById('printTractor').textContent = v.BienSoDauKeo || '-';
    document.getElementById('printTrailer').textContent = v.BienSoRomooc || '-';
    document.getElementById('printDriver').textContent = v.TenTaiXe || '-';
    document.getElementById('printFleet').textContent = v.TenDoanXe || '-';
    document.getElementById('printCargo').textContent = v.LoaiHang || '-';
    document.getElementById('printStartDate').textContent = v.NgayVao || '-';
    document.getElementById('printExpiryDate').textContent = v.NgayHetHan || '-';

    var printQrTarget = document.getElementById('printQrTarget');
    printQrTarget.innerHTML = '';
    if (typeof QRCode !== 'undefined') {
      new QRCode(printQrTarget, {
        text: v.ID_XE,
        width: 170,
        height: 170,
        colorDark: '#000000',
        colorLight: '#ffffff',
        correctLevel: QRCode.CorrectLevel.H
      });
    }

    setTimeout(function () {
      window.print();
    }, 150);
  }

  // ==========================================================================
  // VAI TRÒ 1B: QUÉT QR XE VÀO CÁC LƯỢT TIẾP THEO (BẢO VỆ CỔNG VÀO)
  // ==========================================================================
  function lookupGateIn(rawId) {
    var idXe = normalizeCode(rawId);
    if (!idXe) {
      showToast('Vui lòng quét QR hoặc nhập mã ID_XE.', 'warning');
      return;
    }
    el.gateInManualId.value = idXe;
    showLoading('Đang tra cứu hồ sơ xe ' + idXe + '...');

    apiGet('getVehicle', { idXe: idXe })
      .then(function (res) {
        if (!res.success) {
          el.gateInResultCard.classList.add('hidden');
          throw new Error(res.error || 'Không tìm thấy xe.');
        }

        state.gateInContext = res;
        renderGateInResult(res);
      })
      .catch(function (err) {
        showToast(err.message, 'error');
      })
      .finally(hideLoading);
  }

  function renderGateInResult(res) {
    var v = res.vehicle;
    el.gateInResultCard.classList.remove('hidden');
    el.gateInQuickEditBox.classList.add('hidden');
    el.chkForceCheckIn.checked = false;
    el.qeSyncProfile.checked = false;

    // Điền sẵn form sửa nhanh
    el.qeBienSoDauKeo.value = v.BienSoDauKeo || '';
    el.qeBienSoRomooc.value = v.BienSoRomooc || '';
    el.qeTenTaiXe.value = v.TenTaiXe || '';
    el.qeLoaiHang.value = v.LoaiHang || '';

    // Hiển thị thông tin xe
    el.gateInVehicleInfo.innerHTML = buildVehicleGridHtml([
      ['Mã định danh (ID_XE)', v.ID_XE],
      ['Trạng thái hồ sơ', v.TrangThaiHoso + ' (Hạn: ' + v.NgayHetHan + ')'],
      ['Biển số đầu kéo', v.BienSoDauKeo],
      ['Biển số rơ-moóc', v.BienSoRomooc || '-'],
      ['Tài xế / GPLX', v.TenTaiXe + ' (' + v.SoGPLX + ')'],
      ['Đoàn xe', v.TenDoanXe || '-'],
      ['Phụ xe / CCCD', (v.TenPhuXe || '-') + (v.CCCDPhuXe ? ' (' + v.CCCDPhuXe + ')' : '')],
      ['Loại hàng mặc định', v.LoaiHang]
    ]);

    // Kiểm tra điều kiện hợp lệ
    el.gateInForceBox.classList.add('hidden');
    if (res.isLocked) {
      setAlertBox(el.gateInAlertBox, 'danger', '⛔ HỒ SƠ XE ĐANG BỊ KHÓA! Không được phép vào cảng.');
    } else if (res.isExpired) {
      setAlertBox(el.gateInAlertBox, 'danger', '⛔ HẾT HẠN VÀO CẢNG (Hạn: ' + v.NgayHetHan + ')! Chặn check-in.');
    } else if (res.activeTrip) {
      var t = res.activeTrip;
      setAlertBox(
        el.gateInAlertBox,
        'warning',
        '⚠️ CẢNH BÁO: Xe đang có chuyến CHƯA CHECK-OUT lượt trước (' + t.MaChuyen + ' | Trạng thái: ' + t.TrangThai + ' | Vào lúc: ' + t.ThoiGianVao + '). Bảo vệ vui lòng kiểm tra kỹ!'
      );
      el.gateInForceBox.classList.remove('hidden');
    } else {
      setAlertBox(el.gateInAlertBox, 'success', '✅ HỒ SƠ HỢP LỆ - Cho phép xe vào cảng nhận hàng.');
    }

    updateGateInConfirmButtonState();
    el.gateInResultCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function updateGateInConfirmButtonState() {
    var ctx = state.gateInContext;
    if (!ctx) {
      el.btnGateInConfirm.disabled = true;
      return;
    }
    if (ctx.isLocked || ctx.isExpired) {
      el.btnGateInConfirm.disabled = true;
      return;
    }
    if (ctx.activeTrip) {
      el.btnGateInConfirm.disabled = !el.chkForceCheckIn.checked;
      return;
    }
    el.btnGateInConfirm.disabled = false;
  }

  function submitGateInCheckIn() {
    var ctx = state.gateInContext;
    if (!ctx || !ctx.vehicle) return;

    var payload = {
      idXe: ctx.vehicle.ID_XE,
      forceCheckIn: Boolean(ctx.activeTrip && el.chkForceCheckIn.checked),
      syncProfile: el.qeSyncProfile.checked,
      overrides: {
        BienSoDauKeo: el.qeBienSoDauKeo.value.trim().toUpperCase(),
        BienSoRomooc: el.qeBienSoRomooc.value.trim().toUpperCase(),
        TenTaiXe: el.qeTenTaiXe.value.trim(),
        LoaiHang: el.qeLoaiHang.value.trim()
      }
    };

    el.btnGateInConfirm.disabled = true;
    showLoading('Đang ghi nhận xe vào NHAT_KY_RA_VAO...');

    apiPost('checkInVehicle', payload)
      .then(function (res) {
        if (!res.success) throw new Error(res.error || 'Check-in thất bại.');
        showToast('✅ Đã cho xe ' + ctx.vehicle.ID_XE + ' vào cảng (' + res.trip.MaChuyen + ')', 'success');
        el.gateInResultCard.classList.add('hidden');
        el.gateInManualId.value = '';
        state.gateInContext = null;
        refreshSummaryQuietly();
      })
      .catch(function (err) {
        showToast(err.message, 'error');
        updateGateInConfirmButtonState();
      })
      .finally(hideLoading);
  }

  // ==========================================================================
  // VAI TRÒ 2: TALLY CẦU CẢNG (TỐI GIẢN, CHỐNG GỬI TRÙNG)
  // ==========================================================================
  function lookupTally(rawId) {
    var idXe = normalizeCode(rawId);
    if (!idXe) {
      showToast('Vui lòng quét QR hoặc nhập mã ID_XE.', 'warning');
      return;
    }

    el.tallyManualId.value = idXe;
    el.tallySuccessBanner.classList.add('hidden');
    showLoading('Đang tìm chuyến DANG_TRONG_CANG cho xe ' + idXe + '...');

    apiGet('getVehicle', { idXe: idXe })
      .then(function (res) {
        if (!res.success) {
          el.tallyFormCard.classList.add('hidden');
          throw new Error(res.error || 'Không tìm thấy xe.');
        }

        state.tallyContext = res;
        renderTallyScreen(res);
      })
      .catch(function (err) {
        showToast(err.message, 'error');
      })
      .finally(hideLoading);
  }

  function renderTallyScreen(res) {
    var v = res.vehicle;
    var trip = res.activeTrip;

    el.tallyFormCard.classList.remove('hidden');
    el.tallyForm.classList.remove('hidden');
    el.btnTallySubmit.disabled = false;

    if (!trip) {
      setAlertBox(el.tallyAlertBox, 'danger', '⛔ Xe ' + v.ID_XE + ' hiện KHÔNG có chuyến nào trong cảng (chưa check-in cổng vào).');
      el.tallyVehicleSummary.innerHTML = '<strong>' + escapeHtml(v.ID_XE) + ' • ' + escapeHtml(v.BienSoDauKeo) + '</strong>';
      el.tallyForm.classList.add('hidden');
      return;
    }

    el.tallyVehicleSummary.innerHTML =
      '<div style="font-size:1.15rem;font-weight:900;">' + escapeHtml(trip.ID_XE) + ' • ' + escapeHtml(trip.BienSoDauKeo) +
      (trip.BienSoRomooc ? ' / ' + escapeHtml(trip.BienSoRomooc) : '') + '</div>' +
      '<div>Tài xế: <strong>' + escapeHtml(trip.TenTaiXe) + '</strong> | Giờ vào: <strong>' + escapeHtml(trip.ThoiGianVao) + '</strong></div>' +
      '<div>Mã chuyến: <strong>' + escapeHtml(trip.MaChuyen) + '</strong></div>';

    if (trip.TrangThai === STATUS_TRIP.WEIGHED) {
      setAlertBox(
        el.tallyAlertBox,
        'warning',
        '⚠️ Chuyến này ĐÃ CẬP NHẬT TALLY trước đó: ' + trip.TrongLuongHang + ' (lúc ' + trip.ThoiGianTally + '). Không thể gửi trùng!'
      );
      el.tallyForm.classList.add('hidden');
      return;
    }

    setAlertBox(el.tallyAlertBox, 'success', '✅ Đang chờ Tally cập nhật trọng lượng hàng.');
    el.tallyWeightValue.value = '';
    el.tallyCargoEdit.value = trip.LoaiHang || v.LoaiHang || '';
    el.tallyNotes.value = '';
    el.tallyWeightValue.focus();
  }

  function submitTallyWeight(e) {
    e.preventDefault();
    var ctx = state.tallyContext;
    if (!ctx || !ctx.activeTrip) return;

    var rawWeight = el.tallyWeightValue.value.trim().replace(',', '.');
    if (!rawWeight || isNaN(Number(rawWeight)) || Number(rawWeight) <= 0) {
      showToast('Vui lòng nhập trọng lượng hàng hợp lệ (> 0).', 'warning');
      el.tallyWeightValue.focus();
      return;
    }

    var formattedWeight = rawWeight + ' ' + el.tallyWeightUnit.value;
    el.btnTallySubmit.disabled = true;
    showLoading('Đang gửi trọng lượng Tally (' + formattedWeight + ')...');

    apiPost('updateTally', {
      idXe: ctx.vehicle.ID_XE,
      maChuyen: ctx.activeTrip.MaChuyen,
      trongLuongHang: formattedWeight,
      loaiHang: el.tallyCargoEdit.value.trim(),
      ghiChuTally: el.tallyNotes.value.trim()
    })
      .then(function (res) {
        if (!res.success) throw new Error(res.error || 'Lưu Tally thất bại.');

        el.tallyFormCard.classList.add('hidden');
        el.tallySuccessBanner.classList.remove('hidden');
        el.tallySuccessDetail.innerHTML =
          'Xe <strong>' + escapeHtml(res.trip.ID_XE) + ' (' + escapeHtml(res.trip.BienSoDauKeo) + ')</strong><br/>' +
          'Trọng lượng đã lưu: <strong>' + escapeHtml(res.trip.TrongLuongHang) + '</strong><br/>' +
          'Thời gian Tally: ' + escapeHtml(res.trip.ThoiGianTally);

        state.tallyContext = null;
        el.tallyManualId.value = '';
        showToast('Đã lưu Tally thành công!', 'success');
        refreshSummaryQuietly();
      })
      .catch(function (err) {
        showToast(err.message, 'error');
        el.btnTallySubmit.disabled = false;
      })
      .finally(hideLoading);
  }

  // ==========================================================================
  // VAI TRÒ 3: BẢO VỆ CỔNG RA
  // ==========================================================================
  function lookupGateOut(rawId) {
    var idXe = normalizeCode(rawId);
    if (!idXe) {
      showToast('Vui lòng quét QR hoặc nhập mã ID_XE.', 'warning');
      return;
    }

    el.gateOutManualId.value = idXe;
    showLoading('Đang tải thông tin xe & trọng lượng Tally cho ' + idXe + '...');

    apiGet('getVehicle', { idXe: idXe })
      .then(function (res) {
        if (!res.success) {
          el.gateOutResultCard.classList.add('hidden');
          throw new Error(res.error || 'Không tìm thấy xe.');
        }

        state.gateOutContext = res;
        renderGateOutResult(res);
      })
      .catch(function (err) {
        showToast(err.message, 'error');
      })
      .finally(hideLoading);
  }

  function renderGateOutResult(res) {
    var v = res.vehicle;
    var trip = res.activeTrip;

    el.gateOutResultCard.classList.remove('hidden');
    el.gateOutTallyHighlight.classList.add('hidden');

    if (!trip) {
      setAlertBox(el.gateOutAlertBox, 'warning', '⚠️ Xe ' + v.ID_XE + ' hiện không có chuyến nào đang trong cảng để check-out.');
      el.gateOutVehicleInfo.innerHTML = buildVehicleGridHtml([
        ['ID_XE', v.ID_XE],
        ['Đầu kéo / Rơ-moóc', v.BienSoDauKeo + (v.BienSoRomooc ? ' / ' + v.BienSoRomooc : '')],
        ['Tài xế', v.TenTaiXe],
        ['Chuyến gần nhất', res.latestTrip ? (res.latestTrip.TrangThai + ' lúc ' + (res.latestTrip.ThoiGianRa || res.latestTrip.ThoiGianVao)) : 'Chưa có']
      ]);
      el.btnGateOutConfirm.disabled = true;
      return;
    }

    el.gateOutVehicleInfo.innerHTML = buildVehicleGridHtml([
      ['Mã chuyến', trip.MaChuyen],
      ['Mã xe (ID_XE)', trip.ID_XE],
      ['Biển số đầu kéo', trip.BienSoDauKeo],
      ['Biển số rơ-moóc', trip.BienSoRomooc || '-'],
      ['Tài xế', trip.TenTaiXe],
      ['Loại hàng', trip.LoaiHang],
      ['Thời gian vào cảng', trip.ThoiGianVao],
      ['Trạng thái hiện tại', trip.TrangThai]
    ]);

    if (trip.TrangThai === STATUS_TRIP.IN_PORT) {
      setAlertBox(
        el.gateOutAlertBox,
        'danger',
        '⛔ CHƯA XÁC NHẬN TRỌNG LƯỢNG TALLY! Xe chưa được Tally cầu cảng nhập trọng lượng hàng, KHÔNG ĐƯỢC CHO RA CỔNG.'
      );
      el.btnGateOutConfirm.disabled = true;
    } else if (trip.TrangThai === STATUS_TRIP.WEIGHED) {
      setAlertBox(el.gateOutAlertBox, 'success', '✅ ĐÃ CÓ XÁC NHẬN TALLY - Đối chiếu thông tin và bấm xác nhận cho xe ra.');
      el.gateOutTallyHighlight.classList.remove('hidden');
      el.gateOutWeightDisplay.textContent = trip.TrongLuongHang || '-';
      el.gateOutTallyMeta.textContent =
        'Thời gian Tally: ' + (trip.ThoiGianTally || '-') +
        (trip.GhiChuTally ? ' | Ghi chú: ' + trip.GhiChuTally : '');
      el.btnGateOutConfirm.disabled = false;
    } else {
      setAlertBox(el.gateOutAlertBox, 'warning', 'Trạng thái chuyến không hợp lệ để check-out: ' + trip.TrangThai);
      el.btnGateOutConfirm.disabled = true;
    }

    el.gateOutResultCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function submitGateOutConfirm() {
    var ctx = state.gateOutContext;
    if (!ctx || !ctx.activeTrip) return;

    el.btnGateOutConfirm.disabled = true;
    showLoading('Đang ghi nhận thời gian ra cổng...');

    apiPost('checkOutVehicle', {
      idXe: ctx.vehicle.ID_XE,
      maChuyen: ctx.activeTrip.MaChuyen
    })
      .then(function (res) {
        if (!res.success) throw new Error(res.error || 'Xác nhận ra cổng thất bại.');
        showToast('🚧 Đã xác nhận xe ' + res.trip.ID_XE + ' ra cổng lúc ' + res.trip.ThoiGianRa, 'success');
        el.gateOutResultCard.classList.add('hidden');
        el.gateOutManualId.value = '';
        state.gateOutContext = null;
        refreshSummaryQuietly();
      })
      .catch(function (err) {
        showToast(err.message, 'error');
        el.btnGateOutConfirm.disabled = false;
      })
      .finally(hideLoading);
  }

  // ==========================================================================
  // CAMERA QR SCANNER (HTML5-QRCODE)
  // ==========================================================================
  function openQrScanner(targetRole) {
    if (typeof Html5Qrcode === 'undefined') {
      showToast('Thư viện camera chưa tải xong hoặc không có mạng. Hãy nhập mã ID_XE thủ công.', 'error');
      return;
    }

    state.scanner.activeTarget = targetRole;
    state.scanner.isHandling = false;
    el.scannerModal.classList.remove('hidden');
    el.scannerStatusText.textContent = 'Đang khởi động camera...';
    el.scannerCameraSelectRow.classList.add('hidden');

    if (!state.scanner.instance) {
      state.scanner.instance = new Html5Qrcode('qrReader');
    }

    Html5Qrcode.getCameras()
      .then(function (devices) {
        if (!devices || devices.length === 0) {
          throw new Error('Không tìm thấy camera trên thiết bị.');
        }

        el.cameraSelect.innerHTML = devices.map(function (d, idx) {
          return '<option value="' + escapeHtml(d.id) + '">' + escapeHtml(d.label || ('Camera ' + (idx + 1))) + '</option>';
        }).join('');

        // Ưu tiên camera sau (back / environment)
        var preferredCam = devices[devices.length - 1];
        for (var i = 0; i < devices.length; i++) {
          var lbl = (devices[i].label || '').toLowerCase();
          if (lbl.indexOf('back') !== -1 || lbl.indexOf('rear') !== -1 || lbl.indexOf('environment') !== -1) {
            preferredCam = devices[i];
            break;
          }
        }
        el.cameraSelect.value = preferredCam.id;
        if (devices.length > 1) {
          el.scannerCameraSelectRow.classList.remove('hidden');
        }

        return startScannerStream(preferredCam.id);
      })
      .catch(function (err) {
        // Fallback nếu trình duyệt chặn liệt kê device nhưng cho phép facingMode environment
        startScannerStream({ facingMode: 'environment' }).catch(function () {
          el.scannerStatusText.textContent = 'Không mở được camera (' + err.message + '). Vui lòng cấp quyền Camera hoặc dùng HTTPS.';
        });
      });
  }

  function startScannerStream(cameraIdOrConfig) {
    if (!state.scanner.instance) return Promise.reject(new Error('Scanner chưa sẵn sàng'));
    return state.scanner.instance.start(
      cameraIdOrConfig,
      { fps: 12, qrbox: { width: 250, height: 250 }, aspectRatio: 1.0 },
      onQrScanSuccess,
      function () { /* ignore frame decode misses */ }
    ).then(function () {
      el.scannerStatusText.textContent = 'Đưa mã QR vào giữa khung vuông để quét tự động...';
    });
  }

  function restartScannerWithCamera(cameraId) {
    if (!state.scanner.instance) return;
    stopScannerStream().then(function () {
      return startScannerStream(cameraId);
    });
  }

  function stopScannerStream() {
    if (!state.scanner.instance) return Promise.resolve();
    try {
      if (state.scanner.instance.isScanning) {
        return state.scanner.instance.stop().catch(function () {});
      }
    } catch (e) {}
    return Promise.resolve();
  }

  function closeQrScanner() {
    stopScannerStream().finally(function () {
      el.scannerModal.classList.add('hidden');
    });
  }

  function onQrScanSuccess(decodedText) {
    if (state.scanner.isHandling) return;
    state.scanner.isHandling = true;

    var code = normalizeCode(decodedText);
    var target = state.scanner.activeTarget;

    stopScannerStream().finally(function () {
      el.scannerModal.classList.add('hidden');
      if (target === 'GATE_IN') {
        lookupGateIn(code);
      } else if (target === 'TALLY') {
        lookupTally(code);
      } else if (target === 'GATE_OUT') {
        lookupGateOut(code);
      } else {
        routeScannedCodeToCurrentRole(code);
      }
    });
  }

  function routeScannedCodeToCurrentRole(idXe) {
    if (state.currentRole === 'GATE_IN') {
      switchGateInTab('scan');
      lookupGateIn(idXe);
    } else if (state.currentRole === 'TALLY') {
      lookupTally(idXe);
    } else if (state.currentRole === 'GATE_OUT') {
      lookupGateOut(idXe);
    }
  }

  // ==========================================================================
  // UI HELPERS
  // ==========================================================================
  function buildVehicleGridHtml(pairs) {
    return pairs.map(function (item) {
      return (
        '<div class="info-item">' +
          '<span>' + escapeHtml(item[0]) + '</span>' +
          '<strong>' + escapeHtml(item[1] || '-') + '</strong>' +
        '</div>'
      );
    }).join('');
  }

  function setAlertBox(boxEl, type, message) {
    boxEl.className = 'alert alert-' + type;
    boxEl.textContent = message;
    boxEl.classList.remove('hidden');
  }

  function showLoading(msg) {
    el.loadingMessage.textContent = msg || 'Đang xử lý...';
    el.loadingOverlay.classList.remove('hidden');
  }

  function hideLoading() {
    el.loadingOverlay.classList.add('hidden');
  }

  function showToast(message, type) {
    var toast = document.createElement('div');
    toast.className = 'toast toast-' + (type || 'info');
    toast.textContent = message;
    el.toastContainer.appendChild(toast);

    setTimeout(function () {
      toast.remove();
    }, 4200);
  }

  function normalizeCode(val) {
    return String(val || '').trim().toUpperCase();
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getLocalDateIso() {
    return formatDateIso(new Date());
  }

  function formatDateIso(d) {
    var y = d.getFullYear();
    var m = ('0' + (d.getMonth() + 1)).slice(-2);
    var day = ('0' + d.getDate()).slice(-2);
    return y + '-' + m + '-' + day;
  }

  function formatDateTimeLocal(d) {
    var hh = ('0' + d.getHours()).slice(-2);
    var mm = ('0' + d.getMinutes()).slice(-2);
    var ss = ('0' + d.getSeconds()).slice(-2);
    return formatDateIso(d) + ' ' + hh + ':' + mm + ':' + ss;
  }

  // ==========================================================================
  // CHẾ ĐỘ DEMO NỘI BỘ (MÔ PHỎNG GOOGLE SHEETS TRONG LOCALSTORAGE)
  // ==========================================================================
  var DemoBackend = {
    getDb: function () {
      var raw = localStorage.getItem(STORAGE_KEYS.DEMO_DB);
      if (raw) {
        try { return JSON.parse(raw); } catch (e) {}
      }
      return this.resetSeed();
    },
    saveDb: function (db) {
      localStorage.setItem(STORAGE_KEYS.DEMO_DB, JSON.stringify(db));
    },
    resetSeed: function () {
      var today = getLocalDateIso();
      var nextMonth = new Date();
      nextMonth.setDate(nextMonth.getDate() + 30);
      var expiredDate = new Date();
      expiredDate.setDate(expiredDate.getDate() - 5);

      var db = {
        vehicles: [
          {
            ID_XE: 'XE-2026-0001',
            BienSoDauKeo: '15C-123.45',
            BienSoRomooc: '15R-045.67',
            TenTaiXe: 'Nguyễn Văn An',
            SoGPLX: '310192004567',
            TenPhuXe: 'Trần Văn Bình',
            CCCDPhuXe: '031095001122',
            TenDoanXe: 'Vận tải Biển Đông',
            LoaiHang: 'Thép cuộn',
            NgayVao: today,
            NgayHetHan: formatDateIso(nextMonth),
            TrangThaiHoso: 'Hợp lệ'
          },
          {
            ID_XE: 'XE-2026-0002',
            BienSoDauKeo: '29H-888.99',
            BienSoRomooc: '29R-112.34',
            TenTaiXe: 'Lê Hoàng Nam',
            SoGPLX: '010189009988',
            TenPhuXe: '',
            CCCDPhuXe: '',
            TenDoanXe: 'Logistics Thăng Long',
            LoaiHang: 'Phân bón NPK',
            NgayVao: today,
            NgayHetHan: formatDateIso(nextMonth),
            TrangThaiHoso: 'Hợp lệ'
          },
          {
            ID_XE: 'XE-2026-0003',
            BienSoDauKeo: '14C-555.21',
            BienSoRomooc: '14R-009.88',
            TenTaiXe: 'Phạm Minh Tuấn',
            SoGPLX: '220190003344',
            TenPhuXe: '',
            CCCDPhuXe: '',
            TenDoanXe: 'Quảng Ninh Trans',
            LoaiHang: 'Than cám',
            NgayVao: formatDateIso(expiredDate),
            NgayHetHan: formatDateIso(expiredDate),
            TrangThaiHoso: 'Hết hạn'
          }
        ],
        trips: [
          {
            MaChuyen: 'CH-DEMO-001',
            ID_XE: 'XE-2026-0001',
            BienSoDauKeo: '15C-123.45',
            BienSoRomooc: '15R-045.67',
            TenTaiXe: 'Nguyễn Văn An',
            LoaiHang: 'Thép cuộn',
            ThoiGianVao: today + ' 08:15:00',
            ThoiGianTally: '',
            TrongLuongHang: '',
            GhiChuTally: '',
            ThoiGianRa: '',
            TrangThai: STATUS_TRIP.IN_PORT
          },
          {
            MaChuyen: 'CH-DEMO-002',
            ID_XE: 'XE-2026-0002',
            BienSoDauKeo: '29H-888.99',
            BienSoRomooc: '29R-112.34',
            TenTaiXe: 'Lê Hoàng Nam',
            LoaiHang: 'Phân bón NPK',
            ThoiGianVao: today + ' 07:40:00',
            ThoiGianTally: today + ' 09:05:00',
            TrongLuongHang: '31.8 Tấn',
            GhiChuTally: 'Hầm số 2 - Bạt kín',
            ThoiGianRa: '',
            TrangThai: STATUS_TRIP.WEIGHED
          }
        ]
      };
      this.saveDb(db);
      return db;
    },
    handleGet: function (action, params) {
      var db = this.getDb();
      var today = getLocalDateIso();

      if (action === 'getSummary') {
        var inPort = 0, waitingExit = 0, exitedToday = 0, activeTrips = [];
        for (var i = db.trips.length - 1; i >= 0; i--) {
          var t = db.trips[i];
          if (t.TrangThai === STATUS_TRIP.IN_PORT) {
            inPort++; activeTrips.push(t);
          } else if (t.TrangThai === STATUS_TRIP.WEIGHED) {
            waitingExit++; activeTrips.push(t);
          } else if (t.TrangThai === STATUS_TRIP.EXITED && String(t.ThoiGianRa).indexOf(today) === 0) {
            exitedToday++;
          }
        }
        return Promise.resolve({
          success: true,
          stats: {
            totalVehicles: db.vehicles.length,
            inPort: inPort,
            waitingExit: waitingExit,
            exitedToday: exitedToday
          },
          activeTrips: activeTrips
        });
      }

      if (action === 'getVehicle') {
        var idXe = normalizeCode(params.idXe);
        var v = db.vehicles.find(function (item) { return item.ID_XE === idXe; });
        if (!v) return Promise.resolve({ success: false, error: 'Không tìm thấy xe ' + idXe + ' (Demo).' });

        var trips = db.trips.filter(function (t) { return t.ID_XE === idXe; });
        var activeTrip = null;
        for (var j = trips.length - 1; j >= 0; j--) {
          if (trips[j].TrangThai !== STATUS_TRIP.EXITED) {
            activeTrip = trips[j];
            break;
          }
        }
        var isExpired = (today > v.NgayHetHan) || v.TrangThaiHoso === 'Hết hạn';
        return Promise.resolve({
          success: true,
          today: today,
          vehicle: v,
          isExpired: isExpired,
          isLocked: v.TrangThaiHoso === 'Khóa',
          activeTrip: activeTrip,
          latestTrip: trips[trips.length - 1] || null
        });
      }

      return Promise.resolve({ success: false, error: 'Action Demo GET chưa hỗ trợ: ' + action });
    },
    handlePost: function (action, payload) {
      var db = this.getDb();
      var today = getLocalDateIso();
      var now = formatDateTimeLocal(new Date());

      if (action === 'registerVehicle') {
        var d = payload.data || {};
        var nextNum = ('0000' + (db.vehicles.length + 1)).slice(-4);
        var idXe = 'XE-' + today.slice(0, 4) + '-' + nextNum;
        var vehicle = {
          ID_XE: idXe,
          BienSoDauKeo: d.BienSoDauKeo,
          BienSoRomooc: d.BienSoRomooc || '',
          TenTaiXe: d.TenTaiXe,
          SoGPLX: d.SoGPLX,
          TenPhuXe: d.TenPhuXe || '',
          CCCDPhuXe: d.CCCDPhuXe || '',
          TenDoanXe: d.TenDoanXe || '',
          LoaiHang: d.LoaiHang,
          NgayVao: d.NgayVao || today,
          NgayHetHan: d.NgayHetHan,
          TrangThaiHoso: today > d.NgayHetHan ? 'Hết hạn' : 'Hợp lệ'
        };
        var trip = {
          MaChuyen: 'CH-DEMO-' + Date.now().toString().slice(-6),
          ID_XE: idXe,
          BienSoDauKeo: vehicle.BienSoDauKeo,
          BienSoRomooc: vehicle.BienSoRomooc,
          TenTaiXe: vehicle.TenTaiXe,
          LoaiHang: vehicle.LoaiHang,
          ThoiGianVao: now,
          ThoiGianTally: '',
          TrongLuongHang: '',
          GhiChuTally: '',
          ThoiGianRa: '',
          TrangThai: STATUS_TRIP.IN_PORT
        };
        db.vehicles.push(vehicle);
        db.trips.push(trip);
        this.saveDb(db);
        return Promise.resolve({ success: true, vehicle: vehicle, trip: trip });
      }

      if (action === 'checkInVehicle') {
        var idCheckIn = normalizeCode(payload.idXe);
        var vFound = db.vehicles.find(function (item) { return item.ID_XE === idCheckIn; });
        if (!vFound) return Promise.resolve({ success: false, error: 'Không tìm thấy xe.' });
        if (today > vFound.NgayHetHan) return Promise.resolve({ success: false, error: 'HẾT HẠN VÀO CẢNG!' });

        var ov = payload.overrides || {};
        if (payload.syncProfile) {
          vFound.BienSoDauKeo = ov.BienSoDauKeo || vFound.BienSoDauKeo;
          vFound.BienSoRomooc = ov.BienSoRomooc !== undefined ? ov.BienSoRomooc : vFound.BienSoRomooc;
          vFound.TenTaiXe = ov.TenTaiXe || vFound.TenTaiXe;
          vFound.LoaiHang = ov.LoaiHang || vFound.LoaiHang;
        }
        var newTrip = {
          MaChuyen: 'CH-DEMO-' + Date.now().toString().slice(-6),
          ID_XE: idCheckIn,
          BienSoDauKeo: ov.BienSoDauKeo || vFound.BienSoDauKeo,
          BienSoRomooc: ov.BienSoRomooc !== undefined ? ov.BienSoRomooc : vFound.BienSoRomooc,
          TenTaiXe: ov.TenTaiXe || vFound.TenTaiXe,
          LoaiHang: ov.LoaiHang || vFound.LoaiHang,
          ThoiGianVao: now,
          ThoiGianTally: '',
          TrongLuongHang: '',
          GhiChuTally: '',
          ThoiGianRa: '',
          TrangThai: STATUS_TRIP.IN_PORT
        };
        db.trips.push(newTrip);
        this.saveDb(db);
        return Promise.resolve({ success: true, trip: newTrip });
      }

      if (action === 'updateTally') {
        var tFound = null;
        for (var i = db.trips.length - 1; i >= 0; i--) {
          if (db.trips[i].MaChuyen === payload.maChuyen && db.trips[i].TrangThai === STATUS_TRIP.IN_PORT) {
            tFound = db.trips[i];
            break;
          }
        }
        if (!tFound) return Promise.resolve({ success: false, error: 'Không tìm thấy chuyến DANG_TRONG_CANG.' });

        tFound.TrongLuongHang = payload.trongLuongHang;
        tFound.ThoiGianTally = now;
        tFound.GhiChuTally = payload.ghiChuTally || '';
        if (payload.loaiHang) tFound.LoaiHang = payload.loaiHang;
        tFound.TrangThai = STATUS_TRIP.WEIGHED;
        this.saveDb(db);
        return Promise.resolve({ success: true, trip: tFound });
      }

      if (action === 'checkOutVehicle') {
        var tExit = null;
        for (var j = db.trips.length - 1; j >= 0; j--) {
          if (db.trips[j].MaChuyen === payload.maChuyen && db.trips[j].TrangThai === STATUS_TRIP.WEIGHED) {
            tExit = db.trips[j];
            break;
          }
        }
        if (!tExit) return Promise.resolve({ success: false, error: 'Chưa xác nhận trọng lượng Tally!' });

        tExit.ThoiGianRa = now;
        tExit.TrangThai = STATUS_TRIP.EXITED;
        this.saveDb(db);
        return Promise.resolve({ success: true, trip: tExit });
      }

      return Promise.resolve({ success: false, error: 'Action Demo POST chưa hỗ trợ: ' + action });
    }
  };
})();
