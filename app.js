/**
 * ============================================================================
 * CẢNG SÀI GÒN - KIỂM SOÁT XE RA VÀO CỔNG QR (LIVE GOOGLE SHEETS ONLY)
 * ============================================================================
 */

(function () {
  'use strict';

  var DEFAULT_API_URL = 'https://script.google.com/macros/s/AKfycbwPQphdMU2CBJwrl16W26XzdI6SKNV1o3ByaYNYWThj-mo1fy9oLs-jxK4D9oXX64XF/exec';

  var STORAGE_KEYS = {
    API_URL: 'port_qr_api_url',
    USER: 'port_qr_session_user',
    THEME: 'port_qr_theme',
    SUMMARY_CACHE: 'port_qr_summary_cache_v1',
    SIDEBAR_COLLAPSED: 'port_qr_sidebar_collapsed',
    SOUND_ENABLED: 'port_qr_sound_enabled'
  };

  var DEPT_META = {
    BAO_VE: {
      label: 'Bảo vệ',
      panelTitle: 'Quét QR & Kiểm soát Ra / Vào (Bảo vệ)',
      panelSub: 'Quét mã QR phiếu xe để xem đủ thông tin, chỉnh sửa hồ sơ, cho xe vào cảng hoặc cho xe ra cổng',
      quickTitle: 'Điều hành nhanh (Cho ra & Hồ sơ xe)',
      quickSub: 'Xe đã cân Tally chờ ra cổng và hồ sơ xe đăng ký gần đây'
    },
    TALLY: {
      label: 'Tally Cầu Cảng',
      panelTitle: 'Quét QR & Cập nhật Trọng lượng Tally',
      panelSub: 'Quét mã QR xe đang trong cảng và nhập trọng lượng hàng đã nhận',
      quickTitle: 'Xe chờ Tally cân hàng (Đang trong cảng)',
      quickSub: 'Bấm chọn xe để nhập trọng lượng hàng đã nhận'
    },
    ADMIN: {
      label: 'Quản trị Cảng'
    },
    DRIVER: {
      label: 'Tài xế xe tải'
    }
  };

  var PAGE_TITLES = {
    live: 'Trực cổng điều hành',
    active: 'Xe đang có mặt trong cảng',
    vehicles: 'Danh bạ hồ sơ xe',
    logs: 'Nhật ký ra vào',
    stats: 'Thống kê vận hành',
    settings: 'Cài đặt & Quản trị tài khoản',
    driverCard: 'Thẻ điện tử ra vào cảng',
    driverLogs: 'Nhật ký chuyến hàng của tôi',
    driverStats: 'Thống kê vận chuyển cá nhân'
  };

  var STATUS_TRIP = {
    IN_PORT: 'DANG_TRONG_CANG',
    WEIGHED: 'DA_CAN_CHO_RA',
    EXITED: 'DA_RA_CONG'
  };

  var AUTO_SYNC_INTERVAL_MS = 1000;

  var state = {
    apiUrl: localStorage.getItem(STORAGE_KEYS.API_URL) || DEFAULT_API_URL,
    currentUser: loadStoredUser(),
    adminViewRole: 'BAO_VE',
    activeTab: 'live',
    theme: localStorage.getItem(STORAGE_KEYS.THEME) || 'light',
    sidebarCollapsed: localStorage.getItem(STORAGE_KEYS.SIDEBAR_COLLAPSED) === 'true',
    soundEnabled: localStorage.getItem(STORAGE_KEYS.SOUND_ENABLED) !== 'false',
    audioCtx: null,
    isSyncing: false,
    isMutating: false,
    summarySeq: 0,
    autoSyncTimer: null,
    lastSummaryHash: '',
    dirtyTabs: {},
    vehicleFilterTimer: null,
    trafficChartMode: 'entered',
    summary: {
      stats: { totalVehicles: 0, inPort: 0, waitingExit: 0, enteredToday: 0, exitedToday: 0 },
      analytics: null,
      activeTrips: [],
      recentTrips: [],
      recentVehicles: []
    },
    driverPortal: null,
    lastDriverQrId: '',
    lastDriverHash: '',
    opContext: null,
    lastRegisteredVehicle: null,
    scanner: { instance: null, isHandling: false }
  };

  var el = {};

  function normalizeRole(role) {
    var r = normalizeCode(role);
    if (r === 'GATE_IN' || r === 'GATE_OUT' || r === 'SECURITY' || r === 'BAO_VE') {
      return 'BAO_VE';
    }
    return r;
  }

  function loadStoredUser() {
    try {
      var raw = localStorage.getItem(STORAGE_KEYS.USER);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (parsed && parsed.BoPhan) {
        parsed.BoPhan = normalizeRole(parsed.BoPhan);
      }
      return parsed;
    } catch (e) {
      return null;
    }
  }

  function getEffectiveRole() {
    if (!state.currentUser) return '';
    if (state.currentUser.BoPhan === 'ADMIN') return normalizeRole(state.adminViewRole || 'BAO_VE');
    return normalizeRole(state.currentUser.BoPhan);
  }

  function isAdmin() {
    return Boolean(state.currentUser && state.currentUser.BoPhan === 'ADMIN');
  }

  function isDriver() {
    return Boolean(state.currentUser && state.currentUser.BoPhan === 'DRIVER');
  }

  function getCurrentOperatorName() {
    if (!state.currentUser || isDriver()) return '';
    return String(state.currentUser.HoTen || state.currentUser.TenDangNhap || '').trim();
  }

  function cacheElements() {
    el.loginScreen = document.getElementById('loginScreen');
    el.appShell = document.getElementById('appShell');

    el.loginForm = document.getElementById('loginForm');
    el.loginUsername = document.getElementById('loginUsername');
    el.loginPassword = document.getElementById('loginPassword');
    el.loginErrorBox = document.getElementById('loginErrorBox');
    el.btnLoginSubmit = document.getElementById('btnLoginSubmit');

    el.driverLoginForm = document.getElementById('driverLoginForm');
    el.driverPlateInput = document.getElementById('driverPlateInput');
    el.driverLoginErrorBox = document.getElementById('driverLoginErrorBox');
    el.btnDriverLoginSubmit = document.getElementById('btnDriverLoginSubmit');

    el.driverLiveStatusBanner = document.getElementById('driverLiveStatusBanner');
    el.driverQrBox = document.getElementById('driverQrBox');
    el.driverCardIdXe = document.getElementById('driverCardIdXe');
    el.driverCardInfoGrid = document.getElementById('driverCardInfoGrid');
    el.driverCardExpiryBox = document.getElementById('driverCardExpiryBox');
    el.driverCardExpiry = document.getElementById('driverCardExpiry');
    el.driverFullProfileGrid = document.getElementById('driverFullProfileGrid');
    el.driverLogsSubtitle = document.getElementById('driverLogsSubtitle');
    el.driverLogsTableBody = document.getElementById('driverLogsTableBody');
    el.driverStatsGrid = document.getElementById('driverStatsGrid');
    el.driverTripsAreaChart = document.getElementById('driverTripsAreaChart');
    el.driverTonnageAreaChart = document.getElementById('driverTonnageAreaChart');

    el.operatorAvatar = document.getElementById('operatorAvatar');
    el.operatorName = document.getElementById('operatorName');
    el.sidebarRoleHeading = document.getElementById('sidebarRoleHeading');
    el.sidebarChevronIcon = document.getElementById('sidebarChevronIcon');
    el.headerDeptLabel = document.getElementById('headerDeptLabel');
    el.activePageHeading = document.getElementById('activePageHeading');
    el.adminViewSwitch = document.getElementById('adminViewSwitch');
    el.liveClockTime = document.getElementById('liveClockTime');
    el.liveClockDate = document.getElementById('liveClockDate');
    el.syncStatusPill = document.getElementById('syncStatusPill');
    el.syncStatusText = document.getElementById('syncStatusText');
    el.headerUserText = document.getElementById('headerUserText');

    el.navActiveCount = document.getElementById('navActiveCount');
    el.navTabSettings = document.getElementById('navTabSettings');
    el.btnOpenRegisterModal = document.getElementById('btnOpenRegisterModal');

    el.kpiTotalInside = document.getElementById('kpiTotalInside');
    el.kpiWaitingTally = document.getElementById('kpiWaitingTally');
    el.kpiWaitingExit = document.getElementById('kpiWaitingExit');
    el.kpiExitedToday = document.getElementById('kpiExitedToday');
    el.kpiEnteredToday = document.getElementById('kpiEnteredToday');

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

    el.opSecurityControls = document.getElementById('opSecurityControls');
    el.opQuickEditBox = document.getElementById('opQuickEditBox');
    el.qeBienSoDauKeo = document.getElementById('qeBienSoDauKeo');
    el.qeBienSoRomooc = document.getElementById('qeBienSoRomooc');
    el.qeTenTaiXe = document.getElementById('qeTenTaiXe');
    el.qeSoGPLX = document.getElementById('qeSoGPLX');
    el.qeTenPhuXe = document.getElementById('qeTenPhuXe');
    el.qeCCCDPhuXe = document.getElementById('qeCCCDPhuXe');
    el.qeTenDoanXe = document.getElementById('qeTenDoanXe');
    el.qeLoaiHang = document.getElementById('qeLoaiHang');
    el.qeNgayVao = document.getElementById('qeNgayVao');
    el.qeNgayHetHan = document.getElementById('qeNgayHetHan');
    el.qeTrangThaiHoso = document.getElementById('qeTrangThaiHoso');
    el.qeNhanVienNhapLieu = document.getElementById('qeNhanVienNhapLieu');
    el.qeSeri = document.getElementById('qeSeri');
    el.qeSeriRomooc = document.getElementById('qeSeriRomooc');
    el.qeKhoiLuongHangHoa = document.getElementById('qeKhoiLuongHangHoa');
    el.qeKhoiLuongHangHoaRomooc = document.getElementById('qeKhoiLuongHangHoaRomooc');
    el.qeKhoiLuongBanThan = document.getElementById('qeKhoiLuongBanThan');
    el.qeKhoiLuongBanThanRomooc = document.getElementById('qeKhoiLuongBanThanRomooc');
    el.qeKhoiLuongHangHoaDuocPhepChuyenCho = document.getElementById('qeKhoiLuongHangHoaDuocPhepChuyenCho');
    el.qeKhoiLuongHangHoaXepLenXe = document.getElementById('qeKhoiLuongHangHoaXepLenXe');
    el.qeGhiChu = document.getElementById('qeGhiChu');
    el.qeSyncProfile = document.getElementById('qeSyncProfile');
    el.btnOpSaveVehicleEdit = document.getElementById('btnOpSaveVehicleEdit');

    el.opSecurityInSection = document.getElementById('opSecurityInSection');
    el.inNhanVienNhapLieu = document.getElementById('inNhanVienNhapLieu');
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

    el.opSecurityOutSection = document.getElementById('opSecurityOutSection');
    el.opGateOutForceBox = document.getElementById('opGateOutForceBox');
    el.chkForceCheckOut = document.getElementById('chkForceCheckOut');
    el.btnOpGateOutConfirm = document.getElementById('btnOpGateOutConfirm');

    el.quickListTitle = document.getElementById('quickListTitle');
    el.quickListSubtitle = document.getElementById('quickListSubtitle');
    el.quickActionList = document.getElementById('quickActionList');
    el.liveLogFilter = document.getElementById('liveLogFilter');
    el.liveLogFeed = document.getElementById('liveLogFeed');

    el.activeTableBody = document.getElementById('activeTableBody');
    el.vehicleSearchInput = document.getElementById('vehicleSearchInput');
    el.vehiclesTableBody = document.getElementById('vehiclesTableBody');
    el.logsTableBody = document.getElementById('logsTableBody');
    el.statsDetailGrid = document.getElementById('statsDetailGrid');
    el.trafficAreaChart = document.getElementById('trafficAreaChart');
    el.tonnageAreaChart = document.getElementById('tonnageAreaChart');
    el.cargoBreakdownChart = document.getElementById('cargoBreakdownChart');

    el.inputApiUrl = document.getElementById('inputApiUrl');
    el.userManagementPanel = document.getElementById('userManagementPanel');
    el.userForm = document.getElementById('userForm');
    el.usrUsername = document.getElementById('usrUsername');
    el.usrPassword = document.getElementById('usrPassword');
    el.usrHoTen = document.getElementById('usrHoTen');
    el.usrBoPhan = document.getElementById('usrBoPhan');
    el.usrCong = document.getElementById('usrCong');
    el.usrTrangThai = document.getElementById('usrTrangThai');
    el.usersTableBody = document.getElementById('usersTableBody');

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
    el.regNhanVienNhapLieu = document.getElementById('regNhanVienNhapLieu');
    el.regSeri = document.getElementById('regSeri');
    el.regSeriRomooc = document.getElementById('regSeriRomooc');
    el.regKhoiLuongHangHoa = document.getElementById('regKhoiLuongHangHoa');
    el.regKhoiLuongHangHoaRomooc = document.getElementById('regKhoiLuongHangHoaRomooc');
    el.regKhoiLuongBanThan = document.getElementById('regKhoiLuongBanThan');
    el.regKhoiLuongBanThanRomooc = document.getElementById('regKhoiLuongBanThanRomooc');
    el.regKhoiLuongHangHoaDuocPhepChuyenCho = document.getElementById('regKhoiLuongHangHoaDuocPhepChuyenCho');
    el.regKhoiLuongHangHoaXepLenXe = document.getElementById('regKhoiLuongHangHoaXepLenXe');
    el.regGhiChu = document.getElementById('regGhiChu');
    el.btnRegisterSubmit = document.getElementById('btnRegisterSubmit');

    el.qrResultCard = document.getElementById('qrResultCard');
    el.qrCodeBox = document.getElementById('qrCodeBox');
    el.qrDisplayId = document.getElementById('qrDisplayId');
    el.qrDisplayTractor = document.getElementById('qrDisplayTractor');
    el.qrDisplayTrailer = document.getElementById('qrDisplayTrailer');
    el.qrDisplayDriver = document.getElementById('qrDisplayDriver');
    el.qrDisplayCargo = document.getElementById('qrDisplayCargo');
    el.qrDisplayExpiry = document.getElementById('qrDisplayExpiry');
    el.qrDisplayExtraMeta = document.getElementById('qrDisplayExtraMeta');

    el.scannerModal = document.getElementById('scannerModal');
    el.scannerStatusText = document.getElementById('scannerStatusText');
    el.scannerCameraSelectRow = document.getElementById('scannerCameraSelectRow');
    el.cameraSelect = document.getElementById('cameraSelect');
    el.logoutConfirmModal = document.getElementById('logoutConfirmModal');
    el.btnCancelLogout = document.getElementById('btnCancelLogout');

    el.aiAssistantPanel = document.getElementById('aiAssistantPanel');
    el.aiRoleTag = document.getElementById('aiRoleTag');
    el.aiMessages = document.getElementById('aiMessages');
    el.aiSuggestions = document.getElementById('aiSuggestions');
    el.aiChatForm = document.getElementById('aiChatForm');
    el.aiChatInput = document.getElementById('aiChatInput');
    el.btnAiAssistantToggle = document.getElementById('btnAiAssistantToggle');
    el.aiFabIcon = document.getElementById('aiFabIcon');
    el.aiFabBadge = document.getElementById('aiFabBadge');
    el.btnAiReset = document.getElementById('btnAiReset');
    el.btnAiClose = document.getElementById('btnAiClose');

    el.loadingOverlay = document.getElementById('loadingOverlay');
    el.loadingMessage = document.getElementById('loadingMessage');
    el.toastContainer = document.getElementById('toastContainer');
  }

  document.addEventListener('DOMContentLoaded', function () {
    // Dọn sạch dữ liệu demo cũ nếu từng lưu trên trình duyệt
    localStorage.removeItem('port_qr_demo_mode');
    localStorage.removeItem('port_qr_demo_db_v1');
    localStorage.removeItem('port_qr_demo_db_v2');

    cacheElements();
    applyTheme(state.theme);
    applySoundUI(state.soundEnabled);
    applySidebarCollapsed(state.sidebarCollapsed);
    setDefaultRegistrationDates();
    startClock();
    bindEvents();
    updateSyncStatusUI();

    el.inputApiUrl.value = state.apiUrl || DEFAULT_API_URL;

    if (state.currentUser) {
      enterAuthenticatedShell();
    } else {
      showLoginScreen();
    }
    initAiAssistant();
  });

  function bindEvents() {
    document.getElementById('btnLoginToggleTheme').addEventListener('click', toggleTheme);
    document.getElementById('btnToggleTheme').addEventListener('click', toggleTheme);
    document.getElementById('btnToggleSound').addEventListener('click', function () {
      applySoundUI(!state.soundEnabled);
      if (state.soundEnabled) {
        unlockAudioContext();
        playBeep('scan');
      }
    });

    document.getElementById('btnTogglePassword').addEventListener('click', function () {
      var isPwd = el.loginPassword.type === 'password';
      el.loginPassword.type = isPwd ? 'text' : 'password';
      this.innerHTML = isPwd ? SVG_ICONS.eyeOff : SVG_ICONS.eye;
    });

    el.loginForm.addEventListener('submit', submitLogin);
    el.driverLoginForm.addEventListener('submit', submitDriverLogin);

    document.querySelectorAll('[data-login-mode]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var mode = btn.getAttribute('data-login-mode');
        document.querySelectorAll('[data-login-mode]').forEach(function (b) {
          b.classList.toggle('active', b === btn);
        });
        el.loginForm.classList.toggle('hidden', mode !== 'staff');
        el.driverLoginForm.classList.toggle('hidden', mode !== 'driver');
        el.loginErrorBox.classList.add('hidden');
        el.driverLoginErrorBox.classList.add('hidden');
      });
    });

    document.getElementById('btnDriverDownloadQr').addEventListener('click', function () {
      if (state.driverPortal && state.driverPortal.vehicle) {
        state.lastRegisteredVehicle = state.driverPortal.vehicle;
        el.qrCodeBox.innerHTML = '';
        if (typeof QRCode !== 'undefined') {
          new QRCode(el.qrCodeBox, {
            text: state.driverPortal.vehicle.ID_XE,
            width: 170,
            height: 170,
            colorDark: '#000000',
            colorLight: '#ffffff',
            correctLevel: QRCode.CorrectLevel.H
          });
        }
        setTimeout(downloadQrPng, 60);
      }
    });
    document.getElementById('btnDriverPrintQr').addEventListener('click', function () {
      if (state.driverPortal && state.driverPortal.vehicle) {
        state.lastRegisteredVehicle = state.driverPortal.vehicle;
        printQrTicket();
      }
    });

    document.getElementById('btnLogout').addEventListener('click', openLogoutConfirmModal);
    document.getElementById('btnCancelLogout').addEventListener('click', closeLogoutConfirmModal);
    document.getElementById('logoutConfirmBackdrop').addEventListener('click', closeLogoutConfirmModal);
    document.getElementById('btnConfirmLogout').addEventListener('click', function () {
      closeLogoutConfirmModal();
      logoutUser();
    });
    document.getElementById('btnToggleSidebar').addEventListener('click', function () {
      applySidebarCollapsed(!state.sidebarCollapsed);
    });
    el.adminViewSwitch.addEventListener('change', function () {
      state.adminViewRole = el.adminViewSwitch.value;
      clearOperationPanel();
      applyDepartmentUI();
      renderDashboardLists();
      refreshAiAssistantContext();
    });

    document.querySelectorAll('[data-nav]').forEach(function (btn) {
      btn.addEventListener('click', function () { switchNavTab(btn.getAttribute('data-nav')); });
    });
    document.getElementById('btnViewAllActive').addEventListener('click', function () { switchNavTab('active'); });
    document.querySelectorAll('[data-chart-mode]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        document.querySelectorAll('[data-chart-mode]').forEach(function (b) { b.classList.remove('active'); });
        btn.classList.add('active');
        state.trafficChartMode = btn.getAttribute('data-chart-mode');
        renderStatsDetail();
      });
    });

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

    document.getElementById('btnOpQuickEdit').addEventListener('click', function () {
      el.opQuickEditBox.classList.toggle('hidden');
    });
    el.btnOpSaveVehicleEdit.addEventListener('click', submitSaveVehicleEdit);
    el.chkForceCheckIn.addEventListener('change', updateGateInConfirmState);
    el.chkForceCheckOut.addEventListener('change', updateGateOutConfirmState);
    el.btnOpGateInConfirm.addEventListener('click', submitGateInCheckIn);

    el.opTallyForm.addEventListener('submit', submitTallyWeight);
    document.getElementById('btnTallyNextScan').addEventListener('click', function () {
      el.opTallySuccessBanner.classList.add('hidden');
      el.mainCodeInput.value = '';
      openQrScanner();
    });

    el.btnOpGateOutConfirm.addEventListener('click', submitGateOutConfirm);

    document.getElementById('btnRefreshActiveTab').addEventListener('click', function () { loadSummary(true); });
    document.getElementById('btnSearchVehicles').addEventListener('click', searchVehiclesDirectory);
    el.vehicleSearchInput.addEventListener('input', function () {
      clearTimeout(state.vehicleFilterTimer);
      state.vehicleFilterTimer = setTimeout(filterLocalVehiclesDirectory, 160);
    });
    el.vehicleSearchInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        clearTimeout(state.vehicleFilterTimer);
        searchVehiclesDirectory();
      }
    });

    el.btnOpenRegisterModal.addEventListener('click', function () {
      el.qrResultCard.classList.add('hidden');
      if (el.regNhanVienNhapLieu) {
        el.regNhanVienNhapLieu.value = getCurrentOperatorName();
      }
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

    document.getElementById('btnTestConnection').addEventListener('click', function () {
      testConnectionUrl(el.inputApiUrl.value.trim());
    });
    document.getElementById('btnInitSheets').addEventListener('click', initializeSheetsApi);
    document.getElementById('btnSaveSettings').addEventListener('click', saveMainSettings);
    document.getElementById('btnDownloadExcel').addEventListener('click', downloadExcelWorkbook);
    el.userForm.addEventListener('submit', submitSaveUser);

    document.getElementById('btnCloseScanner').addEventListener('click', closeQrScanner);
    document.getElementById('scannerBackdrop').addEventListener('click', closeQrScanner);
    el.cameraSelect.addEventListener('change', function () {
      restartScannerWithCamera(el.cameraSelect.value);
    });

    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      if (!el.scannerModal.classList.contains('hidden')) {
        closeQrScanner();
      } else if (el.logoutConfirmModal && !el.logoutConfirmModal.classList.contains('hidden')) {
        closeLogoutConfirmModal();
      } else if (el.aiAssistantPanel && !el.aiAssistantPanel.classList.contains('hidden')) {
        closeAiAssistant();
      } else if (!el.registerModal.classList.contains('hidden')) {
        el.registerModal.classList.add('hidden');
      }
    });

    bindAiAssistantEvents();

    document.addEventListener('visibilitychange', function () {
      if (!document.hidden && state.currentUser) {
        loadSummary(false);
      }
    });
    window.addEventListener('online', function () {
      if (state.currentUser) {
        loadSummary(false);
      }
    });
  }

  // ==========================================================================
  // THEME & CLOCK
  // ==========================================================================
  function applySidebarCollapsed(collapsed) {
    state.sidebarCollapsed = Boolean(collapsed);
    localStorage.setItem(STORAGE_KEYS.SIDEBAR_COLLAPSED, String(state.sidebarCollapsed));
    if (el.appShell) {
      el.appShell.classList.toggle('sidebar-collapsed', state.sidebarCollapsed);
    }
    if (el.sidebarChevronIcon) {
      el.sidebarChevronIcon.innerHTML = state.sidebarCollapsed
        ? '<polyline points="9 18 15 12 9 6"></polyline>'
        : '<polyline points="15 18 9 12 15 6"></polyline>';
    }
  }

  var SVG_ICONS = {
    moon: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path></svg>',
    sun: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="5"></circle><line x1="12" y1="1" x2="12" y2="3"></line><line x1="12" y1="21" x2="12" y2="23"></line><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"></line><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"></line><line x1="1" y1="12" x2="3" y2="12"></line><line x1="21" y1="12" x2="23" y2="12"></line><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"></line><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"></line></svg>',
    soundOn: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path><path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path></svg>',
    soundOff: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><line x1="23" y1="9" x2="17" y2="15"></line><line x1="17" y1="9" x2="23" y2="15"></line></svg>',
    eye: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>',
    eyeOff: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path><line x1="1" y1="1" x2="23" y2="23"></line></svg>',
    success: '<svg class="ui-ico" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>',
    warning: '<svg class="ui-ico" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>',
    danger: '<svg class="ui-ico" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"></circle><line x1="15" y1="9" x2="9" y2="15"></line><line x1="9" y1="9" x2="15" y2="15"></line></svg>',
    info: '<svg class="ui-ico" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line></svg>'
  };

  function applyTheme(theme) {
    var t = theme === 'dark' ? 'dark' : 'light';
    state.theme = t;
    document.documentElement.setAttribute('data-theme', t);
    localStorage.setItem(STORAGE_KEYS.THEME, t);
    var iconHtml = t === 'dark' ? SVG_ICONS.sun : SVG_ICONS.moon;
    document.getElementById('btnLoginToggleTheme').innerHTML = iconHtml;
    document.getElementById('btnToggleTheme').innerHTML = iconHtml;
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
  // AUTHENTICATION
  // ==========================================================================
  function showLoginScreen() {
    el.appShell.classList.add('hidden');
    el.loginScreen.classList.remove('hidden');
    el.loginErrorBox.classList.add('hidden');
    refreshAiAssistantContext();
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
    showLoading('Đang xác thực tài khoản bộ phận trên Google Sheets...');

    apiPost('login', { username: username, password: password })
      .then(function (res) {
        if (!res.success || !res.user) {
          throw new Error(res.error || 'Đăng nhập thất bại.');
        }
        res.user.BoPhan = normalizeRole(res.user.BoPhan);
        state.currentUser = res.user;
        localStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(res.user));
        el.loginPassword.value = '';
        enterAuthenticatedShell();
        showToast('Đăng nhập thành công: ' + res.user.HoTen, 'success');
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

  function submitDriverLogin(e) {
    e.preventDefault();
    var plate = el.driverPlateInput.value.trim().toUpperCase();
    if (!plate) {
      el.driverLoginErrorBox.textContent = 'Vui lòng nhập biển số xe đầu kéo của bạn.';
      el.driverLoginErrorBox.classList.remove('hidden');
      return;
    }

    el.driverLoginErrorBox.classList.add('hidden');
    el.btnDriverLoginSubmit.disabled = true;
    showLoading('Đang tra cứu hồ sơ xe ' + plate + '...');

    apiPost('driverLogin', { licensePlate: plate })
      .then(function (res) {
        if (!res.success || !res.user) {
          throw new Error(res.error || 'Không đăng nhập được.');
        }
        state.currentUser = res.user;
        state.driverPortal = res.portal || null;
        state.lastDriverHash = state.driverPortal ? JSON.stringify(state.driverPortal) : '';
        localStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(res.user));
        el.driverPlateInput.value = '';
        enterAuthenticatedShell();
        showToast('Xin chào tài xế ' + res.user.HoTen + '!', 'success');
      })
      .catch(function (err) {
        el.driverLoginErrorBox.textContent = err.message;
        el.driverLoginErrorBox.classList.remove('hidden');
      })
      .finally(function () {
        el.btnDriverLoginSubmit.disabled = false;
        hideLoading();
      });
  }

  function openLogoutConfirmModal() {
    if (!el.logoutConfirmModal) {
      logoutUser();
      return;
    }
    el.logoutConfirmModal.classList.remove('hidden');
    if (el.btnCancelLogout) {
      el.btnCancelLogout.focus();
    }
  }

  function closeLogoutConfirmModal() {
    if (el.logoutConfirmModal) {
      el.logoutConfirmModal.classList.add('hidden');
    }
  }

  function logoutUser() {
    closeLogoutConfirmModal();
    stopAutoSync();
    state.currentUser = null;
    state.driverPortal = null;
    state.lastDriverQrId = '';
    state.lastDriverHash = '';
    state.lastSummaryHash = '';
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
    el.operatorName.textContent = user.HoTen || user.TenDangNhap;
    el.operatorAvatar.textContent = getInitials(user.HoTen || user.TenDangNhap);
    if (el.sidebarRoleHeading) {
      el.sidebarRoleHeading.textContent = isDriver()
        ? 'CỔNG TÀI XẾ'
        : (user.BoPhan === 'ADMIN' ? 'QUẢN TRỊ VIÊN' : deptInfo.label.toUpperCase());
    }
    el.headerDeptLabel.textContent = deptInfo.label + (user.CongLamViec ? ' • ' + user.CongLamViec : '');
    el.headerUserText.textContent = 'Đăng xuất';

    var driverMode = isDriver();
    document.querySelectorAll('.staff-only-nav').forEach(function (btn) {
      btn.classList.toggle('hidden', driverMode);
    });
    document.querySelectorAll('.driver-only-nav').forEach(function (btn) {
      btn.classList.toggle('hidden', !driverMode);
    });

    el.adminViewSwitch.classList.toggle('hidden', !isAdmin());
    el.userManagementPanel.classList.toggle('hidden', !isAdmin());
    if (!driverMode) {
      el.navTabSettings.classList.toggle('hidden', !isAdmin());
    }

    clearOperationPanel();

    if (driverMode) {
      el.btnOpenRegisterModal.classList.add('hidden');
      switchNavTab('driverCard');
      if (state.driverPortal) {
        renderDriverPortalViews();
      }
      loadSummary(false);
      refreshAiAssistantContext();
      return;
    }

    if (isAdmin()) {
      el.adminViewSwitch.value = normalizeRole(state.adminViewRole || 'BAO_VE');
      loadUsersList();
    }

    applyDepartmentUI();
    switchNavTab('live');
    hydrateSummaryFromCache();
    loadSummary(false);
    refreshAiAssistantContext();
  }

  function applyDepartmentUI() {
    if (isDriver()) {
      el.btnOpenRegisterModal.classList.add('hidden');
      return;
    }
    var role = getEffectiveRole();
    var meta = DEPT_META[role] || DEPT_META.BAO_VE;

    el.scanPanelTitle.textContent = meta.panelTitle;
    el.scanPanelSubtitle.textContent = meta.panelSub;
    el.quickListTitle.textContent = meta.quickTitle;
    el.quickListSubtitle.textContent = meta.quickSub;
    el.btnOpenRegisterModal.classList.toggle('hidden', role !== 'BAO_VE');
  }

  function switchNavTab(tabName) {
    var driverTabs = ['driverCard', 'driverLogs', 'driverStats'];
    if (isDriver() && driverTabs.indexOf(tabName) === -1) {
      tabName = 'driverCard';
    }
    if (!isDriver() && driverTabs.indexOf(tabName) !== -1) {
      tabName = 'live';
    }
    if (tabName === 'settings' && !isAdmin()) {
      showToast('Chỉ Quản trị viên mới có quyền truy cập Cài đặt.', 'warning');
      return;
    }
    state.activeTab = tabName;
    if (el.activePageHeading) {
      el.activePageHeading.textContent = PAGE_TITLES[tabName] || 'Trực cổng điều hành';
    }
    document.querySelectorAll('[data-nav]').forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-nav') === tabName);
    });

    var map = {
      live: 'tabLive',
      active: 'tabActive',
      vehicles: 'tabVehicles',
      logs: 'tabLogs',
      stats: 'tabStats',
      settings: 'tabSettings',
      driverCard: 'tabDriverCard',
      driverLogs: 'tabDriverLogs',
      driverStats: 'tabDriverStats'
    };

    Object.keys(map).forEach(function (key) {
      var section = document.getElementById(map[key]);
      if (section) section.classList.toggle('hidden', key !== tabName);
    });

    if (state.dirtyTabs[tabName]) {
      renderTabContent(tabName);
    }

    if (tabName === 'settings' && isAdmin()) {
      loadUsersList();
    }

    var workspace = document.querySelector('.workspace-area');
    if (workspace && workspace.scrollTop > 0) {
      workspace.scrollTop = 0;
    } else if (window.scrollY > 0) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  // ==========================================================================
  // DATA SYNC, AUTO-POLLING (1S) & RENDERING
  // ==========================================================================
  function scheduleNextSync() {
    stopAutoSync();
    if (!state.currentUser) return;
    state.autoSyncTimer = setTimeout(function () {
      if (!state.currentUser) return;
      if (document.hidden || navigator.onLine === false || state.isMutating) {
        scheduleNextSync();
        return;
      }
      loadSummary(false);
    }, AUTO_SYNC_INTERVAL_MS);
  }

  function stopAutoSync() {
    if (state.autoSyncTimer) {
      clearTimeout(state.autoSyncTimer);
      state.autoSyncTimer = null;
    }
  }

  function hydrateSummaryFromCache() {
    try {
      var raw = localStorage.getItem(STORAGE_KEYS.SUMMARY_CACHE);
      if (!raw) return;
      var parsed = JSON.parse(raw);
      if (parsed && parsed.stats) {
        state.summary = parsed;
        state.lastSummaryHash = raw;
        renderAllDashboardViews();
      }
    } catch (e) { }
  }

  function updateSyncStatusUI(mode) {
    var dot = el.syncStatusPill.querySelector('.dot');
    if (mode === 'error') {
      el.syncStatusPill.className = 'sync-pill sync-pill-error';
      if (dot) dot.className = 'dot dot-red';
      el.syncStatusText.textContent = 'Mất kết nối';
    } else if (state.apiUrl) {
      el.syncStatusPill.className = 'sync-pill';
      if (dot) dot.className = 'dot dot-green dot-pulse';
      el.syncStatusText.textContent = 'Trực tuyến';
    } else {
      el.syncStatusPill.className = 'sync-pill sync-pill-error';
      if (dot) dot.className = 'dot dot-red';
      el.syncStatusText.textContent = 'Chưa có URL';
    }
  }

  function loadSummary(showSpinner, forceFresh) {
    if (!state.currentUser) return;
    if (!showSpinner && !forceFresh && (state.isSyncing || state.isMutating)) return;

    var reqSeq = ++state.summarySeq;
    state.isSyncing = true;
    if (showSpinner) {
      showLoading('Đang đồng bộ dữ liệu...');
    }

    if (isDriver()) {
      apiGet('getDriverPortal', { idXe: state.currentUser.ID_XE || '', licensePlate: state.currentUser.TenDangNhap || '' })
        .then(function (res) {
          if (!res.success || !res.portal) throw new Error(res.error || 'Không tải được dữ liệu tài xế.');
          var hash = JSON.stringify(res.portal);
          var hasChanged = (hash !== state.lastDriverHash);
          state.driverPortal = res.portal;
          state.lastDriverHash = hash;
          updateSyncStatusUI('ok');
          if (hasChanged || showSpinner || forceFresh) {
            renderDriverPortalViews();
          }
        })
        .catch(function () {
          updateSyncStatusUI('error');
          if (showSpinner) showToast('Không thể kết nối máy chủ, sẽ tự thử lại.', 'error');
        })
        .finally(function () {
          state.isSyncing = false;
          if (showSpinner) hideLoading();
          scheduleNextSync();
        });
      return;
    }

    apiGet('getSummary', forceFresh ? { nocache: '1' } : {})
      .then(function (res) {
        if (reqSeq < state.summarySeq) return;
        if (!res.success) throw new Error(res.error || 'Không tải được dữ liệu.');
        var nextSummary = {
          stats: res.stats || {},
          analytics: res.analytics || null,
          activeTrips: res.activeTrips || [],
          recentTrips: res.recentTrips || res.activeTrips || [],
          recentVehicles: res.recentVehicles || []
        };
        var hash = JSON.stringify(nextSummary);
        var hasChanged = (hash !== state.lastSummaryHash);
        state.summary = nextSummary;
        state.lastSummaryHash = hash;
        try {
          localStorage.setItem(STORAGE_KEYS.SUMMARY_CACHE, hash);
        } catch (e) { }

        updateSyncStatusUI('ok');

        if (hasChanged || showSpinner || forceFresh) {
          renderAllDashboardViews();
          syncOpenOperationContextIfChanged();
        }
      })
      .catch(function () {
        updateSyncStatusUI('error');
        if (showSpinner) showToast('Không thể kết nối máy chủ, sẽ tự thử lại.', 'error');
      })
      .finally(function () {
        state.isSyncing = false;
        if (showSpinner) hideLoading();
        scheduleNextSync();
      });
  }

  function syncOpenOperationContextIfChanged() {
    if (!state.opContext || !state.opContext.vehicle) return;
    var openId = state.opContext.vehicle.ID_XE;
    var prevStatus = state.opContext.activeTrip ? state.opContext.activeTrip.TrangThai : '';
    var prevWeight = state.opContext.activeTrip ? state.opContext.activeTrip.TrongLuongHang : '';

    var latestActive = (state.summary.activeTrips || []).find(function (t) { return t.ID_XE === openId; });
    var nextStatus = latestActive ? latestActive.TrangThai : '';
    var nextWeight = latestActive ? latestActive.TrongLuongHang : '';

    // Nếu trạng thái hoặc trọng lượng Tally vừa thay đổi từ trạm khác -> tự cập nhật lại thẻ đang mở
    if (prevStatus !== nextStatus || prevWeight !== nextWeight) {
      var isEditingQuick = !el.opQuickEditBox.classList.contains('hidden');
      var isTypingTally = document.activeElement === el.opTallyWeightValue;
      var defaultOpName = getCurrentOperatorName();
      var isTypingCheckIn = el.inNhanVienNhapLieu && (
        document.activeElement === el.inNhanVienNhapLieu ||
        (el.inNhanVienNhapLieu.value.trim() !== '' && el.inNhanVienNhapLieu.value.trim() !== defaultOpName)
      );
      var hasForceTick = el.chkForceCheckIn.checked || el.chkForceCheckOut.checked;
      if (!isEditingQuick && !isTypingTally && !isTypingCheckIn && !hasForceTick) {
        lookupVehicleForCurrentRole(openId, true);
      }
    }
  }

  function renderTabContent(tabName) {
    if (tabName === 'live') {
      renderDashboardLists();
      renderLiveLogFeed();
      state.dirtyTabs.live = false;
    } else if (tabName === 'active') {
      renderActiveTable();
      state.dirtyTabs.active = false;
    } else if (tabName === 'vehicles') {
      filterLocalVehiclesDirectory();
      state.dirtyTabs.vehicles = false;
    } else if (tabName === 'logs') {
      renderLogsTable();
      state.dirtyTabs.logs = false;
    } else if (tabName === 'stats') {
      renderStatsDetail();
      state.dirtyTabs.stats = false;
    }
  }

  function filterLocalVehiclesDirectory() {
    var kw = el.vehicleSearchInput.value.trim().toUpperCase();
    var recent = state.summary.recentVehicles || [];
    if (!kw) {
      renderVehiclesTable(recent);
      return;
    }
    var filtered = recent.filter(function (v) {
      return String(v.ID_XE || '').toUpperCase().indexOf(kw) !== -1 ||
        String(v.BienSoDauKeo || '').toUpperCase().indexOf(kw) !== -1 ||
        String(v.BienSoRomooc || '').toUpperCase().indexOf(kw) !== -1 ||
        String(v.TenTaiXe || '').toUpperCase().indexOf(kw) !== -1 ||
        String(v.Seri || '').toUpperCase().indexOf(kw) !== -1 ||
        String(v.SeriRomooc || '').toUpperCase().indexOf(kw) !== -1 ||
        String(v.TenDoanXe || '').toUpperCase().indexOf(kw) !== -1 ||
        String(v.NhanVienNhapLieu || '').toUpperCase().indexOf(kw) !== -1;
    });
    renderVehiclesTable(filtered);
  }

  function renderAllDashboardViews() {
    var s = state.summary.stats;
    var inside = (Number(s.inPort) || 0) + (Number(s.waitingExit) || 0);

    el.kpiTotalInside.textContent = inside;
    el.kpiWaitingTally.textContent = s.inPort || 0;
    el.kpiWaitingExit.textContent = s.waitingExit || 0;
    el.kpiExitedToday.textContent = s.exitedToday || 0;
    el.kpiEnteredToday.textContent = s.enteredToday || 0;
    el.navActiveCount.textContent = state.summary.activeTrips.length;

    state.dirtyTabs.live = true;
    state.dirtyTabs.active = true;
    state.dirtyTabs.vehicles = true;
    state.dirtyTabs.logs = true;
    state.dirtyTabs.stats = true;

    renderTabContent(state.activeTab);
  }

  function renderDashboardLists() {
    var role = getEffectiveRole();
    var active = state.summary.activeTrips;
    var vehicles = state.summary.recentVehicles;

    var chips = [];
    if (role === 'TALLY') {
      chips = active.filter(function (t) { return t.TrangThai === STATUS_TRIP.IN_PORT; }).slice(0, 4);
      el.quickSampleChips.innerHTML = chips.map(function (t) {
        return '<button type="button" class="chip-btn" data-pick-id="' + escapeHtml(t.ID_XE) + '">' + escapeHtml(t.ID_XE) + ' (' + escapeHtml(t.BienSoDauKeo) + ')</button>';
      }).join('') || '<span class="muted">Không có xe chờ Tally</span>';
    } else {
      var readyExitChips = active.filter(function (t) { return t.TrangThai === STATUS_TRIP.WEIGHED; }).slice(0, 2);
      var seenChip = {};
      var combined = [];
      readyExitChips.forEach(function (t) {
        seenChip[t.ID_XE] = true;
        combined.push({ id: t.ID_XE, note: 'Ra: ' + (t.TrongLuongHang || t.BienSoDauKeo) });
      });
      vehicles.forEach(function (v) {
        if (combined.length < 4 && !seenChip[v.ID_XE]) {
          seenChip[v.ID_XE] = true;
          combined.push({ id: v.ID_XE, note: v.BienSoDauKeo });
        }
      });
      el.quickSampleChips.innerHTML = combined.map(function (item) {
        return '<button type="button" class="chip-btn" data-pick-id="' + escapeHtml(item.id) + '">' + escapeHtml(item.id) + ' (' + escapeHtml(item.note) + ')</button>';
      }).join('') || '<span class="muted">Chưa có xe đăng ký</span>';
    }

    el.quickSampleChips.querySelectorAll('[data-pick-id]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        lookupVehicleForCurrentRole(btn.getAttribute('data-pick-id'));
      });
    });

    if (role === 'TALLY') {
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
          '<div class="quick-row-sub">' + escapeHtml(t.ID_XE) + ' • ' + escapeHtml(t.LoaiHang) + ' • Vào ' + escapeHtml(shortTime(t.ThoiGianVao)) + '</div>' +
          '</div>' +
          '</div>' +
          '<button type="button" class="btn btn-outline-primary btn-sm" data-pick-id="' + escapeHtml(t.ID_XE) + '">Nhập trọng lượng</button>' +
          '</div>'
        );
      }).join('');

      el.quickActionList.querySelectorAll('[data-pick-id]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          lookupVehicleForCurrentRole(btn.getAttribute('data-pick-id'));
        });
      });
    } else {
      var readyOut = active.filter(function (t) { return t.TrangThai === STATUS_TRIP.WEIGHED; });
      var htmlBlocks = [];

      if (readyOut.length > 0) {
        htmlBlocks.push('<div class="quick-group-title">Đã cân Tally • Sẵn sàng ra cổng (' + readyOut.length + ')</div>');
        htmlBlocks.push(readyOut.slice(0, 4).map(function (t) {
          return (
            '<div class="quick-row">' +
            '<div class="quick-row-left">' +
            '<span class="avatar-circle av-green">RA</span>' +
            '<div>' +
            '<div class="quick-row-title">' + escapeHtml(t.BienSoDauKeo) + ' • ' + escapeHtml(t.TenTaiXe) + '</div>' +
            '<div class="quick-row-sub">' + escapeHtml(t.ID_XE) + ' • ' + escapeHtml(t.LoaiHang) + ' • Tally: <strong>' + escapeHtml(t.TrongLuongHang) + '</strong></div>' +
            '</div>' +
            '</div>' +
            '<div class="btn-row">' +
            '<button type="button" class="btn btn-outline btn-sm" data-pick-id="' + escapeHtml(t.ID_XE) + '">Chi tiết</button>' +
            '<button type="button" class="btn btn-success btn-sm" data-quick-out="' + escapeHtml(t.ID_XE) + '" data-quick-trip="' + escapeHtml(t.MaChuyen) + '">Cho ra</button>' +
            '</div>' +
            '</div>'
          );
        }).join(''));
      }

      if (vehicles.length > 0) {
        htmlBlocks.push('<div class="quick-group-title">Hồ sơ xe đăng ký gần đây</div>');
        htmlBlocks.push(vehicles.slice(0, 5).map(function (v) {
          return (
            '<div class="quick-row">' +
            '<div class="quick-row-left">' +
            '<span class="avatar-circle">XE</span>' +
            '<div>' +
            '<div class="quick-row-title">' + escapeHtml(v.BienSoDauKeo) + ' • ' + escapeHtml(v.TenTaiXe) + '</div>' +
            '<div class="quick-row-sub">' + escapeHtml(v.ID_XE) + ' • ' + escapeHtml(v.LoaiHang) + ' • Hạn ' + escapeHtml(v.NgayHetHan) + '</div>' +
            '</div>' +
            '</div>' +
            '<div class="btn-row">' +
            '<button type="button" class="btn btn-outline btn-sm" data-pick-id="' + escapeHtml(v.ID_XE) + '">Kiểm tra</button>' +
            '<button type="button" class="btn btn-outline-primary btn-sm" data-show-qr="' + escapeHtml(v.ID_XE) + '">QR</button>' +
            '</div>' +
            '</div>'
          );
        }).join(''));
      }

      if (htmlBlocks.length === 0) {
        el.quickActionList.innerHTML = '<p class="muted">Chưa có hồ sơ xe nào. Bấm "+ Đăng ký xe & Cấp QR" để tạo.</p>';
        return;
      }

      el.quickActionList.innerHTML = htmlBlocks.join('');

      el.quickActionList.querySelectorAll('[data-quick-out]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          quickCheckOutFromList(btn.getAttribute('data-quick-out'), btn.getAttribute('data-quick-trip'));
        });
      });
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
      el.liveLogFeed.innerHTML = '<p class="muted">Chưa có sự kiện nào phù hợp.</p>';
      return;
    }

    el.liveLogFeed.innerHTML = rows.slice(0, 25).map(function (t) {
      var dotClass = '';
      var actionLabel = 'vào cảng';
      var timeStr = shortTime(t.ThoiGianVao);

      if (t.TrangThai === STATUS_TRIP.WEIGHED) {
        dotClass = 'dot-tally';
        actionLabel = 'đã Tally (' + t.TrongLuongHang + ')';
        timeStr = shortTime(t.ThoiGianTally || t.ThoiGianVao);
      } else if (t.TrangThai === STATUS_TRIP.EXITED) {
        dotClass = 'dot-exit';
        actionLabel = 'đã ra cổng' + (t.TrongLuongHang ? ' (' + t.TrongLuongHang + ')' : '');
        timeStr = shortTime(t.ThoiGianRa || t.ThoiGianVao);
      }

      return (
        '<div class="tl-item">' +
        '<span class="tl-dot ' + dotClass + '"></span>' +
        '<div class="tl-main">' +
        '<strong>' + escapeHtml(t.BienSoDauKeo) + ' • ' + escapeHtml(actionLabel) + '</strong>' +
        '<small>' + escapeHtml(t.ID_XE) + ' • ' + escapeHtml(t.TenTaiXe) + ' • ' + escapeHtml(t.LoaiHang) + '</small>' +
        '</div>' +
        '<span class="tl-time">' + escapeHtml(timeStr) + '</span>' +
        '</div>'
      );
    }).join('');
  }

  function renderActiveTable() {
    var list = state.summary.activeTrips || [];
    var role = getEffectiveRole();
    if (list.length === 0) {
      el.activeTableBody.innerHTML = '<tr><td colspan="9" class="muted td-empty">Hiện không có xe nào trong cảng.</td></tr>';
      return;
    }

    el.activeTableBody.innerHTML = list.map(function (t) {
      var badge = t.TrangThai === STATUS_TRIP.WEIGHED
        ? '<span class="badge badge-success">ĐÃ CÂN CHỜ RA</span>'
        : '<span class="badge badge-warning">ĐANG TRONG CẢNG</span>';
      var actionLabel = role === 'TALLY'
        ? 'Cân Tally'
        : (t.TrangThai === STATUS_TRIP.WEIGHED ? 'Cho ra / Xem' : 'Xem / Sửa');
      return (
        '<tr>' +
        '<td data-label="ID_XE"><strong>' + escapeHtml(t.ID_XE) + '</strong></td>' +
        '<td data-label="Đầu kéo / Rơ-moóc">' + escapeHtml(t.BienSoDauKeo) + (t.BienSoRomooc ? ' / ' + escapeHtml(t.BienSoRomooc) : '') + '</td>' +
        '<td data-label="Tài xế">' + escapeHtml(t.TenTaiXe) + '</td>' +
        '<td data-label="Loại hàng">' + escapeHtml(t.LoaiHang) + '</td>' +
        '<td data-label="Giờ vào">' + escapeHtml(t.ThoiGianVao) + '</td>' +
        '<td data-label="Trọng lượng Tally"><strong>' + escapeHtml(t.TrongLuongHang || '-') + '</strong></td>' +
        '<td data-label="NV nhập liệu">' + escapeHtml(t.NhanVienNhapLieu || '-') + '</td>' +
        '<td data-label="Trạng thái">' + badge + '</td>' +
        '<td data-label="Thao tác" class="td-actions"><button type="button" class="btn btn-outline-primary btn-sm" data-pick-tab-id="' + escapeHtml(t.ID_XE) + '">' + actionLabel + '</button></td>' +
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
    var isSecurity = (getEffectiveRole() === 'BAO_VE');
    if (list.length === 0) {
      el.vehiclesTableBody.innerHTML = '<tr><td colspan="8" class="muted td-empty">Chưa có dữ liệu xe.</td></tr>';
      return;
    }

    el.vehiclesTableBody.innerHTML = list.map(function (v) {
      var badge = v.TrangThaiHoso === 'Hợp lệ'
        ? '<span class="badge badge-success">Hợp lệ</span>'
        : '<span class="badge badge-danger">' + escapeHtml(v.TrangThaiHoso) + '</span>';
      return (
        '<tr>' +
        '<td data-label="ID_XE"><strong>' + escapeHtml(v.ID_XE) + '</strong>' + (v.Seri ? '<br/><small class="muted">Seri: ' + escapeHtml(v.Seri) + '</small>' : '') + '</td>' +
        '<td data-label="Đầu kéo / Rơ-moóc">' + escapeHtml(v.BienSoDauKeo) + (v.BienSoRomooc ? ' / ' + escapeHtml(v.BienSoRomooc) : '') + '</td>' +
        '<td data-label="Tài xế / GPLX">' + escapeHtml(v.TenTaiXe) + '<br/><small class="muted">' + escapeHtml(v.SoGPLX) + '</small></td>' +
        '<td data-label="Đoàn xe">' + escapeHtml(v.TenDoanXe || '-') + (v.NhanVienNhapLieu ? '<br/><small class="muted">NV: ' + escapeHtml(v.NhanVienNhapLieu) + '</small>' : '') + '</td>' +
        '<td data-label="Loại hàng">' + escapeHtml(v.LoaiHang) + (v.KhoiLuongHangHoaXepLenXe ? '<br/><small class="muted">Xếp: ' + escapeHtml(v.KhoiLuongHangHoaXepLenXe) + '</small>' : '') + '</td>' +
        '<td data-label="Hạn vào cảng">' + escapeHtml(v.NgayHetHan) + '</td>' +
        '<td data-label="Hồ sơ">' + badge + '</td>' +
        '<td data-label="Thao tác" class="td-actions">' +
        '<div class="btn-row">' +
        (isSecurity
          ? '<button type="button" class="btn btn-outline btn-sm" data-dir-edit="' + escapeHtml(v.ID_XE) + '">Xem / Sửa</button>' +
          '<button type="button" class="btn btn-outline-primary btn-sm" data-dir-qr="' + escapeHtml(v.ID_XE) + '">Mã QR</button>'
          : '<button type="button" class="btn btn-outline btn-sm" data-dir-pick="' + escapeHtml(v.ID_XE) + '">Tra cứu</button>') +
        '</div>' +
        '</td>' +
        '</tr>'
      );
    }).join('');

    el.vehiclesTableBody.querySelectorAll('[data-dir-qr]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        openVehicleQrModal(btn.getAttribute('data-dir-qr'));
      });
    });
    el.vehiclesTableBody.querySelectorAll('[data-dir-edit]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        switchNavTab('live');
        lookupVehicleForCurrentRole(btn.getAttribute('data-dir-edit'), false, true);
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
      el.logsTableBody.innerHTML = '<tr><td colspan="11" class="muted td-empty">Chưa có nhật ký chuyến nào.</td></tr>';
      return;
    }

    el.logsTableBody.innerHTML = list.map(function (t) {
      var badgeClass = t.TrangThai === STATUS_TRIP.EXITED ? 'badge-info' : (t.TrangThai === STATUS_TRIP.WEIGHED ? 'badge-success' : 'badge-warning');
      return (
        '<tr>' +
        '<td data-label="Mã chuyến">' + escapeHtml(t.MaChuyen) + '</td>' +
        '<td data-label="ID_XE"><strong>' + escapeHtml(t.ID_XE) + '</strong></td>' +
        '<td data-label="Biển số">' + escapeHtml(t.BienSoDauKeo) + '</td>' +
        '<td data-label="Tài xế">' + escapeHtml(t.TenTaiXe) + '</td>' +
        '<td data-label="Loại hàng">' + escapeHtml(t.LoaiHang) + '</td>' +
        '<td data-label="Giờ vào">' + escapeHtml(t.ThoiGianVao) + '</td>' +
        '<td data-label="Giờ Tally">' + escapeHtml(t.ThoiGianTally || '-') + '</td>' +
        '<td data-label="Trọng lượng"><strong>' + escapeHtml(t.TrongLuongHang || '-') + '</strong></td>' +
        '<td data-label="Giờ ra">' + escapeHtml(t.ThoiGianRa || '-') + '</td>' +
        '<td data-label="NV nhập liệu">' + escapeHtml(t.NhanVienNhapLieu || '-') + '</td>' +
        '<td data-label="Trạng thái"><span class="badge ' + badgeClass + '">' + escapeHtml(t.TrangThai) + '</span></td>' +
        '</tr>'
      );
    }).join('');
  }

  function buildFallbackAnalytics() {
    var now = new Date();
    var dailySeries = [];
    var dailyMap = {};
    for (var d = 6; d >= 0; d--) {
      var dt = new Date(now.getTime() - d * 86400000);
      var key = formatDateIso(dt);
      var bucket = { date: key, label: key.slice(8, 10) + '/' + key.slice(5, 7), entered: 0, exited: 0, tonnage: 0 };
      dailySeries.push(bucket);
      dailyMap[key] = bucket;
    }
    var cargoMap = {};
    (state.summary.recentTrips || []).forEach(function (t) {
      var dIn = String(t.ThoiGianVao || '').slice(0, 10);
      var dTally = String(t.ThoiGianTally || '').slice(0, 10);
      var dOut = String(t.ThoiGianRa || '').slice(0, 10);
      if (dailyMap[dIn]) dailyMap[dIn].entered++;
      if (t.TrangThai === STATUS_TRIP.EXITED && dailyMap[dOut]) dailyMap[dOut].exited++;
      var wStr = String(t.TrongLuongHang || '').toLowerCase().replace(',', '.');
      var m = wStr.match(/([0-9]+(?:\.[0-9]+)?)/);
      var tons = m ? (wStr.indexOf('kg') !== -1 ? parseFloat(m[1]) / 1000 : parseFloat(m[1])) : 0;
      if (tons > 0 && dailyMap[dTally]) dailyMap[dTally].tonnage = Math.round((dailyMap[dTally].tonnage + tons) * 100) / 100;
      var cName = t.LoaiHang || 'Khác';
      if (!cargoMap[cName]) cargoMap[cName] = { name: cName, count: 0, tonnage: 0 };
      cargoMap[cName].count++;
      cargoMap[cName].tonnage = Math.round((cargoMap[cName].tonnage + tons) * 100) / 100;
    });
    var cargoStats = Object.keys(cargoMap).map(function (k) { return cargoMap[k]; }).sort(function (a, b) { return b.count - a.count; });
    return { dailySeries: dailySeries, cargoStats: cargoStats.slice(0, 6) };
  }

  function renderStatsDetail() {
    var s = state.summary.stats || {};
    var analytics = state.summary.analytics || buildFallbackAnalytics();
    var series = analytics.dailySeries || [];

    el.statsDetailGrid.innerHTML = [
      ['Tổng xe đã đăng ký', s.totalVehicles || 0, 'Hồ sơ trong DANH_SACH_XE'],
      ['Đang chờ Tally', s.inPort || 0, 'Trạng thái DANG_TRONG_CANG'],
      ['Đã cân chờ ra', s.waitingExit || 0, 'Trạng thái DA_CAN_CHO_RA'],
      ['Lượt vào / ra hôm nay', (s.enteredToday || 0) + ' / ' + (s.exitedToday || 0), 'Ghi nhận trong ngày'],
      ['Sản lượng Tally hôm nay', (s.tonnageToday || 0) + ' Tấn', '7 ngày: ' + (s.tonnage7d || 0) + ' Tấn']
    ].map(function (item) {
      return '<div class="kpi-tile"><div class="kpi-head"><span>' + item[0] + '</span></div><div class="kpi-val-row"><strong>' + item[1] + '</strong></div><div class="muted" style="font-size:0.78rem;margin-top:4px;">' + item[2] + '</div></div>';
    }).join('');

    // 1. Biểu đồ lưu lượng xe 7 ngày
    var mode = state.trafficChartMode || 'entered';
    var lines = [];
    if (mode === 'entered' || mode === 'both') {
      lines.push({
        key: 'entered',
        label: 'Vào cảng',
        color: '#0ea5e9',
        gradId: 'gradEntered',
        values: series.map(function (d) { return d.entered || 0; })
      });
    }
    if (mode === 'exited' || mode === 'both') {
      lines.push({
        key: 'exited',
        label: 'Ra cổng',
        color: '#10b981',
        gradId: 'gradExited',
        values: series.map(function (d) { return d.exited || 0; })
      });
    }
    renderSvgAreaChart(el.trafficAreaChart, series.map(function (d) { return d.label; }), lines, 'lượt');

    // 2. Biểu đồ sản lượng Tally (Tấn) 7 ngày
    renderSvgAreaChart(el.tonnageAreaChart, series.map(function (d) { return d.label; }), [
      {
        key: 'tonnage',
        label: 'Sản lượng',
        color: '#6366f1',
        gradId: 'gradTonnage',
        values: series.map(function (d) { return d.tonnage || 0; })
      }
    ], 'Tấn');

    // 3. Cơ cấu loại hàng
    var cargos = analytics.cargoStats || [];
    if (cargos.length === 0) {
      el.cargoBreakdownChart.innerHTML = '<p class="muted">Chưa có dữ liệu chuyến hàng.</p>';
    } else {
      var maxCount = Math.max.apply(null, cargos.map(function (c) { return c.count || 1; })) || 1;
      el.cargoBreakdownChart.innerHTML = cargos.map(function (c) {
        var pct = Math.max(6, Math.round((c.count / maxCount) * 100));
        return (
          '<div class="cargo-bar-row">' +
          '<div class="cargo-bar-meta">' +
          '<span>' + escapeHtml(c.name) + '</span>' +
          '<span>' + c.count + ' chuyến' + (c.tonnage > 0 ? ' • ' + c.tonnage + ' Tấn' : '') + '</span>' +
          '</div>' +
          '<div class="cargo-bar-track"><div class="cargo-bar-fill" style="width:' + pct + '%"></div></div>' +
          '</div>'
        );
      }).join('');
    }
  }

  function formatChartTick(v) {
    if (v >= 1000) return (v / 1000).toFixed(1).replace('.0', '') + 'K';
    return String(Math.round(v * 10) / 10);
  }

  function renderSvgAreaChart(container, labels, seriesList, unitLabel) {
    if (!container) return;
    if (!labels || labels.length === 0) {
      container.innerHTML = '<p class="muted">Chưa có dữ liệu biểu đồ.</p>';
      return;
    }

    var w = 720;
    var h = 220;
    var padL = 42;
    var padR = 16;
    var padT = 18;
    var padB = 30;
    var plotW = w - padL - padR;
    var plotH = h - padT - padB;

    var allVals = [];
    seriesList.forEach(function (s) { allVals = allVals.concat(s.values); });
    var rawMax = Math.max.apply(null, allVals.concat([0]));
    var yMax = rawMax <= 0 ? 4 : (rawMax <= 4 ? 4 : Math.ceil(rawMax * 1.15));
    var yMid = yMax / 2;

    var stepX = labels.length > 1 ? plotW / (labels.length - 1) : plotW / 2;
    var xAt = function (idx) { return labels.length > 1 ? padL + idx * stepX : padL + plotW / 2; };
    var yAt = function (val) { return padT + plotH - (val / yMax) * plotH; };

    var defs = seriesList.map(function (s) {
      return (
        '<linearGradient id="' + s.gradId + '" x1="0" y1="0" x2="0" y2="1">' +
        '<stop offset="0%" stop-color="' + s.color + '" stop-opacity="0.28" />' +
        '<stop offset="100%" stop-color="' + s.color + '" stop-opacity="0.01" />' +
        '</linearGradient>'
      );
    }).join('');

    var gridHtml =
      '<line class="chart-grid-line" x1="' + padL + '" y1="' + padT + '" x2="' + (w - padR) + '" y2="' + padT + '" />' +
      '<line class="chart-grid-line" x1="' + padL + '" y1="' + (padT + plotH / 2) + '" x2="' + (w - padR) + '" y2="' + (padT + plotH / 2) + '" />' +
      '<line class="chart-grid-line" x1="' + padL + '" y1="' + (padT + plotH) + '" x2="' + (w - padR) + '" y2="' + (padT + plotH) + '" />' +
      '<text class="chart-axis-text" x="4" y="' + (padT + 4) + '">' + formatChartTick(yMax) + '</text>' +
      '<text class="chart-axis-text" x="4" y="' + (padT + plotH / 2 + 4) + '">' + formatChartTick(yMid) + '</text>' +
      '<text class="chart-axis-text" x="4" y="' + (padT + plotH + 4) + '">0</text>';

    var xLabelsHtml = labels.map(function (lbl, idx) {
      return '<text class="chart-axis-text" text-anchor="middle" x="' + xAt(idx) + '" y="' + (h - 6) + '">' + escapeHtml(lbl) + '</text>';
    }).join('');

    var pathsHtml = seriesList.map(function (s) {
      var pts = s.values.map(function (v, idx) { return { x: xAt(idx), y: yAt(v) }; });
      var lineD = pts.map(function (p, i) { return (i === 0 ? 'M' : 'L') + p.x.toFixed(1) + ',' + p.y.toFixed(1); }).join(' ');
      var areaD = lineD + ' L' + pts[pts.length - 1].x.toFixed(1) + ',' + (padT + plotH) + ' L' + pts[0].x.toFixed(1) + ',' + (padT + plotH) + ' Z';
      var dots = pts.map(function (p) {
        return '<circle cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="3.5" fill="' + s.color + '" />';
      }).join('');
      return (
        '<path d="' + areaD + '" fill="url(#' + s.gradId + ')" />' +
        '<path d="' + lineD + '" fill="none" stroke="' + s.color + '" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" />' +
        dots
      );
    }).join('');

    var hitZones = labels.map(function (lbl, idx) {
      var x = xAt(idx);
      var zoneW = Math.max(24, stepX);
      return '<rect x="' + (x - zoneW / 2) + '" y="' + padT + '" width="' + zoneW + '" height="' + plotH + '" fill="transparent" data-chart-idx="' + idx + '" />';
    }).join('');

    container.innerHTML =
      '<div class="chart-tooltip"></div>' +
      '<svg class="area-chart-svg" viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none">' +
      '<defs>' + defs + '</defs>' +
      gridHtml +
      xLabelsHtml +
      pathsHtml +
      '<line class="chart-hover-line" x1="0" y1="' + padT + '" x2="0" y2="' + (padT + plotH) + '" />' +
      hitZones +
      '</svg>';

    var tooltip = container.querySelector('.chart-tooltip');
    var hoverLine = container.querySelector('.chart-hover-line');

    container.querySelectorAll('[data-chart-idx]').forEach(function (rect) {
      rect.addEventListener('mouseenter', function () {
        var idx = parseInt(rect.getAttribute('data-chart-idx'), 10);
        var x = xAt(idx);
        hoverLine.setAttribute('x1', x);
        hoverLine.setAttribute('x2', x);
        hoverLine.style.opacity = '1';

        var parts = seriesList.map(function (s) {
          return s.label + ': ' + s.values[idx] + ' ' + unitLabel;
        });
        tooltip.textContent = labels[idx] + ' • ' + parts.join(' | ');
        tooltip.classList.add('visible');
      });
    });

    container.addEventListener('mouseleave', function () {
      hoverLine.style.opacity = '0';
      tooltip.classList.remove('visible');
    });
  }

  // ==========================================================================
  // DRIVER PORTAL RENDERING (THẺ ĐIỆN TỬ, NHẬT KÝ & THỐNG KÊ CÁ NHÂN)
  // ==========================================================================
  function renderDriverPortalViews() {
    var p = state.driverPortal;
    if (!p || !p.vehicle) return;
    var v = p.vehicle;
    var trip = p.activeTrip;
    var st = p.stats || {};

    // 1. Banner trạng thái chuyến hiện tại
    if (p.isLocked) {
      setAlertBox(el.driverLiveStatusBanner, 'danger', 'HỒ SƠ XE ĐANG BỊ KHÓA — Vui lòng liên hệ Ban điều hành cảng.');
    } else if (p.isExpired) {
      setAlertBox(el.driverLiveStatusBanner, 'danger', 'THẺ ĐÃ HẾT HẠN VÀO CẢNG (Hạn: ' + (v.NgayHetHan || '-') + ') — Vui lòng gia hạn tại quầy Bảo vệ.');
    } else if (trip && trip.TrangThai === STATUS_TRIP.WEIGHED) {
      setAlertBox(el.driverLiveStatusBanner, 'success', 'ĐÃ CÂN TALLY (' + (trip.TrongLuongHang || '-') + ') — Xe có thể xuất trình thẻ QR cho Bảo vệ để ra cổng.');
    } else if (trip && trip.TrangThai === STATUS_TRIP.IN_PORT) {
      setAlertBox(el.driverLiveStatusBanner, 'warning', 'XE ĐANG TRONG CẢNG — Đang chờ cập nhật trọng lượng Tally (Vào lúc ' + (trip.ThoiGianVao || '-') + ').');
    } else {
      setAlertBox(el.driverLiveStatusBanner, 'success', 'THẺ HỢP LỆ — Xuất trình mã QR bên dưới cho Bảo vệ để nhận chuyến mới.');
    }

    // 2. Thẻ điện tử QR (chỉ vẽ lại QR khi đổi ID_XE để tránh nháy khi polling 1s)
    el.driverCardIdXe.textContent = v.ID_XE;
    if (state.lastDriverQrId !== v.ID_XE) {
      state.lastDriverQrId = v.ID_XE;
      el.driverQrBox.innerHTML = '';
      if (typeof QRCode !== 'undefined') {
        new QRCode(el.driverQrBox, {
          text: v.ID_XE,
          width: 190,
          height: 190,
          colorDark: '#000000',
          colorLight: '#ffffff',
          correctLevel: QRCode.CorrectLevel.H
        });
      } else {
        el.driverQrBox.textContent = v.ID_XE;
      }
    }

    el.driverCardInfoGrid.innerHTML = [
      ['BIỂN SỐ ĐẦU KÉO', v.BienSoDauKeo],
      ['BIỂN SỐ RƠ-MOÓC', v.BienSoRomooc || '-'],
      ['TÀI XẾ', v.TenTaiXe],
      ['ĐOÀN XE / ĐƠN VỊ', v.TenDoanXe || '-'],
      ['LOẠI HÀNG', v.LoaiHang],
      ['NGÀY CẤP PHIẾU', v.NgayVao]
    ].map(function (item) {
      return '<div class="print-info-cell"><span>' + escapeHtml(item[0]) + '</span><strong>' + escapeHtml(item[1] || '-') + '</strong></div>';
    }).join('');

    el.driverCardExpiry.textContent = v.NgayHetHan || '-';
    el.driverCardExpiryBox.classList.toggle('expired', Boolean(p.isExpired || p.isLocked));
    if (el.driverFullProfileGrid) {
      el.driverFullProfileGrid.innerHTML = buildInfoGrid(getVehicleDetailPairs(v, trip));
    }

    // 3. Nhật ký cá nhân
    el.driverLogsSubtitle.textContent = 'Lịch sử ra vào của xe ' + v.BienSoDauKeo + ' (' + v.ID_XE + ')';
    var trips = p.trips || [];
    if (trips.length === 0) {
      el.driverLogsTableBody.innerHTML = '<tr><td colspan="7" class="muted td-empty">Xe chưa có lượt ra vào nào.</td></tr>';
    } else {
      el.driverLogsTableBody.innerHTML = trips.map(function (t) {
        var badgeClass = t.TrangThai === STATUS_TRIP.EXITED ? 'badge-info' : (t.TrangThai === STATUS_TRIP.WEIGHED ? 'badge-success' : 'badge-warning');
        return (
          '<tr>' +
          '<td data-label="Mã chuyến">' + escapeHtml(t.MaChuyen) + '</td>' +
          '<td data-label="Loại hàng">' + escapeHtml(t.LoaiHang) + '</td>' +
          '<td data-label="Giờ vào">' + escapeHtml(t.ThoiGianVao) + '</td>' +
          '<td data-label="Giờ Tally">' + escapeHtml(t.ThoiGianTally || '-') + '</td>' +
          '<td data-label="Trọng lượng"><strong>' + escapeHtml(t.TrongLuongHang || '-') + '</strong></td>' +
          '<td data-label="Giờ ra">' + escapeHtml(t.ThoiGianRa || '-') + '</td>' +
          '<td data-label="Trạng thái"><span class="badge ' + badgeClass + '">' + escapeHtml(t.TrangThai) + '</span></td>' +
          '</tr>'
        );
      }).join('');
    }

    // 4. Thống kê & Biểu đồ cá nhân
    var curLabel = st.currentStatus === STATUS_TRIP.WEIGHED
      ? 'Đã cân chờ ra'
      : (st.currentStatus === STATUS_TRIP.IN_PORT ? 'Đang trong cảng' : 'Ngoài cảng');

    el.driverStatsGrid.innerHTML = [
      ['Tổng chuyến của tôi', st.totalTrips || 0, 'Tất cả lượt vào cảng'],
      ['Chuyến đã hoàn thành', st.completedTrips || 0, 'Đã qua cổng ra (DA_RA_CONG)'],
      ['Tổng sản lượng đã chở', (st.totalTonnage || 0) + ' Tấn', '7 ngày gần nhất: ' + (st.tonnage7d || 0) + ' Tấn'],
      ['Trạng thái hiện tại', curLabel, v.BienSoDauKeo]
    ].map(function (item) {
      return '<div class="kpi-tile"><div class="kpi-head"><span>' + item[0] + '</span></div><div class="kpi-val-row"><strong>' + item[1] + '</strong></div><div class="muted" style="font-size:0.78rem;margin-top:4px;">' + item[2] + '</div></div>';
    }).join('');

    var series = p.dailySeries || [];
    renderSvgAreaChart(el.driverTripsAreaChart, series.map(function (d) { return d.label; }), [
      { key: 'trips', label: 'Số chuyến', color: '#0ea5e9', gradId: 'gradDriverTrips', values: series.map(function (d) { return d.trips || 0; }) }
    ], 'chuyến');

    renderSvgAreaChart(el.driverTonnageAreaChart, series.map(function (d) { return d.label; }), [
      { key: 'tonnage', label: 'Sản lượng', color: '#10b981', gradId: 'gradDriverTonnage', values: series.map(function (d) { return d.tonnage || 0; }) }
    ], 'Tấn');
  }

  // ==========================================================================
  // VEHICLE LOOKUP & ROLE WORKFLOWS
  // ==========================================================================
  function getVehicleDetailPairs(v, trip) {
    var tractor = (trip && trip.BienSoDauKeo) ? trip.BienSoDauKeo : v.BienSoDauKeo;
    var trailer = (trip && trip.BienSoRomooc !== undefined && trip.BienSoRomooc !== '') ? trip.BienSoRomooc : v.BienSoRomooc;
    var driver = (trip && trip.TenTaiXe) ? trip.TenTaiXe : v.TenTaiXe;
    var cargo = (trip && trip.LoaiHang) ? trip.LoaiHang : v.LoaiHang;

    var pairs = [
      ['ID_XE', v.ID_XE],
      ['Trạng thái hồ sơ', v.TrangThaiHoso],
      ['Ngày vào lần đầu', v.NgayVao],
      ['Ngày hết hạn vào cảng', v.NgayHetHan],
      ['Nhân viên nhập liệu', v.NhanVienNhapLieu],
      ['Biển số đầu kéo', tractor],
      ['Biển số sơ-mi rơ-moóc', trailer],
      ['Seri', v.Seri],
      ['Seri-Rơ mooc', v.SeriRomooc],
      ['Họ tên tài xế', driver],
      ['Số GPLX', v.SoGPLX],
      ['Họ tên phụ xe', v.TenPhuXe],
      ['CCCD phụ xe', v.CCCDPhuXe],
      ['Tên đoàn xe / Đơn vị', v.TenDoanXe],
      ['Loại hàng', cargo],
      ['Khối lượng hàng hóa', v.KhoiLuongHangHoa],
      ['Khối lượng hàng hóa-Rơ mooc', v.KhoiLuongHangHoaRomooc],
      ['Khối lượng bản thân', v.KhoiLuongBanThan],
      ['Khối lượng bản thân-Rơ mooc', v.KhoiLuongBanThanRomooc],
      ['KL hàng được phép chuyên chở', v.KhoiLuongHangHoaDuocPhepChuyenCho],
      ['KL hàng hóa xếp lên xe', v.KhoiLuongHangHoaXepLenXe]
    ];

    if (trip) {
      pairs.push(['Mã chuyến hiện tại', trip.MaChuyen]);
      pairs.push(['Trạng thái chuyến', trip.TrangThai]);
      pairs.push(['Giờ vào cổng', trip.ThoiGianVao]);
      if (trip.NhanVienNhapLieu) pairs.push(['NV nhập liệu (chuyến này)', trip.NhanVienNhapLieu]);
      if (trip.ThoiGianTally) pairs.push(['Giờ Tally', trip.ThoiGianTally]);
      if (trip.TrongLuongHang) pairs.push(['Trọng lượng Tally', trip.TrongLuongHang]);
      if (trip.GhiChuTally) pairs.push(['Ghi chú Tally', trip.GhiChuTally]);
    }

    pairs.push(['Ghi chú', v.GhiChu, true]);
    return pairs;
  }

  function populateQuickEditForm(v) {
    el.qeBienSoDauKeo.value = v.BienSoDauKeo || '';
    el.qeBienSoRomooc.value = v.BienSoRomooc || '';
    el.qeTenTaiXe.value = v.TenTaiXe || '';
    el.qeSoGPLX.value = v.SoGPLX || '';
    el.qeTenPhuXe.value = v.TenPhuXe || '';
    el.qeCCCDPhuXe.value = v.CCCDPhuXe || '';
    el.qeTenDoanXe.value = v.TenDoanXe || '';
    el.qeLoaiHang.value = v.LoaiHang || '';
    el.qeNgayVao.value = v.NgayVao || '';
    el.qeNgayHetHan.value = v.NgayHetHan || '';
    el.qeTrangThaiHoso.value = (v.TrangThaiHoso === 'Khóa') ? 'Khóa' : 'Hợp lệ';
    el.qeNhanVienNhapLieu.value = v.NhanVienNhapLieu || '';
    el.qeSeri.value = v.Seri || '';
    el.qeSeriRomooc.value = v.SeriRomooc || '';
    el.qeKhoiLuongHangHoa.value = v.KhoiLuongHangHoa || '';
    el.qeKhoiLuongHangHoaRomooc.value = v.KhoiLuongHangHoaRomooc || '';
    el.qeKhoiLuongBanThan.value = v.KhoiLuongBanThan || '';
    el.qeKhoiLuongBanThanRomooc.value = v.KhoiLuongBanThanRomooc || '';
    el.qeKhoiLuongHangHoaDuocPhepChuyenCho.value = v.KhoiLuongHangHoaDuocPhepChuyenCho || '';
    el.qeKhoiLuongHangHoaXepLenXe.value = v.KhoiLuongHangHoaXepLenXe || '';
    el.qeGhiChu.value = v.GhiChu || '';
  }

  function collectQuickEditFormPayload() {
    return {
      BienSoDauKeo: el.qeBienSoDauKeo.value.trim().toUpperCase(),
      BienSoRomooc: el.qeBienSoRomooc.value.trim().toUpperCase(),
      TenTaiXe: el.qeTenTaiXe.value.trim(),
      SoGPLX: el.qeSoGPLX.value.trim(),
      TenPhuXe: el.qeTenPhuXe.value.trim(),
      CCCDPhuXe: el.qeCCCDPhuXe.value.trim(),
      TenDoanXe: el.qeTenDoanXe.value.trim(),
      LoaiHang: el.qeLoaiHang.value.trim(),
      NgayVao: el.qeNgayVao.value,
      NgayHetHan: el.qeNgayHetHan.value,
      TrangThaiHoso: el.qeTrangThaiHoso.value,
      NhanVienNhapLieu: el.qeNhanVienNhapLieu.value.trim(),
      Seri: el.qeSeri.value.trim(),
      SeriRomooc: el.qeSeriRomooc.value.trim(),
      KhoiLuongHangHoa: el.qeKhoiLuongHangHoa.value.trim(),
      KhoiLuongHangHoaRomooc: el.qeKhoiLuongHangHoaRomooc.value.trim(),
      KhoiLuongBanThan: el.qeKhoiLuongBanThan.value.trim(),
      KhoiLuongBanThanRomooc: el.qeKhoiLuongBanThanRomooc.value.trim(),
      KhoiLuongHangHoaDuocPhepChuyenCho: el.qeKhoiLuongHangHoaDuocPhepChuyenCho.value.trim(),
      KhoiLuongHangHoaXepLenXe: el.qeKhoiLuongHangHoaXepLenXe.value.trim(),
      GhiChu: el.qeGhiChu.value.trim()
    };
  }

  function clearOperationPanel() {
    state.opContext = null;
    el.operationResultArea.classList.add('hidden');
    el.opTallySuccessBanner.classList.add('hidden');
    el.opSecurityControls.classList.add('hidden');
    el.opSecurityInSection.classList.add('hidden');
    el.opSecurityOutSection.classList.add('hidden');
    el.opTallyControls.classList.add('hidden');
    el.opTallyHighlight.classList.add('hidden');
    el.opQuickEditBox.classList.add('hidden');
  }

  function lookupVehicleForCurrentRole(rawId, silent, openEditAfter) {
    var idXe = normalizeCode(rawId);
    if (!idXe) {
      if (!silent) showToast('Vui lòng quét QR hoặc nhập mã ID_XE.', 'warning');
      return;
    }

    el.mainCodeInput.value = idXe;
    if (!silent) {
      clearOperationPanel();
      showLoading('Đang kiểm tra xe ' + idXe + ' trên Google Sheets...');
    }

    apiGet('getVehicle', { idXe: idXe })
      .then(function (res) {
        if (!res.success) throw new Error(res.error || 'Không tìm thấy xe ' + idXe);
        if (silent) clearOperationPanel();
        state.opContext = res;
        renderOperationForRole(res);
        if (openEditAfter && getEffectiveRole() === 'BAO_VE') {
          el.opQuickEditBox.classList.remove('hidden');
          el.opQuickEditBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      })
      .catch(function (err) {
        if (!silent) showToast(err.message, 'error');
      })
      .finally(function () {
        if (!silent) hideLoading();
      });
  }

  function renderOperationForRole(res) {
    var role = getEffectiveRole();
    var v = res.vehicle;
    var trip = res.activeTrip;

    el.operationResultArea.classList.remove('hidden');
    el.opVehicleGrid.innerHTML = buildInfoGrid(getVehicleDetailPairs(v, trip));

    if (role === 'TALLY') {
      if (!trip) {
        setAlertBox(el.opAlertBox, 'danger', 'Xe chưa check-in vào cảng (không có chuyến DANG_TRONG_CANG).');
        return;
      }
      if (trip.TrangThai === STATUS_TRIP.WEIGHED) {
        setAlertBox(el.opAlertBox, 'warning', 'Chuyến này đã được Tally cập nhật trước đó: ' + trip.TrongLuongHang + ' lúc ' + trip.ThoiGianTally + '.');
        return;
      }

      setAlertBox(el.opAlertBox, 'success', 'Tìm thấy chuyến đang chờ Tally (' + trip.MaChuyen + '). Nhập trọng lượng hàng bên dưới.');
      el.opTallyControls.classList.remove('hidden');
      el.btnOpTallySubmit.disabled = false;
      el.opTallyWeightValue.value = '';
      el.opTallyCargoEdit.value = trip.LoaiHang || v.LoaiHang || '';
      el.opTallyNotes.value = '';
      el.opTallyWeightValue.focus();
      return;
    }

    // Vai trò Bảo vệ (gộp Cổng Vào & Cổng Ra + Sửa hồ sơ xe)
    var operatorName = getCurrentOperatorName();
    el.opSecurityControls.classList.remove('hidden');
    el.chkForceCheckIn.checked = false;
    el.chkForceCheckOut.checked = false;
    if (el.inNhanVienNhapLieu) {
      el.inNhanVienNhapLieu.value = operatorName;
    }
    el.qeSyncProfile.checked = true;
    populateQuickEditForm(v);
    el.qeNhanVienNhapLieu.value = operatorName || v.NhanVienNhapLieu || '';
    el.opGateInForceBox.classList.add('hidden');
    el.opGateOutForceBox.classList.add('hidden');
    el.opSecurityInSection.classList.add('hidden');
    el.opSecurityOutSection.classList.add('hidden');
    el.opTallyHighlight.classList.add('hidden');

    if (trip && trip.TrangThai === STATUS_TRIP.WEIGHED) {
      setAlertBox(el.opAlertBox, 'success', 'ĐÃ CÂN TALLY CHỜ RA — Đối chiếu trọng lượng và xác nhận cho xe ra cổng.');
      el.opTallyHighlight.classList.remove('hidden');
      el.opWeightDisplay.textContent = trip.TrongLuongHang || '-';
      el.opTallyMeta.textContent = 'Thời gian Tally: ' + (trip.ThoiGianTally || '-') + (trip.GhiChuTally ? ' • ' + trip.GhiChuTally : '');
      el.opSecurityOutSection.classList.remove('hidden');
    } else if (trip && trip.TrangThai === STATUS_TRIP.IN_PORT) {
      playBeep('alert');
      setAlertBox(el.opAlertBox, 'warning', 'XE ĐANG TRONG CẢNG (' + trip.MaChuyen + ') — Chưa cân Tally. Nếu xe không lấy hàng ra về luôn, tích xác nhận bên dưới để cho ra cổng.');
      el.opSecurityOutSection.classList.remove('hidden');
      el.opGateOutForceBox.classList.remove('hidden');
      if (!res.isLocked && !res.isExpired) {
        el.opSecurityInSection.classList.remove('hidden');
        el.opGateInForceBox.classList.remove('hidden');
      }
    } else {
      el.opSecurityInSection.classList.remove('hidden');
      if (res.isLocked) {
        playBeep('alert');
        setAlertBox(el.opAlertBox, 'danger', 'HỒ SƠ XE ĐANG BỊ KHÓA! Không cho phép vào cảng.');
      } else if (res.isExpired) {
        playBeep('alert');
        setAlertBox(el.opAlertBox, 'danger', 'HẾT HẠN VÀO CẢNG (Hạn: ' + v.NgayHetHan + ')! Có thể sửa ngày hết hạn rồi lưu hồ sơ để gia hạn.');
      } else {
        setAlertBox(el.opAlertBox, 'success', 'HỒ SƠ HỢP LỆ — Xe đang ngoài cảng, sẵn sàng cho vào cảng.');
      }
    }
    updateGateInConfirmState();
    updateGateOutConfirmState();
  }

  function updateGateInConfirmState() {
    var ctx = state.opContext;
    if (!ctx || ctx.isLocked || ctx.isExpired) {
      el.btnOpGateInConfirm.disabled = true;
      return;
    }
    el.btnOpGateInConfirm.disabled = Boolean(ctx.activeTrip && !el.chkForceCheckIn.checked);
  }

  function updateGateOutConfirmState() {
    var ctx = state.opContext;
    if (!ctx || !ctx.activeTrip) {
      el.btnOpGateOutConfirm.disabled = true;
      return;
    }
    if (ctx.activeTrip.TrangThai === STATUS_TRIP.WEIGHED) {
      el.btnOpGateOutConfirm.disabled = false;
      return;
    }
    if (ctx.activeTrip.TrangThai === STATUS_TRIP.IN_PORT) {
      el.btnOpGateOutConfirm.disabled = !el.chkForceCheckOut.checked;
      return;
    }
    el.btnOpGateOutConfirm.disabled = true;
  }

  function submitSaveVehicleEdit() {
    var ctx = state.opContext;
    if (!ctx || !ctx.vehicle) return;

    var data = collectQuickEditFormPayload();
    if (!data.BienSoDauKeo || !data.TenTaiXe || !data.SoGPLX || !data.LoaiHang || !data.NgayHetHan) {
      showToast('Không được để trống: Biển số đầu kéo, Tài xế, Số GPLX, Loại hàng và Ngày hết hạn.', 'warning');
      return;
    }

    el.btnOpSaveVehicleEdit.disabled = true;
    state.isMutating = true;
    showLoading('Đang lưu chỉnh sửa hồ sơ xe ' + ctx.vehicle.ID_XE + '...');

    apiPost('updateVehicle', {
      idXe: ctx.vehicle.ID_XE,
      data: data
    })
      .then(function (res) {
        if (!res.success) throw new Error(res.error || 'Cập nhật hồ sơ xe thất bại.');
        state.isMutating = false;
        playBeep('success');
        showToast('Đã lưu chỉnh sửa hồ sơ xe ' + ctx.vehicle.ID_XE, 'success');
        el.opQuickEditBox.classList.add('hidden');
        loadSummary(false, true);
        return apiGet('getVehicle', { idXe: ctx.vehicle.ID_XE });
      })
      .then(function (fresh) {
        if (fresh && fresh.success) {
          state.opContext = fresh;
          renderOperationForRole(fresh);
        }
      })
      .catch(function (err) {
        showToast(err.message, 'error');
      })
      .finally(function () {
        state.isMutating = false;
        el.btnOpSaveVehicleEdit.disabled = false;
        hideLoading();
      });
  }

  function submitGateInCheckIn() {
    var ctx = state.opContext;
    if (!ctx || !ctx.vehicle) return;

    var nvNhapLieu = (el.inNhanVienNhapLieu ? el.inNhanVienNhapLieu.value.trim() : '')
      || el.qeNhanVienNhapLieu.value.trim();
    var fullOverrides = collectQuickEditFormPayload();
    var overrides = {};
    Object.keys(fullOverrides).forEach(function (k) {
      if (k === 'NhanVienNhapLieu') return;
      if (String(fullOverrides[k] || '') !== String(ctx.vehicle[k] || '')) {
        overrides[k] = fullOverrides[k];
      }
    });
    if (nvNhapLieu && nvNhapLieu !== String(ctx.vehicle.NhanVienNhapLieu || '')) {
      overrides.NhanVienNhapLieu = nvNhapLieu;
    }

    el.btnOpGateInConfirm.disabled = true;
    state.isMutating = true;
    showLoading('Đang ghi nhận xe vào cảng...');

    apiPost('checkInVehicle', {
      idXe: ctx.vehicle.ID_XE,
      nhanVienNhapLieu: nvNhapLieu,
      forceCheckIn: Boolean(ctx.activeTrip && el.chkForceCheckIn.checked),
      syncProfile: el.qeSyncProfile.checked,
      overrides: overrides
    })
      .then(function (res) {
        if (!res.success) throw new Error(res.error || 'Check-in thất bại.');
        state.isMutating = false;
        if (res.trip) {
          state.summary.activeTrips = [res.trip].concat((state.summary.activeTrips || []).filter(function (t) {
            return t.MaChuyen !== res.trip.MaChuyen;
          }));
          state.summary.recentTrips = [res.trip].concat((state.summary.recentTrips || []).filter(function (t) {
            return t.MaChuyen !== res.trip.MaChuyen;
          }));
          state.summary.stats.inPort = (Number(state.summary.stats.inPort) || 0) + 1;
          state.summary.stats.enteredToday = (Number(state.summary.stats.enteredToday) || 0) + 1;
          renderAllDashboardViews();
        }
        playBeep('success');
        showToast('Đã cho xe ' + ctx.vehicle.ID_XE + ' vào cảng!', 'success');
        clearOperationPanel();
        el.mainCodeInput.value = '';
        loadSummary(false, true);
      })
      .catch(function (err) {
        showToast(err.message, 'error');
        updateGateInConfirmState();
      })
      .finally(function () {
        state.isMutating = false;
        hideLoading();
      });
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
    state.isMutating = true;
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
        state.isMutating = false;
        playBeep('success');
        clearOperationPanel();
        el.opTallySuccessBanner.classList.remove('hidden');
        el.opTallySuccessDetail.textContent =
          'Xe ' + res.trip.ID_XE + ' (' + res.trip.BienSoDauKeo + ') • Trọng lượng: ' + res.trip.TrongLuongHang + ' • Lúc ' + res.trip.ThoiGianTally;
        el.mainCodeInput.value = '';
        showToast('Đã lưu Tally thành công!', 'success');
        loadSummary(false, true);
      })
      .catch(function (err) {
        showToast(err.message, 'error');
        el.btnOpTallySubmit.disabled = false;
      })
      .finally(function () {
        state.isMutating = false;
        hideLoading();
      });
  }

  function submitGateOutConfirm() {
    var ctx = state.opContext;
    if (!ctx || !ctx.activeTrip) return;
    var forceCheckOut = Boolean(ctx.activeTrip.TrangThai === STATUS_TRIP.IN_PORT && el.chkForceCheckOut.checked);
    quickCheckOutFromList(ctx.vehicle.ID_XE, ctx.activeTrip.MaChuyen, forceCheckOut);
  }

  function quickCheckOutFromList(idXe, maChuyen, forceCheckOut) {
    el.btnOpGateOutConfirm.disabled = true;
    state.isMutating = true;
    showLoading('Đang xác nhận xe ' + idXe + ' ra cổng...');

    apiPost('checkOutVehicle', {
      idXe: idXe,
      maChuyen: maChuyen,
      forceCheckOut: Boolean(forceCheckOut),
      note: forceCheckOut ? 'Xe không bốc hàng - Bảo vệ xác nhận cho ra cổng' : ''
    })
      .then(function (res) {
        if (!res.success) throw new Error(res.error || 'Check-out thất bại.');
        state.isMutating = false;
        playBeep('success');
        showToast('Xe ' + res.trip.ID_XE + ' đã ra cổng lúc ' + res.trip.ThoiGianRa, 'success');
        clearOperationPanel();
        el.mainCodeInput.value = '';
        loadSummary(false, true);
      })
      .catch(function (err) {
        showToast(err.message, 'error');
        updateGateOutConfirmState();
      })
      .finally(function () {
        state.isMutating = false;
        hideLoading();
      });
  }

  // ==========================================================================
  // REGISTRATION & QR TICKET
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
      NgayHetHan: el.regNgayHetHan.value,
      NhanVienNhapLieu: el.regNhanVienNhapLieu.value.trim(),
      Seri: el.regSeri.value.trim(),
      SeriRomooc: el.regSeriRomooc.value.trim(),
      KhoiLuongHangHoa: el.regKhoiLuongHangHoa.value.trim(),
      KhoiLuongHangHoaRomooc: el.regKhoiLuongHangHoaRomooc.value.trim(),
      KhoiLuongBanThan: el.regKhoiLuongBanThan.value.trim(),
      KhoiLuongBanThanRomooc: el.regKhoiLuongBanThanRomooc.value.trim(),
      KhoiLuongHangHoaDuocPhepChuyenCho: el.regKhoiLuongHangHoaDuocPhepChuyenCho.value.trim(),
      KhoiLuongHangHoaXepLenXe: el.regKhoiLuongHangHoaXepLenXe.value.trim(),
      GhiChu: el.regGhiChu.value.trim()
    };

    if (!payload.BienSoDauKeo || !payload.TenTaiXe || !payload.SoGPLX || !payload.LoaiHang || !payload.NgayHetHan) {
      showToast('Vui lòng nhập đầy đủ các trường bắt buộc (*).', 'warning');
      return;
    }

    el.btnRegisterSubmit.disabled = true;
    state.isMutating = true;
    showLoading('Đang lưu hồ sơ xe và tạo mã QR...');

    apiPost('registerVehicle', { data: payload })
      .then(function (res) {
        if (!res.success) throw new Error(res.error || 'Đăng ký thất bại.');
        state.isMutating = false;
        renderQrTicket(res.vehicle);
        el.registerForm.reset();
        setDefaultRegistrationDates();
        if (el.regNhanVienNhapLieu) {
          el.regNhanVienNhapLieu.value = getCurrentOperatorName();
        }
        showToast('Đã cấp mã QR: ' + res.vehicle.ID_XE, 'success');
        loadSummary(false, true);
      })
      .catch(function (err) {
        showToast(err.message, 'error');
      })
      .finally(function () {
        state.isMutating = false;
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

    if (el.qrDisplayExtraMeta) {
      var extraFields = [
        ['NV nhập liệu', vehicle.NhanVienNhapLieu],
        ['Seri / Rơ-moóc', [vehicle.Seri, vehicle.SeriRomooc].filter(Boolean).join(' / ')],
        ['KL hàng hóa / Mooc', [vehicle.KhoiLuongHangHoa, vehicle.KhoiLuongHangHoaRomooc].filter(Boolean).join(' / ')],
        ['KL bản thân / Mooc', [vehicle.KhoiLuongBanThan, vehicle.KhoiLuongBanThanRomooc].filter(Boolean).join(' / ')],
        ['KL phép chuyên chở', vehicle.KhoiLuongHangHoaDuocPhepChuyenCho],
        ['KL xếp lên xe', vehicle.KhoiLuongHangHoaXepLenXe],
        ['Ghi chú', vehicle.GhiChu]
      ].filter(function (item) { return item[1]; });
      el.qrDisplayExtraMeta.innerHTML = extraFields.map(function (item) {
        return '<p><strong>' + escapeHtml(item[0]) + ':</strong> ' + escapeHtml(item[1]) + '</p>';
      }).join('');
    }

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

  function drawRoundedRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  function downloadQrPng() {
    var v = state.lastRegisteredVehicle;
    if (!v) return;
    var src = el.qrCodeBox.querySelector('canvas') || el.qrCodeBox.querySelector('img');
    if (!src) return;

    var c = document.createElement('canvas');
    c.width = 600;
    c.height = 820;
    var ctx = c.getContext('2d');

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, c.width, c.height);

    // Viền ngoài bo góc hiện đại
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 3;
    drawRoundedRect(ctx, 14, 14, c.width - 28, c.height - 28, 22);
    ctx.stroke();

    // Header Navy
    ctx.save();
    drawRoundedRect(ctx, 14, 14, c.width - 28, 92, 22);
    ctx.clip();
    ctx.fillStyle = '#081427';
    ctx.fillRect(14, 14, c.width - 28, 92);
    ctx.fillStyle = '#0284c7';
    ctx.fillRect(14, 98, c.width - 28, 8);
    ctx.restore();

    ctx.fillStyle = '#7dd3fc';
    ctx.font = 'bold 14px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('SAIGON PORT • GATE PASS', c.width / 2, 46);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 23px Arial, sans-serif';
    ctx.fillText('CẢNG SÀI GÒN • PHIẾU KIỂM SOÁT QR', c.width / 2, 78);

    // Khung QR
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(16, 106, c.width - 32, 344);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#0284c7';
    ctx.lineWidth = 3;
    drawRoundedRect(ctx, (c.width - 280) / 2, 124, 280, 280, 18);
    ctx.fill();
    ctx.stroke();
    ctx.drawImage(src, (c.width - 244) / 2, 142, 244, 244);

    // Pill ID_XE
    ctx.fillStyle = '#0f172a';
    drawRoundedRect(ctx, 100, 418, c.width - 200, 44, 22);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 21px Arial, sans-serif';
    ctx.fillText(v.ID_XE, c.width / 2, 447);

    // 2 cột thông tin hiện đại
    var cards = [
      ['BIỂN SỐ ĐẦU KÉO', v.BienSoDauKeo || '-'],
      ['BIỂN SỐ RƠ-MOÓC', v.BienSoRomooc || '-'],
      ['TÀI XẾ', v.TenTaiXe || '-'],
      ['ĐOÀN XE', v.TenDoanXe || '-'],
      ['LOẠI HÀNG', v.LoaiHang || '-'],
      ['NGÀY CẤP', v.NgayVao || '-']
    ];
    ctx.textAlign = 'left';
    for (var i = 0; i < cards.length; i++) {
      var col = i % 2;
      var row = Math.floor(i / 2);
      var bx = 36 + col * 270;
      var by = 482 + row * 72;
      ctx.fillStyle = '#f8fafc';
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 1.5;
      drawRoundedRect(ctx, bx, by, 258, 60, 12);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#64748b';
      ctx.font = 'bold 12px Arial, sans-serif';
      ctx.fillText(cards[i][0], bx + 14, by + 22);
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 17px Arial, sans-serif';
      ctx.fillText(String(cards[i][1]).slice(0, 22), bx + 14, by + 46);
    }

    // Banner hạn vào cảng
    ctx.fillStyle = '#fef2f2';
    ctx.strokeStyle = '#fecaca';
    drawRoundedRect(ctx, 36, 706, c.width - 72, 52, 12);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#991b1b';
    ctx.font = 'bold 14px Arial, sans-serif';
    ctx.fillText('HẠN VÀO CẢNG CHO PHÉP', 54, 738);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#dc2626';
    ctx.font = 'bold 18px Arial, sans-serif';
    ctx.fillText(v.NgayHetHan || '-', c.width - 54, 738);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#64748b';
    ctx.font = '12px Arial, sans-serif';
    ctx.fillText('01. Cổng Vào  →  02. Tally Cầu Cảng  →  03. Cổng Ra', c.width / 2, 786);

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
  // DIRECTORY SEARCH, SETTINGS & USER MANAGEMENT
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
          var normRole = normalizeRole(u.BoPhan);
          var meta = DEPT_META[normRole] || { label: u.BoPhan };
          return (
            '<tr>' +
            '<td data-label="Tài khoản"><strong>' + escapeHtml(u.TenDangNhap) + '</strong></td>' +
            '<td data-label="Họ tên">' + escapeHtml(u.HoTen) + '</td>' +
            '<td data-label="Bộ phận"><span class="badge badge-info">' + escapeHtml(meta.label) + '</span></td>' +
            '<td data-label="Vị trí">' + escapeHtml(u.CongLamViec || '-') + '</td>' +
            '<td data-label="Trạng thái">' + escapeHtml(u.TrangThai) + '</td>' +
            '</tr>'
          );
        }).join('');
      })
      .catch(function () { });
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
    var url = el.inputApiUrl.value.trim() || DEFAULT_API_URL;
    state.apiUrl = url;
    localStorage.setItem(STORAGE_KEYS.API_URL, url);
    updateSyncStatusUI();
    showToast('Đã lưu URL kết nối Google Sheets.', 'success');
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

  function downloadExcelWorkbook() {
    var btn = document.getElementById('btnDownloadExcel');
    if (btn) btn.disabled = true;
    showLoading('Đang trích xuất dữ liệu ra file Excel (.xlsx)...');

    apiGet('exportExcelData')
      .then(function (res) {
        if (!res.success || !Array.isArray(res.sheets)) {
          throw new Error(res.error || 'Không xuất được dữ liệu từ Google Sheets.');
        }

        if (typeof XLSX === 'undefined') {
          throw new Error('Thư viện tạo file Excel chưa sẵn sàng. Vui lòng tải lại trang.');
        }

        var wb = XLSX.utils.book_new();
        res.sheets.forEach(function (sheetInfo) {
          var rows = sheetInfo.rows || [];
          var ws = XLSX.utils.aoa_to_sheet(rows);
          if (rows.length > 0 && Array.isArray(rows[0])) {
            ws['!cols'] = rows[0].map(function (_, colIdx) {
              var maxLen = 12;
              for (var r = 0; r < Math.min(rows.length, 200); r++) {
                var cellVal = rows[r] && rows[r][colIdx] != null ? String(rows[r][colIdx]) : '';
                if (cellVal.length + 3 > maxLen) maxLen = Math.min(42, cellVal.length + 3);
              }
              return { wch: maxLen };
            });
          }
          var safeName = String(sheetInfo.name || 'Sheet').slice(0, 31);
          XLSX.utils.book_append_sheet(wb, ws, safeName);
        });

        var fileName = res.fileName || ('CangSaiGon_DuLieu_' + getLocalDateIso() + '.xlsx');
        XLSX.writeFile(wb, fileName);
        showToast('Đã tải xuống file Excel: ' + fileName, 'success');
      })
      .catch(function (err) {
        if (err && err.message && err.message.indexOf('exportExcelData') !== -1) {
          // Dự phòng khi Code.gs chưa được triển khai phiên bản mới
          window.open(
            'https://docs.google.com/spreadsheets/d/1svr5xFT7X3Nv6Fjsq4z0Hir9GRSgppXApdeJZBM4HtM/export?format=xlsx',
            '_blank'
          );
          showToast('Đã chuyển tải trực tiếp từ Google Sheets (hãy cập nhật Code.gs để tải không cần đăng nhập Google).', 'info');
          return;
        }
        showToast(err.message || 'Lỗi tải file Excel.', 'error');
      })
      .finally(function () {
        if (btn) btn.disabled = false;
        hideLoading();
      });
  }

  // ==========================================================================
  // ÂM THANH NHẬN BIẾT QUÉT QR (WEB AUDIO API - KHÔNG CẦN FILE MP3 NGOÀI)
  // ==========================================================================
  function applySoundUI(enabled) {
    state.soundEnabled = Boolean(enabled);
    localStorage.setItem(STORAGE_KEYS.SOUND_ENABLED, String(state.soundEnabled));
    var btn = document.getElementById('btnToggleSound');
    if (btn) {
      btn.innerHTML = state.soundEnabled ? SVG_ICONS.soundOn : SVG_ICONS.soundOff;
      btn.title = state.soundEnabled ? 'Đang bật âm thanh quét QR' : 'Đang tắt âm thanh quét QR';
    }
  }

  function unlockAudioContext() {
    try {
      var AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      if (!state.audioCtx) {
        state.audioCtx = new AudioCtx();
      }
      if (state.audioCtx.state === 'suspended') {
        state.audioCtx.resume().catch(function () { });
      }
      return state.audioCtx;
    } catch (e) {
      return null;
    }
  }

  function playBeep(type) {
    if (!state.soundEnabled) return;
    try {
      var ctx = unlockAudioContext();
      if (!ctx) return;

      var now = ctx.currentTime;
      var tones = type === 'alert'
        ? [{ f: 340, t: 0, d: 0.12, g: 0.22 }, { f: 250, t: 0.14, d: 0.18, g: 0.22 }]
        : (type === 'success'
          ? [{ f: 880, t: 0, d: 0.08, g: 0.18 }, { f: 1320, t: 0.09, d: 0.14, g: 0.2 }]
          : [{ f: 1350, t: 0, d: 0.07, g: 0.22 }, { f: 1850, t: 0.08, d: 0.11, g: 0.24 }]);

      tones.forEach(function (tone) {
        var osc = ctx.createOscillator();
        var gain = ctx.createGain();
        osc.type = type === 'alert' ? 'sawtooth' : 'sine';
        osc.frequency.setValueAtTime(tone.f, now + tone.t);
        gain.gain.setValueAtTime(0.001, now + tone.t);
        gain.gain.exponentialRampToValueAtTime(tone.g, now + tone.t + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.001, now + tone.t + tone.d);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + tone.t);
        osc.stop(now + tone.t + tone.d + 0.01);
      });
    } catch (ignoreAudio) { }
  }

  // ==========================================================================
  // CAMERA QR SCANNER
  // ==========================================================================
  function openQrScanner() {
    unlockAudioContext();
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
      function () { }
    ).then(function () {
      el.scannerStatusText.textContent = 'Đưa mã QR vào khung vuông để quét...';
    });
  }

  function restartScannerWithCamera(camId) {
    stopScannerStream().then(function () { return startScannerStream(camId); });
  }

  function stopScannerStream() {
    if (!state.scanner.instance) return Promise.resolve();
    try {
      if (state.scanner.instance.isScanning) return state.scanner.instance.stop().catch(function () { });
    } catch (e) { }
    return Promise.resolve();
  }

  function closeQrScanner() {
    stopScannerStream().finally(function () { el.scannerModal.classList.add('hidden'); });
  }

  function onQrScanSuccess(decodedText) {
    if (state.scanner.isHandling) return;
    state.scanner.isHandling = true;
    playBeep('scan');
    if (navigator.vibrate) {
      try { navigator.vibrate(70); } catch (ignoreVib) { }
    }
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
  function isNetworkFetchError(err) {
    if (!err) return false;
    var msg = String(err.message || '');
    return err.name === 'TypeError' ||
      /failed to fetch|load failed|networkerror|network request failed/i.test(msg);
  }

  function formatFriendlyFetchError(err) {
    if (isNetworkFetchError(err)) {
      return new Error('Không thể kết nối máy chủ Google Sheets (mất mạng hoặc trình duyệt chặn chuyển hướng Apps Script). Vui lòng kiểm tra Wi-Fi/4G và bấm thử lại.');
    }
    return err;
  }

  function waitMs(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }

  function apiGet(action, params) {
    var base = state.apiUrl || DEFAULT_API_URL;
    var query = new URLSearchParams(Object.assign({ action: action }, params || {}));
    var url = base + (base.indexOf('?') === -1 ? '?' : '&') + query.toString();
    var reqOpts = { method: 'GET', redirect: 'follow', cache: 'no-store' };
    return fetchWithTimeout(url, reqOpts).catch(function (err) {
      if (action !== 'getSummary' && action !== 'getDriverPortal' && isNetworkFetchError(err)) {
        return waitMs(350).then(function () {
          return fetchWithTimeout(url, reqOpts);
        });
      }
      throw err;
    }).catch(function (err) {
      throw formatFriendlyFetchError(err);
    });
  }

  function apiPost(action, bodyObj) {
    var base = state.apiUrl || DEFAULT_API_URL;
    var requestId = 'req_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
    var jsonBody = JSON.stringify(Object.assign({ action: action, requestId: requestId }, bodyObj || {}));
    var postOpts = {
      method: 'POST',
      redirect: 'follow',
      cache: 'no-store',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: jsonBody
    };

    return fetchWithTimeout(base, postOpts).catch(function (err) {
      if (!isNetworkFetchError(err)) {
        throw err;
      }
      // Fallback sang GET rpc (vượt lỗi chặn POST -> 302 redirect của Apps Script trên Chrome)
      var encoded = encodeURIComponent(jsonBody);
      if (encoded.length <= 6000) {
        var sep = base.indexOf('?') === -1 ? '?' : '&';
        var rpcUrl = base + sep + 'action=rpc&p=' + encoded;
        var getOpts = { method: 'GET', redirect: 'follow', cache: 'no-store' };
        return fetchWithTimeout(rpcUrl, getOpts).catch(function (rpcErr) {
          if (!isNetworkFetchError(rpcErr)) throw rpcErr;
          return waitMs(350).then(function () {
            return fetchWithTimeout(rpcUrl, getOpts);
          });
        }).then(function (rpcRes) {
          if (rpcRes && rpcRes.success === false && String(rpcRes.error || '').indexOf('Action GET không hợp lệ') !== -1) {
            return waitMs(450).then(function () {
              return fetchWithTimeout(base, postOpts);
            });
          }
          return rpcRes;
        }).catch(function (finalErr) {
          throw formatFriendlyFetchError(finalErr);
        });
      }
      return waitMs(450).then(function () {
        return fetchWithTimeout(base, postOpts);
      }).catch(function (retryErr) {
        throw formatFriendlyFetchError(retryErr);
      });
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
        if (err && err.name === 'AbortError') throw new Error('Mạng quá chậm (timeout 25s). Vui lòng thử lại.');
        throw err;
      })
      .finally(function () { clearTimeout(timer); });
  }

  function buildInfoGrid(pairs) {
    return pairs.map(function (p) {
      var wideCls = p[2] ? ' info-item-wide' : '';
      return '<div class="info-item' + wideCls + '"><span>' + escapeHtml(p[0]) + '</span><strong>' + escapeHtml(p[1] || '-') + '</strong></div>';
    }).join('');
  }

  function setAlertBox(box, type, msg) {
    var icon = SVG_ICONS[type] || SVG_ICONS.info;
    box.className = 'alert alert-' + type;
    box.innerHTML = icon + '<span>' + escapeHtml(msg) + '</span>';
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
    var t = type || 'info';
    var toastType = t === 'error' ? 'danger' : t;
    var icon = SVG_ICONS[toastType] || SVG_ICONS.info;
    var toast = document.createElement('div');
    toast.className = 'toast toast-' + t;
    toast.innerHTML = icon + '<span>' + escapeHtml(msg) + '</span>';
    el.toastContainer.appendChild(toast);
    setTimeout(function () { toast.remove(); }, 4200);
  }

  function normalizeCode(v) { return String(v || '').trim().toUpperCase(); }

  function getInitials(name) {
    var parts = String(name || 'NV').trim().split(/\s+/);
    if (parts.length >= 2) return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
    return String(name || 'NV').slice(0, 2).toUpperCase();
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

  // ==========================================================================
  // TRỢ LÝ AI SAIGONPORT (HỖ TRỢ NGHIỆP VỤ & TRA CỨU TRỰC TIẾP)
  // ==========================================================================
  var aiState = {
    isOpen: false,
    initialized: false,
    hasUserInteracted: false,
    lastRoleKey: ''
  };

  var AI_FAB_SVG_CHAT = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>';
  var AI_FAB_SVG_CLOSE = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';

  function normalizeViText(str) {
    return String(str || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      .toLowerCase()
      .replace(/[^a-z0-9\s\-\/]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function getAiRoleContextKey() {
    if (!state.currentUser) return 'GUEST';
    if (isDriver()) return 'DRIVER';
    if (isAdmin()) return 'ADMIN:' + getEffectiveRole();
    return getEffectiveRole() || 'BAO_VE';
  }

  function getAiRoleTagLabel() {
    if (!state.currentUser) return 'Khách';
    if (isDriver()) return 'Tài xế';
    if (isAdmin()) return 'Quản trị';
    if (getEffectiveRole() === 'TALLY') return 'Tally';
    return 'Bảo vệ';
  }

  function getAiSuggestionsForRole() {
    if (!state.currentUser) {
      return [
        'Cách đăng nhập tài xế?',
        'Quy trình ra vào cổng QR',
        'Các bộ phận trong hệ thống',
        'Lỗi không đăng nhập được'
      ];
    }
    if (isDriver()) {
      return [
        'Trạng thái xe hiện tại của tôi',
        'Lịch sử chuyến hàng gần đây',
        'In & xuất trình thẻ QR ở đâu?',
        'Kiểm tra hạn vào cảng'
      ];
    }
    if (isAdmin()) {
      return [
        'Thống kê vận hành hôm nay',
        'Xe nào đang trong cảng?',
        'Cách tải Excel / mở Google Sheet',
        'Cấu hình Auto-Fill app công ty',
        'Tạo tài khoản nhân viên mới'
      ];
    }
    if (getEffectiveRole() === 'TALLY') {
      return [
        'Xe nào đang chờ cân Tally?',
        'Cách cập nhật trọng lượng hàng',
        'Đổi loại hàng & ghi chú Tally',
        'Thống kê hôm nay'
      ];
    }
    return [
      'Xe nào đang chờ ra cổng?',
      'Thống kê xe trong cảng hôm nay',
      'Xe chưa bốc hàng muốn ra cổng?',
      'Cách đăng ký xe & cấp mã QR',
      'Lưu ý ô Nhân viên nhập liệu'
    ];
  }

  function initAiAssistant() {
    if (!el.aiAssistantPanel) return;
    refreshAiAssistantContext();
    aiState.initialized = true;
  }

  function bindAiAssistantEvents() {
    if (!el.btnAiAssistantToggle) return;
    el.btnAiAssistantToggle.addEventListener('click', toggleAiAssistant);
    if (el.btnAiClose) el.btnAiClose.addEventListener('click', closeAiAssistant);
    if (el.btnAiReset) {
      el.btnAiReset.addEventListener('click', function () {
        aiState.hasUserInteracted = false;
        seedAiWelcomeMessage(true);
      });
    }
    if (el.aiChatForm) {
      el.aiChatForm.addEventListener('submit', function (e) {
        e.preventDefault();
        var text = el.aiChatInput.value.trim();
        if (!text) return;
        el.aiChatInput.value = '';
        handleAiUserMessage(text);
      });
    }
    if (el.aiSuggestions) {
      el.aiSuggestions.addEventListener('click', function (e) {
        var chip = e.target.closest('[data-ai-prompt]');
        if (!chip) return;
        handleAiUserMessage(chip.getAttribute('data-ai-prompt'));
      });
    }
    if (el.aiMessages) {
      el.aiMessages.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-ai-nav], [data-ai-lookup], [data-ai-open], [data-ai-ask]');
        if (!btn) return;
        if (btn.hasAttribute('data-ai-nav')) {
          var tab = btn.getAttribute('data-ai-nav');
          switchNavTab(tab);
          if (window.innerWidth <= 640) closeAiAssistant();
        } else if (btn.hasAttribute('data-ai-lookup')) {
          var code = btn.getAttribute('data-ai-lookup');
          if (state.currentUser && !isDriver()) {
            switchNavTab('live');
            lookupVehicleForCurrentRole(code);
            if (window.innerWidth <= 640) closeAiAssistant();
          }
        } else if (btn.hasAttribute('data-ai-open')) {
          var targetModal = btn.getAttribute('data-ai-open');
          if (targetModal === 'register' && el.btnOpenRegisterModal && !el.btnOpenRegisterModal.classList.contains('hidden')) {
            el.btnOpenRegisterModal.click();
            if (window.innerWidth <= 640) closeAiAssistant();
          }
        } else if (btn.hasAttribute('data-ai-ask')) {
          handleAiUserMessage(btn.getAttribute('data-ai-ask'));
        }
      });
    }
  }

  function refreshAiAssistantContext() {
    if (!el.aiRoleTag) return;
    el.aiRoleTag.textContent = getAiRoleTagLabel();
    renderAiSuggestions();
    var roleKey = getAiRoleContextKey();
    if (!aiState.initialized || (roleKey !== aiState.lastRoleKey && !aiState.hasUserInteracted)) {
      aiState.lastRoleKey = roleKey;
      seedAiWelcomeMessage(true);
    } else {
      aiState.lastRoleKey = roleKey;
    }
  }

  function renderAiSuggestions() {
    if (!el.aiSuggestions) return;
    var items = getAiSuggestionsForRole();
    el.aiSuggestions.innerHTML = items.map(function (q) {
      return '<button type="button" class="ai-chip" data-ai-prompt="' + escapeHtml(q) + '">' + escapeHtml(q) + '</button>';
    }).join('');
  }

  function toggleAiAssistant() {
    if (aiState.isOpen) closeAiAssistant();
    else openAiAssistant();
  }

  function openAiAssistant() {
    if (!el.aiAssistantPanel) return;
    aiState.isOpen = true;
    el.aiAssistantPanel.classList.remove('hidden');
    el.btnAiAssistantToggle.setAttribute('aria-expanded', 'true');
    if (el.aiFabIcon) el.aiFabIcon.innerHTML = AI_FAB_SVG_CLOSE;
    if (el.aiFabBadge) el.aiFabBadge.classList.add('hidden');
    if (!el.aiMessages.children.length) {
      seedAiWelcomeMessage(true);
    }
    scrollAiToBottom();
    if (window.innerWidth > 640 && el.aiChatInput) {
      setTimeout(function () { el.aiChatInput.focus(); }, 60);
    }
  }

  function closeAiAssistant() {
    if (!el.aiAssistantPanel) return;
    aiState.isOpen = false;
    el.aiAssistantPanel.classList.add('hidden');
    el.btnAiAssistantToggle.setAttribute('aria-expanded', 'false');
    if (el.aiFabIcon) el.aiFabIcon.innerHTML = AI_FAB_SVG_CHAT;
  }

  function seedAiWelcomeMessage(clearOld) {
    if (!el.aiMessages) return;
    if (clearOld) el.aiMessages.innerHTML = '';
    var greeting = '';
    if (!state.currentUser) {
      greeting = '<p>Xin chào! Tôi là <strong>Trợ lý AI SaigonPort</strong>.</p>' +
        '<p>Tôi có thể hướng dẫn bạn đăng nhập (Nhân viên hoặc Tài xế bằng biển số xe), giải thích quy trình QR ra vào cảng và cách xử lý sự cố.</p>';
    } else if (isDriver()) {
      var plate = (state.currentUser && state.currentUser.TenDangNhap) || '';
      greeting = '<p>Xin chào tài xế xe <strong>' + escapeHtml(plate) + '</strong>!</p>' +
        '<p>Bạn có thể hỏi tôi về <strong>trạng thái xe hiện tại</strong>, <strong>lịch sử chuyến hàng</strong>, cách <strong>in/xuất trình thẻ QR</strong> hoặc hạn vào cảng.</p>';
    } else {
      var roleLabel = getAiRoleTagLabel();
      greeting = '<p>Xin chào <strong>' + escapeHtml(state.currentUser.HoTen || state.currentUser.TenDangNhap) + '</strong> (' + escapeHtml(roleLabel) + ')!</p>' +
        '<p>Hãy hỏi tôi bất kỳ thắc mắc nào về nghiệp vụ, hoặc nhập thẳng <strong>biển số xe / mã CSG-...</strong> để tra cứu dữ liệu trực tiếp.</p>';
    }
    appendAiMessage('bot', greeting);
  }

  function appendAiMessage(sender, htmlContent) {
    if (!el.aiMessages) return null;
    var row = document.createElement('div');
    row.className = 'ai-msg-row ' + sender;
    var bubble = document.createElement('div');
    bubble.className = 'ai-msg-bubble';
    if (sender === 'user') {
      bubble.textContent = htmlContent;
    } else {
      bubble.innerHTML = htmlContent;
    }
    var time = document.createElement('div');
    time.className = 'ai-msg-time';
    var now = new Date();
    time.textContent = ('0' + now.getHours()).slice(-2) + ':' + ('0' + now.getMinutes()).slice(-2);

    row.appendChild(bubble);
    row.appendChild(time);
    el.aiMessages.appendChild(row);
    scrollAiToBottom();
    return row;
  }

  function appendAiTypingIndicator() {
    if (!el.aiMessages) return null;
    var row = document.createElement('div');
    row.className = 'ai-msg-row bot';
    row.innerHTML = '<div class="ai-msg-bubble"><div class="ai-typing"><span></span><span></span><span></span></div></div>';
    el.aiMessages.appendChild(row);
    scrollAiToBottom();
    return row;
  }

  function scrollAiToBottom() {
    if (!el.aiMessages) return;
    el.aiMessages.scrollTop = el.aiMessages.scrollHeight;
  }

  function handleAiUserMessage(rawText) {
    var question = String(rawText || '').trim();
    if (!question) return;
    aiState.hasUserInteracted = true;
    appendAiMessage('user', question);

    var typingEl = appendAiTypingIndicator();
    setTimeout(function () {
      resolveAiResponse(question)
        .then(function (html) {
          if (typingEl && typingEl.parentNode) typingEl.remove();
          appendAiMessage('bot', html);
        })
        .catch(function () {
          if (typingEl && typingEl.parentNode) typingEl.remove();
          appendAiMessage('bot', '<p>Xin lỗi, đã có sự cố nhỏ khi xử lý câu hỏi. Bạn vui lòng thử lại nhé.</p>');
        });
    }, 200);
  }

  function formatAiVehicleCard(v, trip, isExpired, isLocked) {
    var expiryLine = isLocked
      ? '<strong style="color:#dc2626">HỒ SƠ ĐANG KHÓA</strong>'
      : (isExpired ? '<strong style="color:#dc2626">HẾT HẠN (' + escapeHtml(v.NgayHetHan || '-') + ')</strong>' : escapeHtml(v.NgayHetHan || 'Còn hạn'));
    var tripText = 'Đang ở ngoài cảng (sẵn sàng check-in mới)';
    if (trip) {
      if (trip.TrangThai === STATUS_TRIP.IN_PORT) {
        tripText = 'ĐANG TRONG CẢNG (Chờ Tally) • Vào lúc ' + escapeHtml(trip.ThoiGianVao || '-');
      } else if (trip.TrangThai === STATUS_TRIP.WEIGHED) {
        tripText = 'ĐÃ CÂN CHỜ RA • KL Tally: <strong>' + escapeHtml(trip.TrongLuongHang || '-') + '</strong>';
      } else {
        tripText = escapeHtml(trip.TrangThai);
      }
    }
    var html =
      '<div class="ai-inline-card">' +
      '<div><strong>Mã ID_XE:</strong> <code>' + escapeHtml(v.ID_XE) + '</code></div>' +
      '<div><strong>Đầu kéo / Rơ-moóc:</strong> ' + escapeHtml(v.BienSoDauKeo) + ' / ' + escapeHtml(v.BienSoRomooc || '-') + '</div>' +
      '<div><strong>Tài xế:</strong> ' + escapeHtml(v.TenTaiXe || '-') + ' • <strong>Hàng:</strong> ' + escapeHtml(v.LoaiHang || '-') + '</div>' +
      '<div><strong>Hạn vào cảng:</strong> ' + expiryLine + '</div>' +
      '<div><strong>Trạng thái hiện tại:</strong> ' + tripText + '</div>' +
      '</div>';
    if (state.currentUser && !isDriver()) {
      html += '<div class="ai-inline-actions">' +
        '<button type="button" class="ai-action-btn" data-ai-lookup="' + escapeHtml(v.ID_XE) + '">Mở xe này ở Trực cổng</button>' +
        '</div>';
    }
    return html;
  }

  function extractVehicleLookupToken(rawText) {
    var upper = String(rawText || '').toUpperCase();
    var idMatch = upper.match(/\b(?:CSG|XE)-[A-Z0-9-]{4,}\b/);
    if (idMatch) return idMatch[0];
    var plateMatch = upper.match(/\b\d{2}[A-Z]{1,2}[-\s.]?(?:\d{4,5}|\d{3}\.\d{2})\b/);
    if (plateMatch) return plateMatch[0].replace(/\s+/g, '');
    return '';
  }

  function findVehicleLocally(token) {
    var norm = normalizeCode(token).replace(/[\s.]/g, '');
    var vehicles = (state.summary && state.summary.recentVehicles) || [];
    var trips = (state.summary && state.summary.activeTrips) || [];
    var foundV = vehicles.find(function (v) {
      return normalizeCode(v.ID_XE) === norm ||
        normalizeCode(v.BienSoDauKeo).replace(/[\s.]/g, '') === norm ||
        normalizeCode(v.BienSoRomooc).replace(/[\s.]/g, '') === norm;
    });
    var foundT = trips.find(function (t) {
      return normalizeCode(t.ID_XE) === norm ||
        normalizeCode(t.BienSoDauKeo).replace(/[\s.]/g, '') === norm;
    });
    return { vehicle: foundV || null, trip: foundT || null };
  }

  function resolveAiResponse(rawText) {
    var norm = normalizeViText(rawText);
    var lookupToken = extractVehicleLookupToken(rawText);

    if (lookupToken) {
      if (!state.currentUser) {
        return Promise.resolve(
          '<p>Để tra cứu thông tin xe <strong>' + escapeHtml(lookupToken) + '</strong>, bạn vui lòng đăng nhập vào hệ thống trước.</p>' +
          '<p>Nếu bạn là <strong>Tài xế</strong>, hãy chọn tab <strong>Tài xế (Biển số xe)</strong> ngay trên màn hình đăng nhập và nhập biển số để xem thẻ QR &amp; nhật ký (không cần mật khẩu).</p>'
        );
      }
      if (isDriver()) {
        var dv = state.driverPortal && state.driverPortal.vehicle;
        if (dv && (normalizeCode(dv.ID_XE) === normalizeCode(lookupToken) || normalizeCode(dv.BienSoDauKeo).replace(/[\s.]/g, '') === normalizeCode(lookupToken).replace(/[\s.]/g, ''))) {
          return Promise.resolve(
            '<p>Thông tin trực tiếp cho xe của bạn:</p>' +
            formatAiVehicleCard(dv, state.driverPortal.activeTrip, state.driverPortal.isExpired, state.driverPortal.isLocked)
          );
        }
        return Promise.resolve(
          '<p>Ở chế độ <strong>Cổng Tài xế</strong>, hệ thống chỉ hiển thị dữ liệu của riêng xe đang đăng nhập (<strong>' + escapeHtml(dv ? dv.BienSoDauKeo : '') + '</strong>) để bảo mật thông tin.</p>'
        );
      }

      var localMatch = findVehicleLocally(lookupToken);
      if (localMatch.vehicle) {
        var today = getLocalDateIso();
        var isExp = Boolean(localMatch.vehicle.NgayHetHan && localMatch.vehicle.NgayHetHan < today);
        var isLck = String(localMatch.vehicle.TrangThaiHoso || '').toLowerCase().indexOf('khóa') !== -1 ||
          String(localMatch.vehicle.TrangThaiHoso || '').toLowerCase().indexOf('khoa') !== -1;
        return Promise.resolve(
          '<p>Đã tìm thấy hồ sơ cho <strong>' + escapeHtml(lookupToken) + '</strong>:</p>' +
          formatAiVehicleCard(localMatch.vehicle, localMatch.trip, isExp, isLck)
        );
      }

      return apiGet('lookup', { code: lookupToken })
        .then(function (res) {
          if (res && res.success && res.vehicle) {
            return '<p>Đã tra cứu trực tiếp trên Google Sheets cho <strong>' + escapeHtml(lookupToken) + '</strong>:</p>' +
              formatAiVehicleCard(res.vehicle, res.activeTrip, res.isExpired, res.isLocked);
          }
          return '<p>Không tìm thấy xe nào khớp với mã/biển số <strong>' + escapeHtml(lookupToken) + '</strong> trên hệ thống.</p>' +
            '<p>Bạn hãy kiểm tra lại định dạng (ví dụ <code>51C-92647</code> hoặc <code>CSG-...</code>) hoặc đăng ký hồ sơ mới nếu xe vào lần đầu.</p>';
        })
        .catch(function () {
          return '<p>Không tra cứu được mã <strong>' + escapeHtml(lookupToken) + '</strong> do kết nối Google Sheets tạm gián đoạn. Bạn thử bấm tra cứu trực tiếp ở tab <strong>Danh bạ xe</strong> nhé.</p>';
        });
    }

    if (isDriver()) {
      var dp = state.driverPortal;
      if (dp && dp.vehicle && (
        norm.indexOf('trang thai') !== -1 ||
        norm.indexOf('hien tai') !== -1 ||
        norm.indexOf('xe cua toi') !== -1 ||
        norm.indexOf('het han') !== -1 ||
        norm.indexOf('han vao cang') !== -1 ||
        norm.indexOf('lich su') !== -1 ||
        norm.indexOf('nhat ky') !== -1 ||
        norm.indexOf('chuyen') !== -1 ||
        norm.indexOf('thong ke') !== -1
      )) {
        if (norm.indexOf('lich su') !== -1 || norm.indexOf('nhat ky') !== -1 || norm.indexOf('thong ke') !== -1 || norm.indexOf('chuyen') !== -1) {
          var trips = dp.trips || [];
          var st = dp.stats || {};
          var recentList = trips.slice(0, 3).map(function (t) {
            return '<li><strong>' + escapeHtml(t.ThoiGianVao || '-') + '</strong>: ' +
              escapeHtml(t.LoaiHang || '-') + ' • KL: <strong>' + escapeHtml(t.TrongLuongHang || '-') +
              '</strong> (' + escapeHtml(t.TrangThai) + ')</li>';
          }).join('');
          return Promise.resolve(
            '<p><strong>Thống kê chuyến hàng xe ' + escapeHtml(dp.vehicle.BienSoDauKeo) + ':</strong></p>' +
            '<ul>' +
            '<li>Tổng số chuyến: <strong>' + (st.totalTrips || trips.length || 0) + '</strong></li>' +
            '<li>Sản lượng đã ghi nhận: <strong>' + escapeHtml(st.totalTonnage || 0) + ' Tấn</strong></li>' +
            '</ul>' +
            (recentList ? '<p><strong>Chuyến gần đây:</strong></p><ul>' + recentList + '</ul>' : '<p>Xe chưa có lượt ra vào nào.</p>') +
            '<div class="ai-inline-actions">' +
            '<button type="button" class="ai-action-btn" data-ai-nav="driverLogs">Xem Nhật ký chuyến</button>' +
            '<button type="button" class="ai-action-btn" data-ai-nav="driverStats">Xem Thống kê</button>' +
            '</div>'
          );
        }
        return Promise.resolve(
          '<p>Tình trạng trực tiếp hồ sơ xe <strong>' + escapeHtml(dp.vehicle.BienSoDauKeo) + '</strong>:</p>' +
          formatAiVehicleCard(dp.vehicle, dp.activeTrip, dp.isExpired, dp.isLocked) +
          '<div class="ai-inline-actions"><button type="button" class="ai-action-btn" data-ai-nav="driverCard">Mở Thẻ điện tử QR</button></div>'
        );
      }
    }

    if (state.currentUser && !isDriver()) {
      var stats = (state.summary && state.summary.stats) || {};
      var activeTrips = (state.summary && state.summary.activeTrips) || [];
      var wantsLiveWaitTally = (norm.indexOf('cho tally') !== -1 || norm.indexOf('chua can') !== -1 || norm.indexOf('cho can') !== -1) &&
        (norm.indexOf('xe nao') !== -1 || norm.indexOf('xe cho') !== -1 || norm.indexOf('bao nhieu') !== -1 || norm.indexOf('danh sach') !== -1 || norm.indexOf('co xe') !== -1);
      var wantsLiveWaitExit = (norm.indexOf('cho ra') !== -1 || norm.indexOf('da can') !== -1) &&
        (norm.indexOf('xe nao') !== -1 || norm.indexOf('xe cho') !== -1 || norm.indexOf('bao nhieu') !== -1 || norm.indexOf('danh sach') !== -1 || norm.indexOf('co xe') !== -1);
      var wantsLiveInside = (norm.indexOf('dang trong cang') !== -1 || norm.indexOf('xe trong cang') !== -1 || norm.indexOf('co may xe') !== -1 || norm.indexOf('bao nhieu xe') !== -1) &&
        norm.indexOf('khong boc') === -1 && norm.indexOf('khong lay') === -1;
      var wantsLiveStats = norm.indexOf('thong ke') !== -1 || norm.indexOf('san luong') !== -1 ||
        norm.indexOf('bao nhieu tan') !== -1 || (norm.indexOf('hom nay') !== -1 && (norm.indexOf('luot') !== -1 || norm.indexOf('xe') !== -1 || norm.indexOf('bao nhieu') !== -1));

      if (wantsLiveWaitTally) {
        var waitTally = activeTrips.filter(function (t) { return t.TrangThai === STATUS_TRIP.IN_PORT; });
        if (!waitTally.length) {
          return Promise.resolve('<p>Hiện tại <strong>không có xe nào</strong> đang chờ cân Tally.</p>');
        }
        var itemsHtml = waitTally.slice(0, 5).map(function (t) {
          return '<li><strong>' + escapeHtml(t.BienSoDauKeo) + '</strong> (' + escapeHtml(t.TenTaiXe) + ') — ' +
            escapeHtml(t.LoaiHang) + ' • Vào ' + escapeHtml(shortTime(t.ThoiGianVao)) +
            ' <button type="button" class="ai-action-btn" style="padding:2px 7px;margin-left:4px" data-ai-lookup="' + escapeHtml(t.ID_XE) + '">Chọn</button></li>';
        }).join('');
        return Promise.resolve(
          '<p>Hiện có <strong>' + waitTally.length + ' xe</strong> đang ở trạng thái <code>DANG_TRONG_CANG</code> chờ Tally:</p>' +
          '<ul>' + itemsHtml + '</ul>' +
          '<div class="ai-inline-actions"><button type="button" class="ai-action-btn" data-ai-nav="active">Mở danh sách Xe trong cảng</button></div>'
        );
      }

      if (wantsLiveWaitExit) {
        var waitExit = activeTrips.filter(function (t) { return t.TrangThai === STATUS_TRIP.WEIGHED; });
        if (!waitExit.length) {
          return Promise.resolve('<p>Hiện tại <strong>không có xe nào</strong> ở trạng thái đã cân Tally chờ ra cổng.</p>');
        }
        var exitHtml = waitExit.slice(0, 5).map(function (t) {
          return '<li><strong>' + escapeHtml(t.BienSoDauKeo) + '</strong> — KL: <strong>' + escapeHtml(t.TrongLuongHang || '-') + '</strong>' +
            ' <button type="button" class="ai-action-btn" style="padding:2px 7px;margin-left:4px" data-ai-lookup="' + escapeHtml(t.ID_XE) + '">Mở</button></li>';
        }).join('');
        return Promise.resolve(
          '<p>Hiện có <strong>' + waitExit.length + ' xe</strong> ở trạng thái <code>DA_CAN_CHO_RA</code> sẵn sàng ra cổng:</p>' +
          '<ul>' + exitHtml + '</ul>' +
          '<div class="ai-inline-actions"><button type="button" class="ai-action-btn" data-ai-nav="active">Mở tab Xe trong cảng</button></div>'
        );
      }

      if (wantsLiveInside) {
        var insideCount = (Number(stats.inPort) || 0) + (Number(stats.waitingExit) || 0);
        var listHtml = activeTrips.slice(0, 5).map(function (t) {
          return '<li><strong>' + escapeHtml(t.BienSoDauKeo) + '</strong> (' + escapeHtml(t.TrangThai) + ') — ' + escapeHtml(t.LoaiHang) + '</li>';
        }).join('');
        return Promise.resolve(
          '<p>Hiện đang có <strong>' + insideCount + ' xe</strong> trong cảng:</p>' +
          '<ul>' +
          '<li>Chờ cân Tally (<code>DANG_TRONG_CANG</code>): <strong>' + (stats.inPort || 0) + '</strong></li>' +
          '<li>Đã cân chờ ra (<code>DA_CAN_CHO_RA</code>): <strong>' + (stats.waitingExit || 0) + '</strong></li>' +
          '</ul>' +
          (listHtml ? '<p><strong>Một số xe đang có mặt:</strong></p><ul>' + listHtml + '</ul>' : '') +
          '<div class="ai-inline-actions"><button type="button" class="ai-action-btn" data-ai-nav="active">Xem tất cả Xe trong cảng</button></div>'
        );
      }

      if (wantsLiveStats) {
        var insideNow = (Number(stats.inPort) || 0) + (Number(stats.waitingExit) || 0);
        return Promise.resolve(
          '<p><strong>Số liệu vận hành trực tiếp hôm nay:</strong></p>' +
          '<ul>' +
          '<li>Tổng hồ sơ xe đã đăng ký: <strong>' + (stats.totalVehicles || 0) + '</strong></li>' +
          '<li>Xe đang trong cảng: <strong>' + insideNow + '</strong> (' + (stats.inPort || 0) + ' chờ Tally, ' + (stats.waitingExit || 0) + ' chờ ra)</li>' +
          '<li>Lượt vào / Lượt ra hôm nay: <strong>' + (stats.enteredToday || 0) + '</strong> / <strong>' + (stats.exitedToday || 0) + '</strong></li>' +
          '<li>Sản lượng Tally hôm nay: <strong>' + (stats.tonnageToday || 0) + ' Tấn</strong> (7 ngày: <strong>' + (stats.tonnage7d || 0) + ' Tấn</strong>)</li>' +
          '</ul>' +
          '<div class="ai-inline-actions"><button type="button" class="ai-action-btn" data-ai-nav="stats">Mở biểu đồ Thống kê</button></div>'
        );
      }
    }

    var reply = matchAiKnowledgeTopic(norm);
    return Promise.resolve(reply);
  }

  var AI_KNOWLEDGE_BASE = [
    {
      id: 'greeting',
      keywords: ['xin chao', 'hello', 'hi ', 'chao ban', 'ban la ai', 'lam duoc gi', 'giup gi'],
      answer: function () {
        return '<p>Xin chào! Tôi là <strong>Trợ lý AI SaigonPort</strong>.</p>' +
          '<p>Tôi có thể giúp bạn:</p>' +
          '<ul>' +
          '<li>Hướng dẫn chi tiết quy trình <strong>Đăng ký QR → Cổng vào → Tally → Cổng ra</strong>.</li>' +
          '<li>Tra cứu nhanh trạng thái theo <strong>biển số xe</strong> (vd: <code>51C-92647</code>) hoặc mã <code>CSG-...</code>.</li>' +
          '<li>Kiểm tra số xe đang trong cảng, xe chờ Tally, xe chờ ra và sản lượng hôm nay.</li>' +
          '<li>Giải đáp cách xuất Excel, dùng Auto-Fill và xử lý lỗi camera/mạng.</li>' +
          '</ul>';
      }
    },
    {
      id: 'driver_login_portal',
      keywords: ['tai xe', 'dang nhap bang bien so', 'khong can mat khau', 'the dien tu', 'cong tai xe', 'in the', 'xuat trinh'],
      answer: function () {
        var html = '<p><strong>Hướng dẫn Cổng Tài xế (không cần mật khẩu):</strong></p>' +
          '<ul>' +
          '<li>Tại màn hình đăng nhập, chọn tab <strong>Tài xế (Biển số xe)</strong>.</li>' +
          '<li>Nhập chính xác <strong>Biển số đầu kéo</strong> đã đăng ký (vd: <code>51C-92647</code>) rồi bấm Đăng nhập.</li>' +
          '<li>Tài xế có thể xem <strong>Thẻ điện tử QR</strong> (mẫu giống phiếu in), trạng thái lượt hiện tại, tải ảnh PNG / In phiếu, <strong>Nhật ký chuyến</strong> và <strong>Thống kê cá nhân</strong>.</li>' +
          '</ul>';
        if (isDriver()) {
          html += '<div class="ai-inline-actions"><button type="button" class="ai-action-btn" data-ai-nav="driverCard">Mở Thẻ điện tử QR</button></div>';
        }
        return html;
      }
    },
    {
      id: 'register_qr',
      keywords: ['dang ky xe', 'cap ma qr', 'them xe', 'ho so moi', 'tai anh qr', 'in phieu', 'seri', 'khoi luong ban than', 'dpcc', 'xep len xe'],
      answer: function () {
        var html = '<p><strong>Đăng ký xe mới &amp; Cấp mã QR (Bảo vệ):</strong></p>' +
          '<ul>' +
          '<li>Bấm nút <strong>+ Đăng ký xe mới &amp; cấp QR</strong> ở màn hình Trực cổng.</li>' +
          '<li>Nhập đầy đủ hồ sơ gồm: Biển số đầu kéo, Rơ-moóc, Seri / Seri Rơ-moóc, Tài xế, GPLX, Phụ xe, CCCD, Đoàn xe, Loại hàng, <strong>Nhân viên nhập liệu</strong>, các thông số khối lượng (<code>KLBT</code>, <code>KLHH</code>, <code>KL ĐPCC</code>, <code>KL xếp lên xe</code>), Ghi chú và Hạn vào cảng.</li>' +
          '<li>Sau khi lưu, hệ thống sinh mã định danh <code>ID_XE</code> (chỉ chứa mã xe để quét QR nhanh) và tự tạo lượt vào đầu tiên (<code>DANG_TRONG_CANG</code>). Bạn có thể bấm <strong>Tải ảnh QR (PNG)</strong> hoặc <strong>In phiếu QR</strong>.</li>' +
          '</ul>';
        if (state.currentUser && !isDriver() && getEffectiveRole() === 'BAO_VE') {
          html += '<div class="ai-inline-actions"><button type="button" class="ai-action-btn" data-ai-open="register">Mở form Đăng ký xe mới</button></div>';
        }
        return html;
      }
    },
    {
      id: 'nvnl_reset',
      keywords: ['nhan vien nhap lieu', 'nvnl', 'bi trong', 'tu xoa', 'de trong', 'nhap lai ten'],
      answer: function () {
        return '<p><strong>Cơ chế ô Nhân viên nhập liệu:</strong></p>' +
          '<ul>' +
          '<li>Mỗi khi Bảo vệ quét mã QR để cho xe vào lượt mới, ô <strong>Nhân viên nhập liệu</strong> cố ý <strong>để trống</strong> (không lấy lại tên nhân viên của lượt cũ).</li>' +
          '<li>Bảo vệ ca hiện tại nhập tên mình trước khi bấm <strong>Xác nhận vào cảng</strong>.</li>' +
          '<li>Thông tin này được ghi riêng cho từng chuyến thực tế trong sheet <code>NHAT_KY_RA_VAO</code> để đối soát chính xác theo ca trực.</li>' +
          '</ul>';
      }
    },
    {
      id: 'gate_out_no_cargo',
      keywords: ['khong boc hang', 'khong lay hang', 've luon', 'chua tally', 'chua xac nhan trong luong', 'cho xe ra khong can'],
      answer: function () {
        return '<p><strong>Xử lý xe vào cảng nhưng không bốc hàng &amp; muốn ra cổng luôn:</strong></p>' +
          '<ul>' +
          '<li>Khi quét QR xe đang ở trạng thái <code>DANG_TRONG_CANG</code> (chưa qua Tally), phần <strong>Cho xe ra cổng</strong> sẽ hiện cảnh báo đỏ.</li>' +
          '<li>Ngay bên dưới cảnh báo có ô tick xác nhận: <strong>"Xe vào nhưng không lấy/bốc hàng (cho ra cổng không cần Tally)"</strong>.</li>' +
          '<li>Bảo vệ kiểm tra thực tế thùng xe, tick chọn ô này rồi bấm <strong>Xác nhận cho ra cổng</strong> — hệ thống sẽ ghi giờ ra và đổi trạng thái thành <code>DA_RA_CONG</code>.</li>' +
          '</ul>';
      }
    },
    {
      id: 'gate_in_out',
      keywords: ['cho xe vao', 'cho xe ra', 'bao ve', 'sua nhanh', 'cuong che', 'het han vao cang', 'chua check out', 'quy trinh'],
      answer: function () {
        return '<p><strong>Quy trình 3 bước điều hành cổng SaigonPort:</strong></p>' +
          '<ul>' +
          '<li><strong>Bước 1 — Bảo vệ (Vào cảng):</strong> Quét QR xe, hệ thống tự kiểm tra hạn vào cảng &amp; chuyến chưa ra. Bảo vệ có thể bấm <strong>Sửa nhanh</strong> để cập nhật đầu kéo/rơ-moóc/loại hàng/tải trọng, nhập <em>NV nhập liệu</em> rồi bấm <strong>Xác nhận vào cảng</strong> (<code>DANG_TRONG_CANG</code>).</li>' +
          '<li><strong>Bước 2 — Tally Cầu Cảng:</strong> Quét QR xe đang trong cảng, nhập <strong>Trọng lượng hàng đã nhận</strong> (kg/tấn) và ghi chú (nếu có) để chuyển sang <code>DA_CAN_CHO_RA</code>.</li>' +
          '<li><strong>Bước 3 — Bảo vệ (Ra cổng):</strong> Quét QR đối chiếu trọng lượng Tally và bấm <strong>Xác nhận cho ra cổng</strong> (<code>DA_RA_CONG</code>). Nếu xe không bốc hàng, tick tùy chọn cho ra không cần Tally.</li>' +
          '</ul>';
      }
    },
    {
      id: 'tally_flow',
      keywords: ['tally', 'cau cang', 'trong luong', 'can hang', 'da can', 'nhap ky', 'nhap tan', 'gui trung'],
      answer: function () {
        return '<p><strong>Nghiệp vụ Tally Cầu Cảng:</strong></p>' +
          '<ul>' +
          '<li>Đăng nhập tài khoản bộ phận <strong>Tally</strong> (hoặc mở camera quét QR / bấm chọn xe trong mục <em>Xe chờ Tally cân hàng</em>).</li>' +
          '<li>Nhập <strong>Trọng lượng hàng đã nhận</strong>, chọn đơn vị <strong>Tấn</strong> hoặc <strong>kg</strong>, chỉnh sửa loại hàng/ghi chú nếu cần rồi bấm <strong>Lưu trọng lượng Tally</strong>.</li>' +
          '<li>Nút gửi sẽ tự khóa khi đang lưu và hiện banner xác nhận thành công rõ ràng để tránh gửi trùng khi mạng 4G chập chờn.</li>' +
          '</ul>';
      }
    },
    {
      id: 'admin_settings_excel',
      keywords: ['admin', 'quan tri', 'cai dat', 'excel', 'xls', 'tai file', 'google sheet', 'link sheet', 'tai khoan nhan vien', 'che do xem'],
      answer: function () {
        var html = '<p><strong>Chức năng dành riêng cho Quản trị viên (ADMIN):</strong></p>' +
          '<ul>' +
          '<li><strong>Chuyển chế độ xem:</strong> Ở sidebar có bộ chọn xem giao diện theo vai trò <em>Bảo vệ</em> hoặc <em>Tally</em>.</li>' +
          '<li><strong>Cài đặt hệ thống (tab Cài đặt):</strong> Cập nhật Google Apps Script URL, kiểm tra kết nối, khởi tạo lại bảng Sheet, tạo/khóa tài khoản nhân viên.</li>' +
          '<li><strong>Google Sheet &amp; Excel:</strong> Có 2 nút đặt cạnh nhau giúp <strong>Mở Google Sheet</strong> trực tiếp hoặc <strong>Tải file Excel (.xls)</strong> toàn bộ dữ liệu về máy ngay lập tức.</li>' +
          '</ul>';
        if (isAdmin()) {
          html += '<div class="ai-inline-actions"><button type="button" class="ai-action-btn" data-ai-nav="settings">Mở tab Cài đặt</button></div>';
        }
        return html;
      }
    },
    {
      id: 'autofill_tool',
      keywords: ['auto fill', 'autofill', 'cong ty me', 'xe vao cang', 'nhap lieu nhanh', 'powershell', 'script', 'field map', 'quet o nhap'],
      answer: function () {
        return '<p><strong>Công cụ hỗ trợ nhập liệu Auto-Fill (<code>auto-fill/AutoNhapCang.ps1</code>):</strong></p>' +
          '<ul>' +
          '<li>Giúp tự động lấy dữ liệu hồ sơ xe theo mã <code>ID_XE</code> hoặc biển số từ hệ thống để điền sang phần mềm <strong>"Xe Vao Cang"</strong> của công ty mẹ chỉ bằng 1 click.</li>' +
          '<li>Nếu chưa nhận đủ ô nhập trên máy trạm mới, bấm nút <strong>Quét ô nhập của sổ đích</strong> trên tool một lần để tự động map tọa độ/ControlId vào <code>field_map.json</code>.</li>' +
          '<li>Ngoài ra có sẵn chế độ giả lập form test và mẫu Excel để kiểm thử trước khi chạy thật.</li>' +
          '</ul>';
      }
    },
    {
      id: 'login_troubleshoot',
      keywords: ['khong dang nhap duoc', 'quen mat khau', 'sai mat khau', 'khong tim thay tai khoan', 'bo phan', 'vai tro'],
      answer: function () {
        return '<p><strong>Xử lý khi không đăng nhập được:</strong></p>' +
          '<ul>' +
          '<li><strong>Nhân viên cảng:</strong> Kiểm tra lại <em>Tên đăng nhập</em> và <em>Mật khẩu</em> được cấp trong sheet <code>TAI_KHOAN</code> (cột trạng thái phải là Đang hoạt động). Có thể bấm biểu tượng con mắt để kiểm tra mật khẩu gõ đúng chưa.</li>' +
          '<li><strong>Tài xế:</strong> Chọn đúng tab <strong>Tài xế (Biển số xe)</strong>, nhập biển số đầu kéo khớp với hồ sơ đã đăng ký (không cần mật khẩu).</li>' +
          '<li>Nếu báo mất kết nối hoặc URL chưa đúng, liên hệ <strong>Quản trị viên (ADMIN)</strong> để kiểm tra cấu hình Apps Script.</li>' +
          '</ul>';
      }
    },
    {
      id: 'tech_troubleshoot',
      keywords: ['camera', 'khong mo camera', 'loi khoa', 'thoi gian cho khoa', 'cham', 'dong bo', 'am thanh', 'tieng bip', 'sang toi', 'thu gon', 'dang xuat'],
      answer: function () {
        return '<p><strong>Mẹo &amp; Xử lý sự cố kỹ thuật:</strong></p>' +
          '<ul>' +
          '<li><strong>Camera không lên:</strong> Trình duyệt yêu cầu chạy trên <code>HTTPS</code> (hoặc <code>localhost</code>) và bạn phải bấm <strong>Cho phép (Allow)</strong> quyền truy cập Camera.</li>' +
          '<li><strong>Đồng bộ &amp; Âm thanh:</strong> Hệ thống tự đồng bộ mỗi <strong>1 giây</strong> khi ở trạng thái <em>Trực tuyến</em>. Có thể bật/tắt tiếng bíp khi quét QR ở nút loa trên thanh header.</li>' +
          '<li><strong>Giao diện &amp; Đăng xuất:</strong> Dùng nút mặt trăng/mặt trời để đổi Sáng/Tối, nút mũi tên ở sidebar để thu gọn thanh bên; khi bấm Đăng xuất hệ thống sẽ hiện popup hỏi xác nhận để tránh bấm nhầm.</li>' +
          '</ul>';
      }
    }
  ];

  function matchAiKnowledgeTopic(normQuery) {
    var bestTopic = null;
    var bestScore = 0;

    AI_KNOWLEDGE_BASE.forEach(function (topic) {
      var score = 0;
      topic.keywords.forEach(function (kw) {
        if (normQuery.indexOf(kw) !== -1) {
          score += kw.length >= 8 ? 3 : 2;
        } else {
          var tokens = kw.split(' ');
          var matched = 0;
          tokens.forEach(function (tk) {
            if (tk.length >= 3 && normQuery.indexOf(tk) !== -1) matched++;
          });
          if (tokens.length >= 2 && matched === tokens.length) {
            score += 2;
          } else if (tokens.length >= 3 && matched >= tokens.length - 1) {
            score += 1;
          }
        }
      });
      if (score > bestScore) {
        bestScore = score;
        bestTopic = topic;
      }
    });

    if (bestTopic && bestScore >= 2) {
      return bestTopic.answer();
    }

    var fallbackBtns = getAiSuggestionsForRole().slice(0, 3).map(function (s) {
      return '<button type="button" class="ai-action-btn" data-ai-ask="' + escapeHtml(s) + '">' + escapeHtml(s) + '</button>';
    }).join('');

    return '<p>Tôi chưa hiểu rõ câu hỏi của bạn, nhưng bạn có thể hỏi tôi theo các cách sau:</p>' +
      '<ul>' +
      '<li>Nhập thẳng <strong>biển số xe</strong> (vd: <code>51C-92647</code>) hoặc mã <code>CSG-...</code> để tra cứu trạng thái thực tế.</li>' +
      '<li>Hỏi về: <em>đăng ký QR, xe vào/ra, xe không bốc hàng, cân Tally, nhân viên nhập liệu, xuất Excel, Auto-Fill, tài xế</em>.</li>' +
      '</ul>' +
      '<div class="ai-inline-actions">' + fallbackBtns + '</div>';
  }
})();
