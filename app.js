/**
 * ============================================================================
 * CẢNG THÉP PHÚ MỸ - KIỂM SOÁT XE RA VÀO CỔNG QR (DASHBOARD + PHÂN QUYỀN)
 * ============================================================================
 */

(function () {
  'use strict';

  var DEFAULT_API_URL = 'https://script.google.com/macros/s/AKfycbwPQphdMU2CBJwrl16W26XzdI6SKNV1o3ByaYNYWThj-mo1fy9oLs-jxK4D9oXX64XF/exec';

  var STORAGE_KEYS = {
    API_URL: 'port_qr_api_url',
    DEMO_MODE: 'port_qr_demo_mode',
    USER: 'port_qr_session_user',
    THEME: 'port_qr_theme',
    DEMO_DB: 'port_qr_demo_db_v2'
  };

  var DEPT_META = {
    GATE_IN: {
      label: 'Bảo vệ Cổng Vào',
      panelTitle: 'Quét QR & Kiểm soát Cổng Vào',
      panelSub: 'Quét mã QR phiếu xe hoặc nhập ID_XE để kiểm tra hạn & cho vào cảng',
      quickTitle: 'Hồ sơ xe đăng ký gần đây',
      quickSub: 'Chọn nhanh để kiểm tra vào cảng hoặc in lại mã QR'
    },
    TALLY: {
      label: 'Tally Cầu Cảng',
      panelTitle: 'Quét QR & Cập nhật Trọng lượng Tally',
      panelSub: 'Quét mã QR xe đang trong cảng và nhập trọng lượng hàng đã nhận',
      quickTitle: 'Xe chờ Tally cân hàng (Đang trong cảng)',
      quickSub: 'Bấm chọn xe để nhập trọng lượng hàng đã nhận'
    },
    GATE_OUT: {
      label: 'Bảo vệ Cổng Ra',
      panelTitle: 'Quét QR & Kiểm soát Cổng Ra',
      panelSub: 'Quét mã QR để đối chiếu trọng lượng Tally và xác nhận cho xe ra cổng',
      quickTitle: 'Cho ra nhanh (Đã cân Tally chờ ra)',
      quickSub: 'Xe đã hoàn tất Tally và sẵn sàng qua cổng ra'
    },
    ADMIN: {
      label: 'Quản trị Cảng'
    }
  };

  var STATUS_TRIP = {
    IN_PORT: 'DANG_TRONG_CANG',
    WEIGHED: 'DA_CAN_CHO_RA',
    EXITED: 'DA_RA_CONG'
  };

  var state = {
    apiUrl: localStorage.getItem(STORAGE_KEYS.API_URL) || DEFAULT_API_URL,
    demoMode: localStorage.getItem(STORAGE_KEYS.DEMO_MODE) === 'true',
    currentUser: loadStoredUser(),
    adminViewRole: 'GATE_IN',
    activeTab: 'live',
    theme: localStorage.getItem(STORAGE_KEYS.THEME) || 'light',
    summary: {
      stats: { totalVehicles: 0, inPort: 0, waitingExit: 0, enteredToday: 0, exitedToday: 0 },
      activeTrips: [],
      recentTrips: [],
      recentVehicles: []
    },
    opContext: null,
    lastRegisteredVehicle: null,
    scanner: { instance: null, isHandling: false }
  };

  var el = {};

  function loadStoredUser() {
    try {
      var raw = localStorage.getItem(STORAGE_KEYS.USER);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function getEffectiveRole() {
    if (!state.currentUser) return '';
    if (state.currentUser.BoPhan === 'ADMIN') {
      return state.adminViewRole || 'GATE_IN';
    }
    return state.currentUser.BoPhan;
  }

  function isAdmin() {
    return Boolean(state.currentUser && state.currentUser.BoPhan === 'ADMIN');
  }

  // ==========================================================================
  // CACHE DOM ELEMENTS & INIT
  // ==========================================================================
  function cacheElements() {
    el.loginScreen = document.getElementById('loginScreen');
    el.appShell = document.getElementById('appShell');

    el.loginForm = document.getElementById('loginForm');
    el.loginUsername = document.getElementById('loginUsername');
    el.loginPassword = document.getElementById('loginPassword');
    el.loginErrorBox = document.getElementById('loginErrorBox');
    el.btnLoginSubmit = document.getElementById('btnLoginSubmit');
    el.chkLoginDemoMode = document.getElementById('chkLoginDemoMode');

    el.headerDeptLabel = document.getElementById('headerDeptLabel');
    el.adminViewSwitch = document.getElementById('adminViewSwitch');
    el.liveClockTime = document.getElementById('liveClockTime');
    el.liveClockDate = document.getElementById('liveClockDate');
    el.syncStatusPill = document.getElementById('syncStatusPill');
    el.syncStatusText = document.getElementById('syncStatusText');
    el.headerUserText = document.getElementById('headerUserText');

    el.navActiveCount = document.getElementById('navActiveCount');
    el.navTabSettings = document.getElementById('navTabSettings');
    el.btnOpenRegisterModal = document.getElementById('btnOpenRegisterModal');

    // KPIs
    el.kpiTotalInside = document.getElementById('kpiTotalInside');
    el.kpiCapacityPct = document.getElementById('kpiCapacityPct');
    el.kpiCapacityBar = document.getElementById('kpiCapacityBar');
    el.kpiWaitingTally = document.getElementById('kpiWaitingTally');
    el.kpiWaitingExit = document.getElementById('kpiWaitingExit');
    el.kpiExitedToday = document.getElementById('kpiExitedToday');
    el.kpiEnteredToday = document.getElementById('kpiEnteredToday');

    // Main scan & operation panel
    el.scanPanelTitle = document.getElementById('scanPanelTitle');
    el.scanPanelSubtitle = document.getElementById('scanPanelSubtitle');
    el.mainCodeInput = document.getElementById('mainCodeInput');
    el.quickSampleChips = document.getElementById('quickSampleChips');

    el.operationResultArea = document.getElementById('operationResultArea');
    el.opAlertBox = document.getElementById('opAlertBox');
    el.opTallyHighlight = document.getElementById('opTallyHighlight');
    el.opWeightDisplay = document.getElementById('opWeightDisplay');
    el.opTallyMeta = document.getElementById('opTallyMeta');
    el.opVehicleGrid = document.getElementById('opVehicleGrid');

    // Role-specific operation controls
    el.opGateInControls = document.getElementById('opGateInControls');
    el.opQuickEditBox = document.getElementById('opQuickEditBox');
    el.qeBienSoDauKeo = document.getElementById('qeBienSoDauKeo');
    el.qeBienSoRomooc = document.getElementById('qeBienSoRomooc');
    el.qeTenTaiXe = document.getElementById('qeTenTaiXe');
    el.qeLoaiHang = document.getElementById('qeLoaiHang');
    el.qeSyncProfile = document.getElementById('qeSyncProfile');
    el.opGateInForceBox = document.getElementById('opGateInForceBox');
    el.chkForceCheckIn = document.getElementById('chkForceCheckIn');
    el.btnOpGateInConfirm = document.getElementById('btnOpGateInConfirm');

    el.opTallyControls = document.getElementById('opTallyControls');
    el.opTallyForm = document.getElementById('opTallyForm');
    el.opTallyWeightValue = document.getElementById('opTallyWeightValue');
    el.opTallyWeightUnit = document.getElementById('opTallyWeightUnit');
    el.opTallyCargoEdit = document.getElementById('opTallyCargoEdit');
    el.opTallyNotes = document.getElementById('opTallyNotes');
    el.btnOpTallySubmit = document.getElementById('btnOpTallySubmit');
    el.opTallySuccessBanner = document.getElementById('opTallySuccessBanner');
    el.opTallySuccessDetail = document.getElementById('opTallySuccessDetail');

    el.opGateOutControls = document.getElementById('opGateOutControls');
    el.btnOpGateOutConfirm = document.getElementById('btnOpGateOutConfirm');

    // Quick list & Live log
    el.quickListTitle = document.getElementById('quickListTitle');
    el.quickListSubtitle = document.getElementById('quickListSubtitle');
    el.quickActionList = document.getElementById('quickActionList');
    el.liveLogFilter = document.getElementById('liveLogFilter');
    el.liveLogFeed = document.getElementById('liveLogFeed');

    // Data tabs
    el.activeTableBody = document.getElementById('activeTableBody');
    el.vehicleSearchInput = document.getElementById('vehicleSearchInput');
    el.vehiclesTableBody = document.getElementById('vehiclesTableBody');
    el.logsTableBody = document.getElementById('logsTableBody');
    el.statsDetailGrid = document.getElementById('statsDetailGrid');

    // Settings & Users
    el.inputApiUrl = document.getElementById('inputApiUrl');
    el.chkDemoMode = document.getElementById('chkDemoMode');
    el.userManagementPanel = document.getElementById('userManagementPanel');
    el.userForm = document.getElementById('userForm');
    el.usrUsername = document.getElementById('usrUsername');
    el.usrPassword = document.getElementById('usrPassword');
    el.usrHoTen = document.getElementById('usrHoTen');
    el.usrBoPhan = document.getElementById('usrBoPhan');
    el.usrCong = document.getElementById('usrCong');
    el.usrTrangThai = document.getElementById('usrTrangThai');
    el.usersTableBody = document.getElementById('usersTableBody');

    // Register modal & QR
    el.registerModal = document.getElementById('registerModal');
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

    // Quick settings modal on login
    el.quickSettingsModal = document.getElementById('quickSettingsModal');
    el.quickInputApiUrl = document.getElementById('quickInputApiUrl');

    // Scanner modal
    el.scannerModal = document.getElementById('scannerModal');
    el.scannerStatusText = document.getElementById('scannerStatusText');
    el.scannerCameraSelectRow = document.getElementById('scannerCameraSelectRow');
    el.cameraSelect = document.getElementById('cameraSelect');

    el.loadingOverlay = document.getElementById('loadingOverlay');
    el.loadingMessage = document.getElementById('loadingMessage');
    el.toastContainer = document.getElementById('toastContainer');
  }

  document.addEventListener('DOMContentLoaded', function () {
    cacheElements();
    applyTheme(state.theme);
    setDefaultRegistrationDates();
    startClock();
    bindEvents();
    updateSyncStatusUI();

    el.chkLoginDemoMode.checked = state.demoMode;
    el.chkDemoMode.checked = state.demoMode;
    el.inputApiUrl.value = state.apiUrl || '';

    if (state.currentUser) {
      enterAuthenticatedShell();
    } else {
      showLoginScreen();
    }
  });

  function bindEvents() {
    // Theme toggles
    document.getElementById('btnLoginToggleTheme').addEventListener('click', toggleTheme);
    document.getElementById('btnToggleTheme').addEventListener('click', toggleTheme);

    // Login screen
    el.loginForm.addEventListener('submit', submitLogin);
    el.chkLoginDemoMode.addEventListener('change', function () {
      state.demoMode = el.chkLoginDemoMode.checked;
      el.chkDemoMode.checked = state.demoMode;
      localStorage.setItem(STORAGE_KEYS.DEMO_MODE, String(state.demoMode));
      updateSyncStatusUI();
    });
    document.querySelectorAll('[data-quick-login]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var parts = btn.getAttribute('data-quick-login').split('|');
        el.loginUsername.value = parts[0];
        el.loginPassword.value = parts[1];
        el.loginErrorBox.classList.add('hidden');
      });
    });

    // Quick settings on login
    document.getElementById('btnLoginOpenSettings').addEventListener('click', function () {
      el.quickInputApiUrl.value = state.apiUrl || '';
      el.quickSettingsModal.classList.remove('hidden');
    });
    document.getElementById('btnCloseQuickSettings').addEventListener('click', function () {
      el.quickSettingsModal.classList.add('hidden');
    });
    document.getElementById('quickSettingsBackdrop').addEventListener('click', function () {
      el.quickSettingsModal.classList.add('hidden');
    });
    document.getElementById('btnQuickTestConn').addEventListener('click', function () {
      testConnectionUrl(el.quickInputApiUrl.value.trim());
    });
    document.getElementById('btnQuickSaveConn').addEventListener('click', function () {
      var u = el.quickInputApiUrl.value.trim();
      state.apiUrl = u;
      localStorage.setItem(STORAGE_KEYS.API_URL, u);
      el.inputApiUrl.value = u;
      updateSyncStatusUI();
      el.quickSettingsModal.classList.add('hidden');
      showToast('Đã lưu URL Google Apps Script.', 'success');
    });

    // Topbar & Navigation
    document.getElementById('btnLogout').addEventListener('click', logoutUser);
    document.getElementById('btnRefreshAll').addEventListener('click', function () {
      loadSummary(true);
    });
    el.adminViewSwitch.addEventListener('change', function () {
      state.adminViewRole = el.adminViewSwitch.value;
      clearOperationPanel();
      applyDepartmentUI();
      renderDashboardLists();
    });

    document.querySelectorAll('[data-nav]').forEach(function (tabBtn) {
      tabBtn.addEventListener('click', function () {
        switchNavTab(tabBtn.getAttribute('data-nav'));
      });
    });
    document.getElementById('btnViewAllActive').addEventListener('click', function () {
      switchNavTab('active');
    });

    // Main Scan / Control
    document.getElementById('btnMainScanCam').addEventListener('click', openQrScanner);
    document.getElementById('btnMainLookup').addEventListener('click', function () {
      lookupVehicleForCurrentRole(el.mainCodeInput.value);
    });
    el.mainCodeInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        lookupVehicleForCurrentRole(el.mainCodeInput.value);
      }
    });
    el.liveLogFilter.addEventListener('change', renderLiveLogFeed);

    // Gate In Controls
    document.getElementById('btnOpQuickEdit').addEventListener('click', function () {
      el.opQuickEditBox.classList.toggle('hidden');
    });
    el.chkForceCheckIn.addEventListener('change', updateGateInConfirmState);
    el.btnOpGateInConfirm.addEventListener('click', submitGateInCheckIn);

    // Tally Controls
    el.opTallyForm.addEventListener('submit', submitTallyWeight);
    document.getElementById('btnTallyNextScan').addEventListener('click', function () {
      el.opTallySuccessBanner.classList.add('hidden');
      el.mainCodeInput.value = '';
      openQrScanner();
    });

    // Gate Out Controls
    el.btnOpGateOutConfirm.addEventListener('click', submitGateOutConfirm);

    // Active & Directory tabs
    document.getElementById('btnRefreshActiveTab').addEventListener('click', function () {
      loadSummary(true);
    });
    document.getElementById('btnSearchVehicles').addEventListener('click', searchVehiclesDirectory);
    el.vehicleSearchInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        searchVehiclesDirectory();
      }
    });

    // Register Modal & QR
    el.btnOpenRegisterModal.addEventListener('click', function () {
      el.qrResultCard.classList.add('hidden');
      el.registerModal.classList.remove('hidden');
    });
    document.getElementById('btnCloseRegisterModal').addEventListener('click', function () {
      el.registerModal.classList.add('hidden');
    });
    document.getElementById('registerBackdrop').addEventListener('click', function () {
      el.registerModal.classList.add('hidden');
    });
    el.registerForm.addEventListener('submit', submitRegistration);
    document.getElementById('btnDownloadQr').addEventListener('click', downloadQrPng);
    document.getElementById('btnPrintQr').addEventListener('click', printQrTicket);

    // Settings & Users tab
    document.getElementById('btnTestConnection').addEventListener('click', function () {
      testConnectionUrl(el.inputApiUrl.value.trim());
    });
    document.getElementById('btnInitSheets').addEventListener('click', initializeSheetsApi);
    document.getElementById('btnSaveSettings').addEventListener('click', saveMainSettings);
    document.getElementById('btnSeedDemoData').addEventListener('click', function () {
      DemoBackend.resetSeed();
      showToast('Đã nạp lại dữ liệu mẫu Demo.', 'success');
      loadSummary(false);
    });
    el.userForm.addEventListener('submit', submitSaveUser);

    // Scanner Modal
    document.getElementById('btnCloseScanner').addEventListener('click', closeQrScanner);
    document.getElementById('scannerBackdrop').addEventListener('click', closeQrScanner);
    el.cameraSelect.addEventListener('change', function () {
      restartScannerWithCamera(el.cameraSelect.value);
    });
  }

  // ==========================================================================
  // THEME & CLOCK
  // ==========================================================================
  function applyTheme(theme) {
    var t = theme === 'dark' ? 'dark' : 'light';
    state.theme = t;
    document.documentElement.setAttribute('data-theme', t);
    localStorage.setItem(STORAGE_KEYS.THEME, t);
    var icon = t === 'dark' ? '☀️' : '🌙';
    document.getElementById('btnLoginToggleTheme').textContent = icon;
    document.getElementById('btnToggleTheme').textContent = icon;
  }

  function toggleTheme() {
    applyTheme(state.theme === 'dark' ? 'light' : 'dark');
  }

  function startClock() {
    var weekdays = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];
    function tick() {
      var now = new Date();
      var hh = ('0' + now.getHours()).slice(-2);
      var mm = ('0' + now.getMinutes()).slice(-2);
      var ss = ('0' + now.getSeconds()).slice(-2);
      var dd = ('0' + now.getDate()).slice(-2);
      var mo = ('0' + (now.getMonth() + 1)).slice(-2);
      var yyyy = now.getFullYear();
      if (el.liveClockTime) el.liveClockTime.textContent = hh + ':' + mm + ':' + ss;
      if (el.liveClockDate) el.liveClockDate.textContent = weekdays[now.getDay()] + ', ' + dd + '/' + mo + '/' + yyyy;
    }
    tick();
    setInterval(tick, 1000);
  }

  // ==========================================================================
  // AUTHENTICATION (ĐĂNG NHẬP THEO BỘ PHẬN)
  // ==========================================================================
  function showLoginScreen() {
    el.appShell.classList.add('hidden');
    el.loginScreen.classList.remove('hidden');
    el.loginErrorBox.classList.add('hidden');
  }

  function submitLogin(e) {
    e.preventDefault();
    var username = el.loginUsername.value.trim();
    var password = el.loginPassword.value.trim();

    if (!username || !password) {
      showLoginError('Vui lòng nhập đầy đủ Tên đăng nhập và Mật khẩu.');
      return;
    }

    el.loginErrorBox.classList.add('hidden');
    el.btnLoginSubmit.disabled = true;
    showLoading('Đang xác thực tài khoản bộ phận...');

    apiPost('login', { username: username, password: password })
      .then(function (res) {
        if (!res.success || !res.user) {
          throw new Error(res.error || 'Đăng nhập thất bại.');
        }
        state.currentUser = res.user;
        localStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(res.user));
        el.loginPassword.value = '';
        enterAuthenticatedShell();
        showToast('Xin chào ' + res.user.HoTen + '!', 'success');
      })
      .catch(function (err) {
        showLoginError(err.message);
      })
      .finally(function () {
        el.btnLoginSubmit.disabled = false;
        hideLoading();
      });
  }

  function showLoginError(msg) {
    el.loginErrorBox.textContent = msg;
    el.loginErrorBox.classList.remove('hidden');
  }

  function logoutUser() {
    state.currentUser = null;
    localStorage.removeItem(STORAGE_KEYS.USER);
    clearOperationPanel();
    showLoginScreen();
  }

  function enterAuthenticatedShell() {
    var user = state.currentUser;
    if (!user) return;

    el.loginScreen.classList.add('hidden');
    el.appShell.classList.remove('hidden');

    var deptInfo = DEPT_META[user.BoPhan] || { label: user.BoPhan };
    el.headerDeptLabel.textContent = deptInfo.label + (user.CongLamViec ? ' • ' + user.CongLamViec : '');
    el.headerUserText.textContent = user.TenDangNhap + ' • Đăng xuất';

    // Phân quyền Admin vs Bộ phận
    el.adminViewSwitch.classList.toggle('hidden', !isAdmin());
    el.userManagementPanel.classList.toggle('hidden', !isAdmin());
    el.navTabSettings.classList.toggle('hidden', !isAdmin() && user.BoPhan !== 'GATE_IN');

    if (isAdmin()) {
      el.adminViewSwitch.value = state.adminViewRole;
      loadUsersList();
    }

    clearOperationPanel();
    applyDepartmentUI();
    switchNavTab('live');
    loadSummary(false);
  }

  function applyDepartmentUI() {
    var role = getEffectiveRole();
    var meta = DEPT_META[role] || DEPT_META.GATE_IN;

    el.scanPanelTitle.textContent = meta.panelTitle;
    el.scanPanelSubtitle.textContent = meta.panelSub;
    el.quickListTitle.textContent = meta.quickTitle;
    el.quickListSubtitle.textContent = meta.quickSub;

    // Nút "+ Đăng ký xe mới" chỉ hiện cho Bảo vệ Cổng Vào hoặc Admin
    var canRegister = (role === 'GATE_IN');
    el.btnOpenRegisterModal.classList.toggle('hidden', !canRegister);
  }

  function switchNavTab(tabName) {
    state.activeTab = tabName;
    document.querySelectorAll('[data-nav]').forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-nav') === tabName);
    });

    var map = {
      live: 'tabLive',
      active: 'tabActive',
      vehicles: 'tabVehicles',
      logs: 'tabLogs',
      stats: 'tabStats',
      settings: 'tabSettings'
    };

    Object.keys(map).forEach(function (key) {
      var section = document.getElementById(map[key]);
      if (section) section.classList.toggle('hidden', key !== tabName);
    });

    if (tabName === 'settings' && isAdmin()) {
      loadUsersList();
    }
  }

  // ==========================================================================
  // DATA SYNC, SUMMARY & DASHBOARD RENDERING
  // ==========================================================================
  function updateSyncStatusUI() {
    if (state.demoMode) {
      el.syncStatusPill.className = 'sync-pill sync-demo';
      el.syncStatusPill.querySelector('.dot').className = 'dot dot-blue';
      el.syncStatusText.textContent = 'Chế độ Demo';
    } else if (state.apiUrl) {
      el.syncStatusPill.className = 'sync-pill';
      el.syncStatusPill.querySelector('.dot').className = 'dot dot-green';
      el.syncStatusText.textContent = 'Đã đồng bộ';
    } else {
      el.syncStatusPill.className = 'sync-pill sync-warn';
      el.syncStatusPill.querySelector('.dot').className = 'dot dot-red';
      el.syncStatusText.textContent = 'Chưa có API';
    }
  }

  function loadSummary(showSpinner) {
    if (showSpinner) showLoading('Đang đồng bộ dữ liệu cổng cảng...');

    apiGet('getSummary')
      .then(function (res) {
        if (!res.success) throw new Error(res.error || 'Không tải được dữ liệu.');
        state.summary = {
          stats: res.stats || {},
          activeTrips: res.activeTrips || [],
          recentTrips: res.recentTrips || res.activeTrips || [],
          recentVehicles: res.recentVehicles || []
        };
        renderAllDashboardViews();
      })
      .catch(function (err) {
        if (showSpinner) showToast(err.message, 'error');
      })
      .finally(function () {
        if (showSpinner) hideLoading();
      });
  }

  function renderAllDashboardViews() {
    var s = state.summary.stats;
    var inside = (Number(s.inPort) || 0) + (Number(s.waitingExit) || 0);
    var pct = Math.min(100, Math.round((inside / 120) * 100));

    el.kpiTotalInside.textContent = inside;
    el.kpiCapacityPct.textContent = pct;
    el.kpiCapacityBar.style.width = pct + '%';
    el.kpiWaitingTally.textContent = s.inPort || 0;
    el.kpiWaitingExit.textContent = s.waitingExit || 0;
    el.kpiExitedToday.textContent = s.exitedToday || 0;
    el.kpiEnteredToday.textContent = s.enteredToday || 0;
    el.navActiveCount.textContent = state.summary.activeTrips.length;

    renderDashboardLists();
    renderLiveLogFeed();
    renderActiveTable();
    renderVehiclesTable(state.summary.recentVehicles);
    renderLogsTable();
    renderStatsDetail();
  }

  function renderDashboardLists() {
    var role = getEffectiveRole();
    var active = state.summary.activeTrips;
    var vehicles = state.summary.recentVehicles;

    // 1. Quick chips bên dưới thanh quét QR
    var chips = [];
    if (role === 'TALLY') {
      chips = active.filter(function (t) { return t.TrangThai === STATUS_TRIP.IN_PORT; }).slice(0, 4);
      el.quickSampleChips.innerHTML = chips.map(function (t) {
        return '<button type="button" class="chip-btn" data-pick-id="' + escapeHtml(t.ID_XE) + '">' +
          escapeHtml(t.ID_XE) + ' (' + escapeHtml(t.BienSoDauKeo) + ')</button>';
      }).join('') || '<span class="muted">Không có xe chờ Tally</span>';
    } else if (role === 'GATE_OUT') {
      chips = active.filter(function (t) { return t.TrangThai === STATUS_TRIP.WEIGHED; }).slice(0, 4);
      el.quickSampleChips.innerHTML = chips.map(function (t) {
        return '<button type="button" class="chip-btn" data-pick-id="' + escapeHtml(t.ID_XE) + '">' +
          escapeHtml(t.ID_XE) + ' (' + escapeHtml(t.TrongLuongHang) + ')</button>';
      }).join('') || '<span class="muted">Chưa có xe chờ ra</span>';
    } else {
      chips = vehicles.slice(0, 4);
      el.quickSampleChips.innerHTML = chips.map(function (v) {
        return '<button type="button" class="chip-btn" data-pick-id="' + escapeHtml(v.ID_XE) + '">' +
          escapeHtml(v.ID_XE) + ' (' + escapeHtml(v.BienSoDauKeo) + ')</button>';
      }).join('') || '<span class="muted">Chưa có xe đăng ký</span>';
    }

    el.quickSampleChips.querySelectorAll('[data-pick-id]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        lookupVehicleForCurrentRole(btn.getAttribute('data-pick-id'));
      });
    });

    // 2. Danh sách thao tác nhanh (giống "Cho ra nhanh")
    if (role === 'GATE_OUT') {
      var readyOut = active.filter(function (t) { return t.TrangThai === STATUS_TRIP.WEIGHED; });
      if (readyOut.length === 0) {
        el.quickActionList.innerHTML = '<p class="muted">Hiện chưa có xe nào đã cân Tally chờ ra cổng.</p>';
        return;
      }
      el.quickActionList.innerHTML = readyOut.slice(0, 6).map(function (t) {
        return (
          '<div class="quick-row">' +
            '<div class="quick-row-left">' +
              '<span class="avatar-circle av-green">RA</span>' +
              '<div>' +
                '<div class="quick-row-title">' + escapeHtml(t.BienSoDauKeo) + ' • ' + escapeHtml(t.TenTaiXe) + '</div>' +
                '<div class="quick-row-sub">' + escapeHtml(t.ID_XE) + ' • ' + escapeHtml(t.LoaiHang) + ' • Tally: <strong>' + escapeHtml(t.TrongLuongHang) + '</strong></div>' +
              '</div>' +
            '</div>' +
            '<div class="quick-row-right">' +
              '<button type="button" class="btn btn-outline btn-sm" data-quick-out="' + escapeHtml(t.ID_XE) + '" data-quick-trip="' + escapeHtml(t.MaChuyen) + '">Cho ra</button>' +
            '</div>' +
          '</div>'
        );
      }).join('');

      el.quickActionList.querySelectorAll('[data-quick-out]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          quickCheckOutFromList(btn.getAttribute('data-quick-out'), btn.getAttribute('data-quick-trip'));
        });
      });
    } else if (role === 'TALLY') {
      var waitTally = active.filter(function (t) { return t.TrangThai === STATUS_TRIP.IN_PORT; });
      if (waitTally.length === 0) {
        el.quickActionList.innerHTML = '<p class="muted">Hiện không có xe nào đang chờ Tally.</p>';
        return;
      }
      el.quickActionList.innerHTML = waitTally.slice(0, 6).map(function (t) {
        return (
          '<div class="quick-row">' +
            '<div class="quick-row-left">' +
              '<span class="avatar-circle av-amber">CÂN</span>' +
              '<div>' +
                '<div class="quick-row-title">' + escapeHtml(t.BienSoDauKeo) + ' • ' + escapeHtml(t.TenTaiXe) + '</div>' +
                '<div class="quick-row-sub">' + escapeHtml(t.ID_XE) + ' • ' + escapeHtml(t.LoaiHang) + ' • Vào lúc ' + escapeHtml(shortTime(t.ThoiGianVao)) + '</div>' +
              '</div>' +
            '</div>' +
            '<div class="quick-row-right">' +
              '<button type="button" class="btn btn-outline-primary btn-sm" data-pick-id="' + escapeHtml(t.ID_XE) + '">Nhập trọng lượng</button>' +
            '</div>' +
          '</div>'
        );
      }).join('');

      el.quickActionList.querySelectorAll('[data-pick-id]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          lookupVehicleForCurrentRole(btn.getAttribute('data-pick-id'));
        });
      });
    } else {
      if (vehicles.length === 0) {
        el.quickActionList.innerHTML = '<p class="muted">Chưa có hồ sơ xe nào. Bấm "+ Đăng ký xe mới" để tạo.</p>';
        return;
      }
      el.quickActionList.innerHTML = vehicles.slice(0, 6).map(function (v) {
        return (
          '<div class="quick-row">' +
            '<div class="quick-row-left">' +
              '<span class="avatar-circle">XE</span>' +
              '<div>' +
                '<div class="quick-row-title">' + escapeHtml(v.BienSoDauKeo) + ' • ' + escapeHtml(v.TenTaiXe) + '</div>' +
                '<div class="quick-row-sub">' + escapeHtml(v.ID_XE) + ' • ' + escapeHtml(v.LoaiHang) + ' • Hạn: ' + escapeHtml(v.NgayHetHan) + '</div>' +
              '</div>' +
            '</div>' +
            '<div class="quick-row-right">' +
              '<button type="button" class="btn btn-outline btn-sm" data-pick-id="' + escapeHtml(v.ID_XE) + '">Kiểm tra vào</button>' +
              '<button type="button" class="btn btn-outline-primary btn-sm" data-show-qr="' + escapeHtml(v.ID_XE) + '">QR</button>' +
            '</div>' +
          '</div>'
        );
      }).join('');

      el.quickActionList.querySelectorAll('[data-pick-id]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          lookupVehicleForCurrentRole(btn.getAttribute('data-pick-id'));
        });
      });
      el.quickActionList.querySelectorAll('[data-show-qr]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          openVehicleQrModal(btn.getAttribute('data-show-qr'));
        });
      });
    }
  }

  function renderLiveLogFeed() {
    var filter = el.liveLogFilter.value;
    var rows = state.summary.recentTrips || [];
    if (filter !== 'ALL') {
      rows = rows.filter(function (t) { return t.TrangThai === filter; });
    }

    if (rows.length === 0) {
      el.liveLogFeed.innerHTML = '<p class="muted">Chưa có sự kiện phù hợp bộ lọc.</p>';
      return;
    }

    el.liveLogFeed.innerHTML = rows.slice(0, 25).map(function (t) {
      var code = 'VÀO';
      var actionLabel = 'đã vào cảng';
      var timeStr = shortTime(t.ThoiGianVao);
      if (t.TrangThai === STATUS_TRIP.WEIGHED) {
        code = 'CÂN';
        actionLabel = 'đã cân Tally (' + t.TrongLuongHang + ')';
        timeStr = shortTime(t.ThoiGianTally || t.ThoiGianVao);
      } else if (t.TrangThai === STATUS_TRIP.EXITED) {
        code = 'RA';
        actionLabel = 'đã ra cổng' + (t.TrongLuongHang ? ' (' + t.TrongLuongHang + ')' : '');
        timeStr = shortTime(t.ThoiGianRa || t.ThoiGianVao);
      }

      return (
        '<div class="log-item">' +
          '<div class="log-item-left">' +
            '<span class="log-badge-box">' + code + '</span>' +
            '<div class="log-item-main">' +
              '<strong>' + escapeHtml(t.TenTaiXe) + ' <span style="font-weight:500;">' + escapeHtml(actionLabel) + '</span></strong>' +
              '<small>' + escapeHtml(t.ID_XE) + ' • ' + escapeHtml(t.BienSoDauKeo) + ' • ' + escapeHtml(t.LoaiHang) + '</small>' +
            '</div>' +
          '</div>' +
          '<span class="log-time">' + escapeHtml(timeStr) + '</span>' +
        '</div>'
      );
    }).join('');
  }

  function renderActiveTable() {
    var list = state.summary.activeTrips || [];
    var role = getEffectiveRole();

    if (list.length === 0) {
      el.activeTableBody.innerHTML = '<tr><td colspan="8" class="muted">Hiện không có xe nào trong cảng.</td></tr>';
      return;
    }

    el.activeTableBody.innerHTML = list.map(function (t) {
      var badge = t.TrangThai === STATUS_TRIP.WEIGHED
        ? '<span class="badge badge-success">ĐÃ CÂN CHỜ RA</span>'
        : '<span class="badge badge-warning">ĐANG TRONG CẢNG</span>';
      var actionLabel = role === 'TALLY' ? 'Cân Tally' : (role === 'GATE_OUT' ? 'Kiểm tra ra' : 'Xem');
      return (
        '<tr>' +
          '<td><strong>' + escapeHtml(t.ID_XE) + '</strong></td>' +
          '<td>' + escapeHtml(t.BienSoDauKeo) + (t.BienSoRomooc ? ' / ' + escapeHtml(t.BienSoRomooc) : '') + '</td>' +
          '<td>' + escapeHtml(t.TenTaiXe) + '</td>' +
          '<td>' + escapeHtml(t.LoaiHang) + '</td>' +
          '<td>' + escapeHtml(t.ThoiGianVao) + '</td>' +
          '<td><strong>' + escapeHtml(t.TrongLuongHang || '-') + '</strong></td>' +
          '<td>' + badge + '</td>' +
          '<td><button type="button" class="btn btn-outline-primary btn-sm" data-pick-tab-id="' + escapeHtml(t.ID_XE) + '">' + actionLabel + '</button></td>' +
        '</tr>'
      );
    }).join('');

    el.activeTableBody.querySelectorAll('[data-pick-tab-id]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        switchNavTab('live');
        lookupVehicleForCurrentRole(btn.getAttribute('data-pick-tab-id'));
      });
    });
  }

  function renderVehiclesTable(vehicles) {
    var list = vehicles || [];
    var canShowQr = (getEffectiveRole() === 'GATE_IN');
    if (list.length === 0) {
      el.vehiclesTableBody.innerHTML = '<tr><td colspan="8" class="muted">Chưa có dữ liệu xe.</td></tr>';
      return;
    }

    el.vehiclesTableBody.innerHTML = list.map(function (v) {
      var badge = v.TrangThaiHoso === 'Hợp lệ'
        ? '<span class="badge badge-success">Hợp lệ</span>'
        : '<span class="badge badge-danger">' + escapeHtml(v.TrangThaiHoso) + '</span>';
      return (
        '<tr>' +
          '<td><strong>' + escapeHtml(v.ID_XE) + '</strong></td>' +
          '<td>' + escapeHtml(v.BienSoDauKeo) + (v.BienSoRomooc ? ' / ' + escapeHtml(v.BienSoRomooc) : '') + '</td>' +
          '<td>' + escapeHtml(v.TenTaiXe) + '<br/><small class="muted">' + escapeHtml(v.SoGPLX) + '</small></td>' +
          '<td>' + escapeHtml(v.TenDoanXe || '-') + '</td>' +
          '<td>' + escapeHtml(v.LoaiHang) + '</td>' +
          '<td>' + escapeHtml(v.NgayHetHan) + '</td>' +
          '<td>' + badge + '</td>' +
          '<td>' +
            (canShowQr
              ? '<button type="button" class="btn btn-outline-primary btn-sm" data-dir-qr="' + escapeHtml(v.ID_XE) + '">Mã QR</button>'
              : '<button type="button" class="btn btn-outline btn-sm" data-dir-pick="' + escapeHtml(v.ID_XE) + '">Tra cứu</button>') +
          '</td>' +
        '</tr>'
      );
    }).join('');

    el.vehiclesTableBody.querySelectorAll('[data-dir-qr]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        openVehicleQrModal(btn.getAttribute('data-dir-qr'));
      });
    });
    el.vehiclesTableBody.querySelectorAll('[data-dir-pick]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        switchNavTab('live');
        lookupVehicleForCurrentRole(btn.getAttribute('data-dir-pick'));
      });
    });
  }

  function renderLogsTable() {
    var list = state.summary.recentTrips || [];
    if (list.length === 0) {
      el.logsTableBody.innerHTML = '<tr><td colspan="10" class="muted">Chưa có nhật ký chuyến nào.</td></tr>';
      return;
    }

    el.logsTableBody.innerHTML = list.map(function (t) {
      var badgeClass = t.TrangThai === STATUS_TRIP.EXITED ? 'badge-info' : (t.TrangThai === STATUS_TRIP.WEIGHED ? 'badge-success' : 'badge-warning');
      return (
        '<tr>' +
          '<td>' + escapeHtml(t.MaChuyen) + '</td>' +
          '<td><strong>' + escapeHtml(t.ID_XE) + '</strong></td>' +
          '<td>' + escapeHtml(t.BienSoDauKeo) + '</td>' +
          '<td>' + escapeHtml(t.TenTaiXe) + '</td>' +
          '<td>' + escapeHtml(t.LoaiHang) + '</td>' +
          '<td>' + escapeHtml(t.ThoiGianVao) + '</td>' +
          '<td>' + escapeHtml(t.ThoiGianTally || '-') + '</td>' +
          '<td><strong>' + escapeHtml(t.TrongLuongHang || '-') + '</strong></td>' +
          '<td>' + escapeHtml(t.ThoiGianRa || '-') + '</td>' +
          '<td><span class="badge ' + badgeClass + '">' + escapeHtml(t.TrangThai) + '</span></td>' +
        '</tr>'
      );
    }).join('');
  }

  function renderStatsDetail() {
    var s = state.summary.stats;
    el.statsDetailGrid.innerHTML = [
      ['Tổng xe đã đăng ký', s.totalVehicles || 0, 'Hồ sơ trong DANH_SACH_XE'],
      ['Đang chờ Tally', s.inPort || 0, 'Trạng thái DANG_TRONG_CANG'],
      ['Đã cân chờ ra', s.waitingExit || 0, 'Trạng thái DA_CAN_CHO_RA'],
      ['Tổng lượt vào hôm nay', s.enteredToday || 0, 'Ghi nhận trong ngày'],
      ['Tổng lượt ra hôm nay', s.exitedToday || 0, 'Trạng thái DA_RA_CONG']
    ].map(function (item) {
      return '<div class="kpi-card"><div class="kpi-label">' + item[0] + '</div><div class="kpi-num" style="margin:6px 0;">' + item[1] + '</div><div class="kpi-sub">' + item[2] + '</div></div>';
    }).join('');
  }

  // ==========================================================================
  // VEHICLE LOOKUP & DEPARTMENT WORKFLOWS
  // ==========================================================================
  function clearOperationPanel() {
    state.opContext = null;
    el.operationResultArea.classList.add('hidden');
    el.opTallySuccessBanner.classList.add('hidden');
    el.opGateInControls.classList.add('hidden');
    el.opTallyControls.classList.add('hidden');
    el.opGateOutControls.classList.add('hidden');
    el.opTallyHighlight.classList.add('hidden');
    el.opQuickEditBox.classList.add('hidden');
  }

  function lookupVehicleForCurrentRole(rawId) {
    var idXe = normalizeCode(rawId);
    if (!idXe) {
      showToast('Vui lòng quét QR hoặc nhập mã ID_XE.', 'warning');
      return;
    }

    el.mainCodeInput.value = idXe;
    clearOperationPanel();
    showLoading('Đang kiểm tra thông tin xe ' + idXe + '...');

    apiGet('getVehicle', { idXe: idXe })
      .then(function (res) {
        if (!res.success) {
          throw new Error(res.error || 'Không tìm thấy xe ' + idXe);
        }
        state.opContext = res;
        renderOperationForRole(res);
      })
      .catch(function (err) {
        showToast(err.message, 'error');
      })
      .finally(hideLoading);
  }

  function renderOperationForRole(res) {
    var role = getEffectiveRole();
    var v = res.vehicle;
    var trip = res.activeTrip;

    el.operationResultArea.classList.remove('hidden');

    if (role === 'GATE_IN') {
      el.opGateInControls.classList.remove('hidden');
      el.chkForceCheckIn.checked = false;
      el.qeSyncProfile.checked = false;
      el.qeBienSoDauKeo.value = v.BienSoDauKeo || '';
      el.qeBienSoRomooc.value = v.BienSoRomooc || '';
      el.qeTenTaiXe.value = v.TenTaiXe || '';
      el.qeLoaiHang.value = v.LoaiHang || '';

      el.opVehicleGrid.innerHTML = buildInfoGrid([
        ['ID_XE', v.ID_XE],
        ['Hồ sơ / Hạn', v.TrangThaiHoso + ' (' + v.NgayHetHan + ')'],
        ['Đầu kéo / Rơ-moóc', v.BienSoDauKeo + (v.BienSoRomooc ? ' / ' + v.BienSoRomooc : '')],
        ['Tài xế / GPLX', v.TenTaiXe + ' (' + v.SoGPLX + ')'],
        ['Đoàn xe', v.TenDoanXe || '-'],
        ['Loại hàng', v.LoaiHang]
      ]);

      el.opGateInForceBox.classList.add('hidden');
      if (res.isLocked) {
        setAlertBox(el.opAlertBox, 'danger', '⛔ HỒ SƠ XE ĐANG BỊ KHÓA! Không cho phép vào cảng.');
      } else if (res.isExpired) {
        setAlertBox(el.opAlertBox, 'danger', '⛔ HẾT HẠN VÀO CẢNG (Hạn: ' + v.NgayHetHan + ')! Chặn check-in.');
      } else if (trip) {
        setAlertBox(el.opAlertBox, 'warning', '⚠️ CẢNH BÁO: Xe đang có chuyến CHƯA CHECK-OUT (' + trip.MaChuyen + ' • ' + trip.TrangThai + '). Bảo vệ vui lòng kiểm tra!');
        el.opGateInForceBox.classList.remove('hidden');
      } else {
        setAlertBox(el.opAlertBox, 'success', '✅ HỒ SƠ HỢP LỆ - Sẵn sàng cho xe vào cảng.');
      }
      updateGateInConfirmState();
    } else if (role === 'TALLY') {
      el.opVehicleGrid.innerHTML = buildInfoGrid([
        ['ID_XE', v.ID_XE],
        ['Đầu kéo / Rơ-moóc', (trip ? trip.BienSoDauKeo : v.BienSoDauKeo) + (v.BienSoRomooc ? ' / ' + v.BienSoRomooc : '')],
        ['Tài xế', trip ? trip.TenTaiXe : v.TenTaiXe],
        ['Giờ vào cổng', trip ? trip.ThoiGianVao : '-']
      ]);

      if (!trip) {
        setAlertBox(el.opAlertBox, 'danger', '⛔ Xe chưa check-in vào cảng (không có chuyến DANG_TRONG_CANG).');
        return;
      }
      if (trip.TrangThai === STATUS_TRIP.WEIGHED) {
        setAlertBox(el.opAlertBox, 'warning', '⚠️ Chuyến này đã được Tally cập nhật trước đó: ' + trip.TrongLuongHang + ' lúc ' + trip.ThoiGianTally + '.');
        return;
      }

      setAlertBox(el.opAlertBox, 'success', '✅ Tìm thấy chuyến đang chờ Tally (' + trip.MaChuyen + '). Nhập trọng lượng hàng bên dưới.');
      el.opTallyControls.classList.remove('hidden');
      el.btnOpTallySubmit.disabled = false;
      el.opTallyWeightValue.value = '';
      el.opTallyCargoEdit.value = trip.LoaiHang || v.LoaiHang || '';
      el.opTallyNotes.value = '';
      el.opTallyWeightValue.focus();
    } else if (role === 'GATE_OUT') {
      el.opGateOutControls.classList.remove('hidden');
      if (!trip) {
        setAlertBox(el.opAlertBox, 'warning', '⚠️ Xe ' + v.ID_XE + ' hiện không có chuyến nào đang trong cảng.');
        el.opVehicleGrid.innerHTML = buildInfoGrid([
          ['ID_XE', v.ID_XE],
          ['Biển số đầu kéo', v.BienSoDauKeo],
          ['Tài xế', v.TenTaiXe],
          ['Chuyến gần nhất', res.latestTrip ? res.latestTrip.TrangThai : 'Chưa có']
        ]);
        el.btnOpGateOutConfirm.disabled = true;
        return;
      }

      el.opVehicleGrid.innerHTML = buildInfoGrid([
        ['Mã chuyến', trip.MaChuyen],
        ['ID_XE', trip.ID_XE],
        ['Đầu kéo / Rơ-moóc', trip.BienSoDauKeo + (trip.BienSoRomooc ? ' / ' + trip.BienSoRomooc : '')],
        ['Tài xế', trip.TenTaiXe],
        ['Loại hàng', trip.LoaiHang],
        ['Giờ vào cổng', trip.ThoiGianVao]
      ]);

      if (trip.TrangThai === STATUS_TRIP.IN_PORT) {
        setAlertBox(el.opAlertBox, 'danger', '⛔ CHƯA XÁC NHẬN TRỌNG LƯỢNG TALLY! Xe chưa được Tally cân hàng, chặn ra cổng.');
        el.btnOpGateOutConfirm.disabled = true;
      } else if (trip.TrangThai === STATUS_TRIP.WEIGHED) {
        setAlertBox(el.opAlertBox, 'success', '✅ ĐÃ CÓ XÁC NHẬN TALLY - Đối chiếu trọng lượng bên dưới và cho xe ra.');
        el.opTallyHighlight.classList.remove('hidden');
        el.opWeightDisplay.textContent = trip.TrongLuongHang || '-';
        el.opTallyMeta.textContent = 'Thời gian Tally: ' + (trip.ThoiGianTally || '-') + (trip.GhiChuTally ? ' • ' + trip.GhiChuTally : '');
        el.btnOpGateOutConfirm.disabled = false;
      }
    }
  }

  function updateGateInConfirmState() {
    var ctx = state.opContext;
    if (!ctx || ctx.isLocked || ctx.isExpired) {
      el.btnOpGateInConfirm.disabled = true;
      return;
    }
    el.btnOpGateInConfirm.disabled = Boolean(ctx.activeTrip && !el.chkForceCheckIn.checked);
  }

  function submitGateInCheckIn() {
    var ctx = state.opContext;
    if (!ctx || !ctx.vehicle) return;

    el.btnOpGateInConfirm.disabled = true;
    showLoading('Đang ghi nhận xe vào cảng...');

    apiPost('checkInVehicle', {
      idXe: ctx.vehicle.ID_XE,
      forceCheckIn: Boolean(ctx.activeTrip && el.chkForceCheckIn.checked),
      syncProfile: el.qeSyncProfile.checked,
      overrides: {
        BienSoDauKeo: el.qeBienSoDauKeo.value.trim().toUpperCase(),
        BienSoRomooc: el.qeBienSoRomooc.value.trim().toUpperCase(),
        TenTaiXe: el.qeTenTaiXe.value.trim(),
        LoaiHang: el.qeLoaiHang.value.trim()
      }
    })
      .then(function (res) {
        if (!res.success) throw new Error(res.error || 'Check-in thất bại.');
        showToast('✅ Đã cho xe ' + ctx.vehicle.ID_XE + ' vào cảng!', 'success');
        clearOperationPanel();
        el.mainCodeInput.value = '';
        loadSummary(false);
      })
      .catch(function (err) {
        showToast(err.message, 'error');
        updateGateInConfirmState();
      })
      .finally(hideLoading);
  }

  function submitTallyWeight(e) {
    e.preventDefault();
    var ctx = state.opContext;
    if (!ctx || !ctx.activeTrip) return;

    var rawWeight = el.opTallyWeightValue.value.trim().replace(',', '.');
    if (!rawWeight || isNaN(Number(rawWeight)) || Number(rawWeight) <= 0) {
      showToast('Vui lòng nhập trọng lượng hợp lệ (> 0).', 'warning');
      el.opTallyWeightValue.focus();
      return;
    }

    var formattedWeight = rawWeight + ' ' + el.opTallyWeightUnit.value;
    el.btnOpTallySubmit.disabled = true;
    showLoading('Đang gửi trọng lượng Tally...');

    apiPost('updateTally', {
      idXe: ctx.vehicle.ID_XE,
      maChuyen: ctx.activeTrip.MaChuyen,
      trongLuongHang: formattedWeight,
      loaiHang: el.opTallyCargoEdit.value.trim(),
      ghiChuTally: el.opTallyNotes.value.trim()
    })
      .then(function (res) {
        if (!res.success) throw new Error(res.error || 'Lưu Tally thất bại.');
        clearOperationPanel();
        el.opTallySuccessBanner.classList.remove('hidden');
        el.opTallySuccessDetail.textContent =
          'Xe ' + res.trip.ID_XE + ' (' + res.trip.BienSoDauKeo + ') • Trọng lượng: ' + res.trip.TrongLuongHang + ' • Lúc ' + res.trip.ThoiGianTally;
        el.mainCodeInput.value = '';
        showToast('Đã lưu Tally thành công!', 'success');
        loadSummary(false);
      })
      .catch(function (err) {
        showToast(err.message, 'error');
        el.btnOpTallySubmit.disabled = false;
      })
      .finally(hideLoading);
  }

  function submitGateOutConfirm() {
    var ctx = state.opContext;
    if (!ctx || !ctx.activeTrip) return;
    quickCheckOutFromList(ctx.vehicle.ID_XE, ctx.activeTrip.MaChuyen);
  }

  function quickCheckOutFromList(idXe, maChuyen) {
    el.btnOpGateOutConfirm.disabled = true;
    showLoading('Đang xác nhận xe ' + idXe + ' ra cổng...');

    apiPost('checkOutVehicle', { idXe: idXe, maChuyen: maChuyen })
      .then(function (res) {
        if (!res.success) throw new Error(res.error || 'Check-out thất bại.');
        showToast('🚧 Xe ' + res.trip.ID_XE + ' đã ra cổng lúc ' + res.trip.ThoiGianRa, 'success');
        clearOperationPanel();
        el.mainCodeInput.value = '';
        loadSummary(false);
      })
      .catch(function (err) {
        showToast(err.message, 'error');
        el.btnOpGateOutConfirm.disabled = false;
      })
      .finally(hideLoading);
  }

  // ==========================================================================
  // REGISTRATION & QR TICKET (CỔNG VÀO / ADMIN)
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
    showLoading('Đang lưu hồ sơ xe và tạo mã QR...');

    apiPost('registerVehicle', { data: payload })
      .then(function (res) {
        if (!res.success) throw new Error(res.error || 'Đăng ký thất bại.');
        renderQrTicket(res.vehicle);
        el.registerForm.reset();
        setDefaultRegistrationDates();
        showToast('Đã cấp mã QR: ' + res.vehicle.ID_XE, 'success');
        loadSummary(false);
      })
      .catch(function (err) {
        showToast(err.message, 'error');
      })
      .finally(function () {
        el.btnRegisterSubmit.disabled = false;
        hideLoading();
      });
  }

  function openVehicleQrModal(idXe) {
    var v = (state.summary.recentVehicles || []).find(function (item) { return item.ID_XE === idXe; });
    if (!v) {
      showToast('Không tìm thấy thông tin xe trong danh bạ.', 'warning');
      return;
    }
    el.registerModal.classList.remove('hidden');
    renderQrTicket(v);
  }

  function renderQrTicket(vehicle) {
    state.lastRegisteredVehicle = vehicle;
    el.qrResultCard.classList.remove('hidden');
    el.qrDisplayId.textContent = vehicle.ID_XE;
    el.qrDisplayTractor.textContent = vehicle.BienSoDauKeo || '-';
    el.qrDisplayTrailer.textContent = vehicle.BienSoRomooc || '-';
    el.qrDisplayDriver.textContent = vehicle.TenTaiXe || '-';
    el.qrDisplayCargo.textContent = vehicle.LoaiHang || '-';
    el.qrDisplayExpiry.textContent = vehicle.NgayHetHan || '-';

    el.qrCodeBox.innerHTML = '';
    if (typeof QRCode !== 'undefined') {
      new QRCode(el.qrCodeBox, {
        text: vehicle.ID_XE,
        width: 170,
        height: 170,
        colorDark: '#000000',
        colorLight: '#ffffff',
        correctLevel: QRCode.CorrectLevel.H
      });
    } else {
      el.qrCodeBox.textContent = vehicle.ID_XE;
    }
  }

  function downloadQrPng() {
    var v = state.lastRegisteredVehicle;
    if (!v) return;
    var src = el.qrCodeBox.querySelector('canvas') || el.qrCodeBox.querySelector('img');
    if (!src) return;

    var c = document.createElement('canvas');
    c.width = 560;
    c.height = 700;
    var ctx = c.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.strokeStyle = '#1d4ed8';
    ctx.lineWidth = 6;
    ctx.strokeRect(12, 12, c.width - 24, c.height - 24);
    ctx.fillStyle = '#1d4ed8';
    ctx.fillRect(12, 12, c.width - 24, 72);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 22px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('CẢNG THÉP PHÚ MỸ • PHIẾU QR XE', c.width / 2, 56);
    ctx.drawImage(src, (c.width - 300) / 2, 108, 300, 300);
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 34px Arial, sans-serif';
    ctx.fillText(v.ID_XE, c.width / 2, 452);
    ctx.textAlign = 'left';
    ctx.font = 'bold 21px Arial, sans-serif';
    ctx.fillText('Đầu kéo: ' + (v.BienSoDauKeo || '-'), 48, 502);
    ctx.fillText('Rơ-moóc: ' + (v.BienSoRomooc || '-'), 48, 536);
    ctx.fillText('Tài xế: ' + (v.TenTaiXe || '-'), 48, 570);
    ctx.fillText('Loại hàng: ' + (v.LoaiHang || '-'), 48, 604);
    ctx.fillStyle = '#dc2626';
    ctx.fillText('Hạn vào cảng: ' + (v.NgayHetHan || '-'), 48, 638);

    var a = document.createElement('a');
    a.download = 'QR-' + v.ID_XE + '.png';
    a.href = c.toDataURL('image/png');
    a.click();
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

    var target = document.getElementById('printQrTarget');
    target.innerHTML = '';
    if (typeof QRCode !== 'undefined') {
      new QRCode(target, { text: v.ID_XE, width: 170, height: 170, colorDark: '#000000', colorLight: '#ffffff', correctLevel: QRCode.CorrectLevel.H });
    }
    setTimeout(function () { window.print(); }, 150);
  }

  // ==========================================================================
  // DIRECTORY SEARCH, SETTINGS & USER MANAGEMENT (ADMIN)
  // ==========================================================================
  function searchVehiclesDirectory() {
    var kw = el.vehicleSearchInput.value.trim();
    showLoading('Đang tìm kiếm xe...');
    apiGet('searchVehicles', { keyword: kw })
      .then(function (res) {
        if (!res.success) throw new Error(res.error || 'Lỗi tìm kiếm.');
        renderVehiclesTable(res.vehicles || []);
      })
      .catch(function (err) {
        showToast(err.message, 'error');
      })
      .finally(hideLoading);
  }

  function loadUsersList() {
    apiGet('listUsers')
      .then(function (res) {
        if (!res.success) return;
        var users = res.users || [];
        el.usersTableBody.innerHTML = users.map(function (u) {
          var meta = DEPT_META[u.BoPhan] || { label: u.BoPhan };
          return (
            '<tr>' +
              '<td><strong>' + escapeHtml(u.TenDangNhap) + '</strong></td>' +
              '<td>' + escapeHtml(u.HoTen) + '</td>' +
              '<td><span class="badge badge-info">' + escapeHtml(meta.label) + '</span></td>' +
              '<td>' + escapeHtml(u.CongLamViec || '-') + '</td>' +
              '<td>' + escapeHtml(u.TrangThai) + '</td>' +
            '</tr>'
          );
        }).join('');
      })
      .catch(function () {});
  }

  function submitSaveUser(e) {
    e.preventDefault();
    var userPayload = {
      TenDangNhap: el.usrUsername.value.trim().toLowerCase(),
      MatKhau: el.usrPassword.value.trim(),
      HoTen: el.usrHoTen.value.trim(),
      BoPhan: el.usrBoPhan.value,
      CongLamViec: el.usrCong.value.trim(),
      TrangThai: el.usrTrangThai.value
    };
    showLoading('Đang lưu tài khoản...');
    apiPost('saveUser', { user: userPayload })
      .then(function (res) {
        if (!res.success) throw new Error(res.error || 'Lưu tài khoản thất bại.');
        showToast(res.message || 'Đã lưu tài khoản.', 'success');
        el.userForm.reset();
        loadUsersList();
      })
      .catch(function (err) {
        showToast(err.message, 'error');
      })
      .finally(hideLoading);
  }

  function saveMainSettings() {
    var url = el.inputApiUrl.value.trim();
    var demo = el.chkDemoMode.checked;
    if (!demo && !url) {
      showToast('Vui lòng nhập URL hoặc bật chế độ Demo.', 'warning');
      return;
    }
    state.apiUrl = url;
    state.demoMode = demo;
    el.chkLoginDemoMode.checked = demo;
    localStorage.setItem(STORAGE_KEYS.API_URL, url);
    localStorage.setItem(STORAGE_KEYS.DEMO_MODE, String(demo));
    updateSyncStatusUI();
    showToast('Đã lưu cài đặt hệ thống.', 'success');
    loadSummary(true);
  }

  function testConnectionUrl(url) {
    if (!url) {
      showToast('Hãy nhập URL Google Apps Script trước.', 'warning');
      return;
    }
    showLoading('Đang kiểm tra kết nối...');
    fetchWithTimeout(url + (url.indexOf('?') === -1 ? '?' : '&') + 'action=ping', { method: 'GET', redirect: 'follow' })
      .then(function (res) {
        if (res.success) showToast(res.message || 'Kết nối thành công!', 'success');
        else showToast(res.error || 'Kết nối thất bại.', 'error');
      })
      .catch(function (err) {
        showToast('Lỗi kết nối: ' + err.message, 'error');
      })
      .finally(hideLoading);
  }

  function initializeSheetsApi() {
    var url = el.inputApiUrl.value.trim() || state.apiUrl;
    if (!url) return;
    showLoading('Đang khởi tạo 3 sheet chuẩn...');
    fetchWithTimeout(url + (url.indexOf('?') === -1 ? '?' : '&') + 'action=setup', { method: 'GET', redirect: 'follow' })
      .then(function (res) {
        if (res.success) showToast(res.message, 'success');
        else showToast(res.error || 'Khởi tạo thất bại.', 'error');
      })
      .catch(function (err) {
        showToast(err.message, 'error');
      })
      .finally(hideLoading);
  }

  // ==========================================================================
  // CAMERA QR SCANNER (HTML5-QRCODE)
  // ==========================================================================
  function openQrScanner() {
    if (typeof Html5Qrcode === 'undefined') {
      showToast('Thư viện camera chưa sẵn sàng. Hãy nhập ID_XE thủ công.', 'error');
      return;
    }

    state.scanner.isHandling = false;
    el.scannerModal.classList.remove('hidden');
    el.scannerStatusText.textContent = 'Đang khởi động camera...';
    el.scannerCameraSelectRow.classList.add('hidden');

    if (!state.scanner.instance) {
      state.scanner.instance = new Html5Qrcode('qrReader');
    }

    Html5Qrcode.getCameras()
      .then(function (devices) {
        if (!devices || devices.length === 0) throw new Error('Không tìm thấy camera.');
        el.cameraSelect.innerHTML = devices.map(function (d, idx) {
          return '<option value="' + escapeHtml(d.id) + '">' + escapeHtml(d.label || ('Camera ' + (idx + 1))) + '</option>';
        }).join('');

        var preferred = devices[devices.length - 1];
        for (var i = 0; i < devices.length; i++) {
          var lbl = (devices[i].label || '').toLowerCase();
          if (lbl.indexOf('back') !== -1 || lbl.indexOf('rear') !== -1 || lbl.indexOf('environment') !== -1) {
            preferred = devices[i];
            break;
          }
        }
        el.cameraSelect.value = preferred.id;
        if (devices.length > 1) el.scannerCameraSelectRow.classList.remove('hidden');
        return startScannerStream(preferred.id);
      })
      .catch(function () {
        startScannerStream({ facingMode: 'environment' }).catch(function (err) {
          el.scannerStatusText.textContent = 'Không mở được camera: ' + err.message;
        });
      });
  }

  function startScannerStream(cam) {
    return state.scanner.instance.start(
      cam,
      { fps: 12, qrbox: { width: 240, height: 240 }, aspectRatio: 1.0 },
      onQrScanSuccess,
      function () {}
    ).then(function () {
      el.scannerStatusText.textContent = 'Đưa mã QR vào khung vuông để quét...';
    });
  }

  function restartScannerWithCamera(camId) {
    stopScannerStream().then(function () {
      return startScannerStream(camId);
    });
  }

  function stopScannerStream() {
    if (!state.scanner.instance) return Promise.resolve();
    try {
      if (state.scanner.instance.isScanning) return state.scanner.instance.stop().catch(function () {});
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
    stopScannerStream().finally(function () {
      el.scannerModal.classList.add('hidden');
      switchNavTab('live');
      lookupVehicleForCurrentRole(code);
    });
  }

  // ==========================================================================
  // HTTP & HELPERS
  // ==========================================================================
  function apiGet(action, params) {
    if (state.demoMode) return DemoBackend.handleGet(action, params || {});
    if (!state.apiUrl) return Promise.reject(new Error('Chưa cấu hình URL Google Apps Script.'));
    var query = new URLSearchParams(Object.assign({ action: action }, params || {}));
    return fetchWithTimeout(state.apiUrl + (state.apiUrl.indexOf('?') === -1 ? '?' : '&') + query.toString(), { method: 'GET', redirect: 'follow' });
  }

  function apiPost(action, bodyObj) {
    if (state.demoMode) return DemoBackend.handlePost(action, bodyObj || {});
    if (!state.apiUrl) return Promise.reject(new Error('Chưa cấu hình URL Google Apps Script.'));
    return fetchWithTimeout(state.apiUrl, {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(Object.assign({ action: action }, bodyObj || {}))
    });
  }

  function fetchWithTimeout(url, options) {
    var controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(); }, 25000);
    return fetch(url, Object.assign({}, options, { signal: controller.signal }))
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .catch(function (err) {
        if (err.name === 'AbortError') throw new Error('Mạng quá chậm (timeout 25s). Vui lòng thử lại.');
        throw err;
      })
      .finally(function () { clearTimeout(timer); });
  }

  function buildInfoGrid(pairs) {
    return pairs.map(function (p) {
      return '<div class="info-item"><span>' + escapeHtml(p[0]) + '</span><strong>' + escapeHtml(p[1] || '-') + '</strong></div>';
    }).join('');
  }

  function setAlertBox(box, type, msg) {
    box.className = 'alert alert-' + type;
    box.textContent = msg;
    box.classList.remove('hidden');
  }

  function showLoading(msg) {
    el.loadingMessage.textContent = msg || 'Đang xử lý...';
    el.loadingOverlay.classList.remove('hidden');
  }

  function hideLoading() {
    el.loadingOverlay.classList.add('hidden');
  }

  function showToast(msg, type) {
    var toast = document.createElement('div');
    toast.className = 'toast toast-' + (type || 'info');
    toast.textContent = msg;
    el.toastContainer.appendChild(toast);
    setTimeout(function () { toast.remove(); }, 4200);
  }

  function normalizeCode(v) {
    return String(v || '').trim().toUpperCase();
  }

  function shortTime(dt) {
    var s = String(dt || '');
    var m = s.match(/(\d{2}:\d{2})/);
    return m ? m[1] : s;
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function getLocalDateIso() { return formatDateIso(new Date()); }
  function formatDateIso(d) {
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }
  function formatDateTimeLocal(d) {
    return formatDateIso(d) + ' ' + ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2) + ':' + ('0' + d.getSeconds()).slice(-2);
  }

  // ==========================================================================
  // DEMO BACKEND (HỖ TRỢ ĐĂNG NHẬP BỘ PHẬN NGOẠI TUYẾN)
  // ==========================================================================
  var DemoBackend = {
    getDb: function () {
      var raw = localStorage.getItem(STORAGE_KEYS.DEMO_DB);
      if (raw) { try { return JSON.parse(raw); } catch (e) {} }
      return this.resetSeed();
    },
    saveDb: function (db) {
      localStorage.setItem(STORAGE_KEYS.DEMO_DB, JSON.stringify(db));
    },
    resetSeed: function () {
      var today = getLocalDateIso();
      var nextMonth = new Date(); nextMonth.setDate(nextMonth.getDate() + 30);
      var expDate = new Date(); expDate.setDate(expDate.getDate() - 3);

      var db = {
        users: [
          { TenDangNhap: 'congvao', MatKhau: '123456', HoTen: 'Nguyễn Văn A (Cổng Vào)', BoPhan: 'GATE_IN', CongLamViec: 'Cổng Chính Phú Mỹ', TrangThai: 'Hoạt động' },
          { TenDangNhap: 'tally', MatKhau: '123456', HoTen: 'Trần Minh B (Tally)', BoPhan: 'TALLY', CongLamViec: 'Cầu Cảng Số 1', TrangThai: 'Hoạt động' },
          { TenDangNhap: 'congra', MatKhau: '123456', HoTen: 'Lê Quốc C (Cổng Ra)', BoPhan: 'GATE_OUT', CongLamViec: 'Cổng Ra Phú Mỹ', TrangThai: 'Hoạt động' },
          { TenDangNhap: 'admin', MatKhau: 'admin123', HoTen: 'Quản Trị Cảng', BoPhan: 'ADMIN', CongLamViec: 'Phòng Điều Hành', TrangThai: 'Hoạt động' }
        ],
        vehicles: [
          { ID_XE: 'XE-2026-0001', BienSoDauKeo: '51C-926.47', BienSoRomooc: '51R-402.97', TenTaiXe: 'Lê Việt Huy', SoGPLX: '750120005604', TenPhuXe: 'Đinh Duy Khánh', CCCDPhuXe: '460141001924', TenDoanXe: 'Thép Phú Mỹ', LoaiHang: 'Sắt gân', NgayVao: today, NgayHetHan: formatDateIso(nextMonth), TrangThaiHoso: 'Hợp lệ' },
          { ID_XE: 'XE-2026-0002', BienSoDauKeo: '50H-062.27', BienSoRomooc: '50R-112.34', TenTaiXe: 'Lưu Hữu Văn', SoGPLX: '010189009988', TenPhuXe: '', CCCDPhuXe: '', TenDoanXe: 'Vận tải Miền Nam', LoaiHang: 'Thép cuộn', NgayVao: today, NgayHetHan: formatDateIso(nextMonth), TrangThaiHoso: 'Hợp lệ' },
          { ID_XE: 'XE-2026-0003', BienSoDauKeo: '51D-118.28', BienSoRomooc: '51R-009.88', TenTaiXe: 'Nguyễn Duy Khánh', SoGPLX: '220190003344', TenPhuXe: '', CCCDPhuXe: '', TenDoanXe: 'Phú Mỹ Trans', LoaiHang: 'Phôi thép', NgayVao: formatDateIso(expDate), NgayHetHan: formatDateIso(expDate), TrangThaiHoso: 'Hết hạn' }
        ],
        trips: [
          { MaChuyen: 'CH-DEMO-001', ID_XE: 'XE-2026-0001', BienSoDauKeo: '51C-926.47', BienSoRomooc: '51R-402.97', TenTaiXe: 'Lê Việt Huy', LoaiHang: 'Sắt gân', ThoiGianVao: today + ' 08:15:00', ThoiGianTally: '', TrongLuongHang: '', GhiChuTally: '', ThoiGianRa: '', TrangThai: STATUS_TRIP.IN_PORT },
          { MaChuyen: 'CH-DEMO-002', ID_XE: 'XE-2026-0002', BienSoDauKeo: '50H-062.27', BienSoRomooc: '50R-112.34', TenTaiXe: 'Lưu Hữu Văn', LoaiHang: 'Thép cuộn', ThoiGianVao: today + ' 07:40:00', ThoiGianTally: today + ' 09:05:00', TrongLuongHang: '32.38 Tấn', GhiChuTally: '+10% bạt kín', ThoiGianRa: '', TrangThai: STATUS_TRIP.WEIGHED }
        ]
      };
      this.saveDb(db);
      return db;
    },
    handleGet: function (action, params) {
      var db = this.getDb();
      var today = getLocalDateIso();

      if (action === 'getSummary') {
        var inPort = 0, waitingExit = 0, enteredToday = 0, exitedToday = 0, activeTrips = [];
        var recentTrips = db.trips.slice().reverse();
        recentTrips.forEach(function (t) {
          if (String(t.ThoiGianVao).indexOf(today) === 0) enteredToday++;
          if (t.TrangThai === STATUS_TRIP.IN_PORT) { inPort++; activeTrips.push(t); }
          else if (t.TrangThai === STATUS_TRIP.WEIGHED) { waitingExit++; activeTrips.push(t); }
          else if (t.TrangThai === STATUS_TRIP.EXITED && String(t.ThoiGianRa).indexOf(today) === 0) exitedToday++;
        });
        return Promise.resolve({
          success: true,
          stats: { totalVehicles: db.vehicles.length, inPort: inPort, waitingExit: waitingExit, enteredToday: enteredToday, exitedToday: exitedToday },
          activeTrips: activeTrips,
          recentTrips: recentTrips,
          recentVehicles: db.vehicles.slice().reverse()
        });
      }

      if (action === 'getVehicle') {
        var idXe = normalizeCode(params.idXe);
        var v = db.vehicles.find(function (x) { return x.ID_XE === idXe; });
        if (!v) return Promise.resolve({ success: false, error: 'Không tìm thấy xe ' + idXe });
        var trips = db.trips.filter(function (t) { return t.ID_XE === idXe; });
        var activeTrip = null;
        for (var i = trips.length - 1; i >= 0; i--) {
          if (trips[i].TrangThai !== STATUS_TRIP.EXITED) { activeTrip = trips[i]; break; }
        }
        return Promise.resolve({
          success: true,
          vehicle: v,
          isExpired: today > v.NgayHetHan || v.TrangThaiHoso === 'Hết hạn',
          isLocked: v.TrangThaiHoso === 'Khóa',
          activeTrip: activeTrip,
          latestTrip: trips[trips.length - 1] || null
        });
      }

      if (action === 'searchVehicles') {
        var q = String(params.keyword || '').trim().toUpperCase();
        var list = db.vehicles.filter(function (v) {
          return !q || v.ID_XE.indexOf(q) !== -1 || v.BienSoDauKeo.indexOf(q) !== -1 || v.TenTaiXe.toUpperCase().indexOf(q) !== -1;
        });
        return Promise.resolve({ success: true, vehicles: list });
      }

      if (action === 'listUsers') {
        return Promise.resolve({ success: true, users: db.users });
      }

      return Promise.resolve({ success: false, error: 'Action Demo GET chưa hỗ trợ: ' + action });
    },
    handlePost: function (action, payload) {
      var db = this.getDb();
      var today = getLocalDateIso();
      var now = formatDateTimeLocal(new Date());

      if (action === 'login') {
        var uname = String(payload.username || '').trim().toLowerCase();
        var pwd = String(payload.password || '').trim();
        var u = db.users.find(function (item) { return item.TenDangNhap.toLowerCase() === uname; });
        if (!u) return Promise.resolve({ success: false, error: 'Không tìm thấy tài khoản ' + uname });
        if (u.MatKhau !== pwd) return Promise.resolve({ success: false, error: 'Sai mật khẩu.' });
        if (u.TrangThai === 'Khóa') return Promise.resolve({ success: false, error: 'Tài khoản bị khóa.' });
        return Promise.resolve({ success: true, user: { TenDangNhap: u.TenDangNhap, HoTen: u.HoTen, BoPhan: u.BoPhan, CongLamViec: u.CongLamViec } });
      }

      if (action === 'saveUser') {
        var uNew = payload.user || {};
        var idx = db.users.findIndex(function (x) { return x.TenDangNhap === uNew.TenDangNhap; });
        if (idx >= 0) {
          uNew.MatKhau = uNew.MatKhau || db.users[idx].MatKhau;
          db.users[idx] = uNew;
        } else {
          db.users.push(uNew);
        }
        this.saveDb(db);
        return Promise.resolve({ success: true, message: 'Đã lưu tài khoản (Demo).' });
      }

      if (action === 'registerVehicle') {
        var d = payload.data || {};
        var idXe = 'XE-' + today.slice(0, 4) + '-' + ('0000' + (db.vehicles.length + 1)).slice(-4);
        var v = {
          ID_XE: idXe, BienSoDauKeo: d.BienSoDauKeo, BienSoRomooc: d.BienSoRomooc || '',
          TenTaiXe: d.TenTaiXe, SoGPLX: d.SoGPLX, TenPhuXe: d.TenPhuXe || '', CCCDPhuXe: d.CCCDPhuXe || '',
          TenDoanXe: d.TenDoanXe || '', LoaiHang: d.LoaiHang, NgayVao: d.NgayVao || today, NgayHetHan: d.NgayHetHan,
          TrangThaiHoso: today > d.NgayHetHan ? 'Hết hạn' : 'Hợp lệ'
        };
        var t = {
          MaChuyen: 'CH-DEMO-' + Date.now().toString().slice(-5), ID_XE: idXe, BienSoDauKeo: v.BienSoDauKeo,
          BienSoRomooc: v.BienSoRomooc, TenTaiXe: v.TenTaiXe, LoaiHang: v.LoaiHang, ThoiGianVao: now,
          ThoiGianTally: '', TrongLuongHang: '', GhiChuTally: '', ThoiGianRa: '', TrangThai: STATUS_TRIP.IN_PORT
        };
        db.vehicles.push(v); db.trips.push(t); this.saveDb(db);
        return Promise.resolve({ success: true, vehicle: v, trip: t });
      }

      if (action === 'checkInVehicle') {
        var idC = normalizeCode(payload.idXe);
        var vf = db.vehicles.find(function (x) { return x.ID_XE === idC; });
        if (!vf) return Promise.resolve({ success: false, error: 'Không tìm thấy xe.' });
        var ov = payload.overrides || {};
        if (payload.syncProfile) {
          vf.BienSoDauKeo = ov.BienSoDauKeo || vf.BienSoDauKeo;
          vf.BienSoRomooc = ov.BienSoRomooc !== undefined ? ov.BienSoRomooc : vf.BienSoRomooc;
          vf.TenTaiXe = ov.TenTaiXe || vf.TenTaiXe;
          vf.LoaiHang = ov.LoaiHang || vf.LoaiHang;
        }
        var nt = {
          MaChuyen: 'CH-DEMO-' + Date.now().toString().slice(-5), ID_XE: idC,
          BienSoDauKeo: ov.BienSoDauKeo || vf.BienSoDauKeo, BienSoRomooc: ov.BienSoRomooc !== undefined ? ov.BienSoRomooc : vf.BienSoRomooc,
          TenTaiXe: ov.TenTaiXe || vf.TenTaiXe, LoaiHang: ov.LoaiHang || vf.LoaiHang,
          ThoiGianVao: now, ThoiGianTally: '', TrongLuongHang: '', GhiChuTally: '', ThoiGianRa: '', TrangThai: STATUS_TRIP.IN_PORT
        };
        db.trips.push(nt); this.saveDb(db);
        return Promise.resolve({ success: true, trip: nt });
      }

      if (action === 'updateTally') {
        var tf = db.trips.slice().reverse().find(function (x) { return x.MaChuyen === payload.maChuyen && x.TrangThai === STATUS_TRIP.IN_PORT; });
        if (!tf) return Promise.resolve({ success: false, error: 'Không tìm thấy chuyến chờ Tally.' });
        tf.TrongLuongHang = payload.trongLuongHang; tf.ThoiGianTally = now; tf.GhiChuTally = payload.ghiChuTally || '';
        if (payload.loaiHang) tf.LoaiHang = payload.loaiHang;
        tf.TrangThai = STATUS_TRIP.WEIGHED;
        this.saveDb(db);
        return Promise.resolve({ success: true, trip: tf });
      }

      if (action === 'checkOutVehicle') {
        var te = db.trips.slice().reverse().find(function (x) { return x.MaChuyen === payload.maChuyen && x.TrangThai === STATUS_TRIP.WEIGHED; });
        if (!te) return Promise.resolve({ success: false, error: 'Chưa xác nhận trọng lượng Tally!' });
        te.ThoiGianRa = now; te.TrangThai = STATUS_TRIP.EXITED;
        this.saveDb(db);
        return Promise.resolve({ success: true, trip: te });
      }

      return Promise.resolve({ success: false, error: 'Action Demo POST chưa hỗ trợ: ' + action });
    }
  };
})();
