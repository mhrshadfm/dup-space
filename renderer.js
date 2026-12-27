// ==========================================================================
// DUP SPACE - Frontend Renderer & Interactive Controller
// ==========================================================================

let currentSpaces = [];
let currentSettings = { baseDir: 'C:\\AppSpaces' };
let selectedExeData = null;
let activeContextSpace = null;
let deletingSpace = null;
let toastTimeout = null;
let previewRequest = 0;

// DOM Elements
const btnClose = document.getElementById('btn-close');
const btnMinimize = document.getElementById('btn-minimize');
const btnMaximize = document.getElementById('btn-maximize');

const searchInput = document.getElementById('search-input');
const clearSearchBtn = document.getElementById('clear-search-btn');
const btnNewSpace = document.getElementById('btn-new-space');
const btnSettings = document.getElementById('btn-settings');
const spacesCountBadge = document.getElementById('spaces-count-badge');
const storageNote = document.getElementById('storage-note');

const emptyState = document.getElementById('empty-state');
const emptyDropzone = document.getElementById('empty-dropzone');
const btnEmptyNew = document.getElementById('btn-empty-new');
const btnEmptyBrowse = document.getElementById('btn-empty-browse');

const gridContainer = document.getElementById('grid-container');
const spacesGrid = document.getElementById('spaces-grid');

// Modals
const creationModal = document.getElementById('creation-modal');
const btnCloseModal = document.getElementById('btn-close-modal');
const btnCancelCreate = document.getElementById('btn-cancel-create');
const spaceForm = document.getElementById('space-form');

const unselectedAppDropzone = document.getElementById('unselected-app-dropzone');
const selectedAppBox = document.getElementById('selected-app-box');
const selectedAppIcon = document.getElementById('selected-app-icon');
const selectedAppName = document.getElementById('selected-app-name');
const selectedAppPath = document.getElementById('selected-app-path');
const btnChangeExe = document.getElementById('btn-change-exe');

const inputSpaceName = document.getElementById('input-space-name');
const quickPills = document.querySelectorAll('.quick-pill');
const detectionBadge = document.getElementById('detection-badge');
const detectionText = document.getElementById('detection-text');

const btnToggleAdvanced = document.getElementById('btn-toggle-advanced');
const advancedDrawer = document.getElementById('advanced-drawer');
const selectMode = document.getElementById('select-mode');
const inputCustomArgs = document.getElementById('input-custom-args');
const profilePreviewPath = document.getElementById('profile-preview-path');

// Settings Modal
const settingsModal = document.getElementById('settings-modal');
const btnCloseSettings = document.getElementById('btn-close-settings');
const btnSaveSettings = document.getElementById('btn-save-settings');
const settingBaseDir = document.getElementById('setting-base-dir');
const btnBrowseBaseDir = document.getElementById('btn-browse-base-dir');
const btnCreateAppShortcut = document.getElementById('btn-create-app-shortcut');

// Delete Modal
const deleteModal = document.getElementById('delete-modal');
const deleteSubtitle = document.getElementById('delete-subtitle');
const checkDeleteData = document.getElementById('check-delete-data');
const deleteFolderPath = document.getElementById('delete-folder-path');
const btnCancelDelete = document.getElementById('btn-cancel-delete');
const btnConfirmDelete = document.getElementById('btn-confirm-delete');

// Context Menu
const contextMenu = document.getElementById('context-menu');
const menuShortcut = document.getElementById('menu-shortcut');
const menuExportBat = document.getElementById('menu-export-bat');
const menuOpenFolder = document.getElementById('menu-open-folder');
const menuDelete = document.getElementById('menu-delete');

// Drag Overlay & Toast
const dragOverlay = document.getElementById('drag-overlay');
const toast = document.getElementById('toast');
const toastIcon = document.getElementById('toast-icon');
const toastMessage = document.getElementById('toast-message');

// ==========================================================================
// TOAST NOTIFICATIONS
// ==========================================================================

function showToast(message, type = 'success') {
  if (toastTimeout) clearTimeout(toastTimeout);

  toastMessage.textContent = message;
  toast.classList.remove('hidden', 'error');

  if (type === 'error') {
    toast.classList.add('error');
    toastIcon.textContent = '✕';
  } else {
    toastIcon.textContent = '✓';
  }

  toastTimeout = setTimeout(() => {
    toast.classList.add('hidden');
  }, 3200);
}

// Electron wraps errors from the main process in technical text. Show only the message.
function errorText(err) {
  return String(err?.message || err).replace(/^Error invoking remote method '[^']*': (?:\w*Error: )?/, '');
}

// ==========================================================================
// INITIALIZATION & STORE
// ==========================================================================

async function init() {
  setupWindowControls();
  setupEventListeners();
  await loadStoreData();
  document.getElementById('app-version').textContent = `Version ${await window.api.getVersion()}`;
  setInterval(refreshLaunchTimes, 60000);
}

async function loadStoreData() {
  try {
    const store = await window.api.getStore();
    currentSpaces = store.spaces || [];
    currentSettings = store.settings || { baseDir: 'C:\\AppSpaces' };
    showBaseDir();
    renderSpaces();
    if (store.recovered) {
      showToast('Your spaces list was damaged, so the last backup was restored.');
    }
  } catch (err) {
    showToast(`Could not load your spaces: ${errorText(err)}`, 'error');
  }
}

function showBaseDir() {
  settingBaseDir.value = currentSettings.baseDir;
  storageNote.textContent = currentSettings.baseDir;
}

// ==========================================================================
// WINDOW CONTROLS
// ==========================================================================

function setupWindowControls() {
  btnClose.addEventListener('click', () => window.api.close());
  btnMinimize.addEventListener('click', () => window.api.minimize());
  btnMaximize.addEventListener('click', () => window.api.maximize());

  const titlebar = document.querySelector('.titlebar');
  if (titlebar) {
    titlebar.addEventListener('dblclick', (e) => {
      if (e.target.closest('button') || e.target.closest('input')) return;
      window.api.maximize();
    });
  }

  if (window.api.onMaximizeChange) {
    window.api.onMaximizeChange(isMax => {
      btnMaximize.title = isMax ? 'Restore' : 'Maximize';
      document.body.classList.toggle('window-maximized', isMax);
    });
  }
}

// ==========================================================================
// RENDERING
// ==========================================================================

function formatRelativeTime(timestamp) {
  if (!timestamp) return 'Never launched';
  const diff = Date.now() - timestamp;
  const seconds = Math.floor(diff / 1000);
  if (seconds < 60) return 'Just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

function getModeDisplay(mode) {
  switch (mode) {
    case 'ide':
      return { tag: 'IDE Mode', icon: '⚡', hint: 'Isolated Data & Extensions' };
    case 'browser':
      return { tag: 'Chromium Mode', icon: '🌐', hint: 'Isolated User Data' };
    case 'firefox':
      return { tag: 'Firefox Mode', icon: '🦊', hint: 'Isolated Firefox Profile' };
    default:
      return { tag: 'Standard Mode', icon: '📦', hint: 'Isolated AppData' };
  }
}

function refreshLaunchTimes() {
  currentSpaces.forEach(space => {
    const label = spacesGrid.querySelector(`[data-id="${space.id}"] .card-meta-time span`);
    if (label) label.textContent = formatRelativeTime(space.lastLaunched);
  });
}

function renderSpaces() {
  const query = searchInput.value.trim().toLowerCase();
  const filtered = currentSpaces.filter(s => {
    if (!query) return true;
    return (
      (s.name && s.name.toLowerCase().includes(query)) ||
      (s.appName && s.appName.toLowerCase().includes(query)) ||
      (s.appMode && s.appMode.toLowerCase().includes(query))
    );
  });

  spacesCountBadge.textContent = `${currentSpaces.length} ${currentSpaces.length === 1 ? 'Space' : 'Spaces'}`;

  if (currentSpaces.length === 0) {
    emptyState.classList.remove('hidden');
    gridContainer.classList.add('hidden');
    return;
  }

  emptyState.classList.add('hidden');
  gridContainer.classList.remove('hidden');

  if (filtered.length === 0) {
    spacesGrid.innerHTML = `
      <div style="grid-column: 1 / -1; text-align: center; padding: 48px; color: var(--text-secondary);">
        <p style="font-size: 15px; font-weight: 500;">No spaces match "${escapeHtml(query)}"</p>
      </div>
    `;
    return;
  }

  spacesGrid.innerHTML = '';

  filtered.forEach(space => {
    const card = document.createElement('div');
    card.className = 'space-card';
    card.dataset.id = space.id;

    const modeInfo = getModeDisplay(space.appMode);
    const lastLaunched = formatRelativeTime(space.lastLaunched);

    const iconHtml = space.icon
      ? `<img src="${escapeHtml(space.icon)}" class="card-icon-img" alt="${escapeHtml(space.appName)}" />`
      : `<div class="card-icon-fallback">${escapeHtml(space.appName.charAt(0) || 'S')}</div>`;

    card.innerHTML = `
      <div class="card-top">
        <div class="card-icon-container">
          ${iconHtml}
        </div>
        <button class="btn-card-more" data-id="${space.id}" title="Options">
          <svg viewBox="0 0 16 16" fill="currentColor">
            <circle cx="8" cy="3" r="1.5" />
            <circle cx="8" cy="8" r="1.5" />
            <circle cx="8" cy="13" r="1.5" />
          </svg>
        </button>
      </div>

      <div class="card-body">
        <div class="card-title-row">
          <span class="card-app-name" title="${escapeHtml(space.appName)}">${escapeHtml(space.appName)}</span>
          <span class="space-pill-badge">${escapeHtml(space.name)}</span>
        </div>

        <div class="card-mode-row">
          <span class="mode-tag">${modeInfo.icon} ${modeInfo.tag}</span>
        </div>

        <div class="card-meta-time">
          <span>${lastLaunched}</span>
        </div>
      </div>

      <div class="card-footer">
        <button class="btn btn-primary btn-launch" data-id="${space.id}">
          <svg viewBox="0 0 24 24">
            <path d="M8 5v14l11-7z"/>
          </svg>
          <span>Launch</span>
        </button>
      </div>
    `;

    // Event listeners on card buttons
    const moreBtn = card.querySelector('.btn-card-more');
    moreBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      openContextMenu(space, moreBtn);
    });

    const launchBtn = card.querySelector('.btn-launch');
    launchBtn.addEventListener('click', () => {
      handleLaunch(space, launchBtn);
    });

    spacesGrid.appendChild(card);
  });
}

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ==========================================================================
// LAUNCH ACTION
// ==========================================================================

async function handleLaunch(space, buttonEl) {
  try {
    buttonEl.disabled = true;
    buttonEl.innerHTML = `
      <span style="display:inline-block; animation: spin 1s linear infinite;">✦</span>
      <span>Launching...</span>
    `;

    const res = await window.api.launchSpace(space.id);
    if (res && res.success) {
      showToast(`Launched ${space.appName} (${space.name})!`);
      // Update local timestamp
      space.lastLaunched = res.lastLaunched;
      renderSpaces();
    }
  } catch (err) {
    showToast(errorText(err), 'error');
  } finally {
    buttonEl.disabled = false;
    buttonEl.innerHTML = `
      <svg viewBox="0 0 24 24">
        <path d="M8 5v14l11-7z"/>
      </svg>
      <span>Launch</span>
    `;
  }
}

// ==========================================================================
// CONTEXT MENU (•••)
// ==========================================================================

function openContextMenu(space, anchorBtn) {
  activeContextSpace = space;
  const rect = anchorBtn.getBoundingClientRect();

  contextMenu.classList.remove('hidden');
  const { offsetWidth: width, offsetHeight: height } = contextMenu;
  const below = rect.bottom + 6;
  const top = below + height + 8 <= window.innerHeight ? below : rect.top - height - 6;
  contextMenu.style.top = `${Math.max(8, top)}px`;
  contextMenu.style.left = `${Math.max(8, Math.min(rect.right - 180, window.innerWidth - width - 8))}px`;
}

function closeContextMenu() {
  activeContextSpace = null;
  contextMenu.classList.add('hidden');
}

// ==========================================================================
// CREATION SHEET WORKFLOW
// ==========================================================================

function openCreationSheet(preloadedExe = null) {
  closeContextMenu();
  spaceForm.reset();
  advancedDrawer.classList.remove('open');
  btnToggleAdvanced.classList.remove('expanded');
  const label = document.getElementById('advanced-toggle-label');
  if (label) label.textContent = 'Advanced Options ▾';

  if (preloadedExe) {
    setExecutable(preloadedExe);
  } else {
    resetExecutable();
  }

  updateProfilePreview();
  creationModal.classList.remove('hidden');

  setTimeout(() => {
    inputSpaceName.focus();
    inputSpaceName.select();
  }, 100);
}

function closeCreationSheet() {
  creationModal.classList.add('hidden');
  resetExecutable();
}

function resetExecutable() {
  selectedExeData = null;
  selectedAppBox.classList.add('hidden');
  unselectedAppDropzone.classList.remove('hidden');
  detectionText.textContent = 'Select an application to auto-detect mode';
  detectionBadge.style.opacity = '0.6';
  selectMode.value = 'auto';
  inputCustomArgs.value = '';
}

function setExecutable(exeInfo) {
  selectedExeData = exeInfo;
  selectedAppName.textContent = exeInfo.appName;
  selectedAppPath.textContent = exeInfo.exePath;
  selectedAppPath.title = exeInfo.exePath;

  if (exeInfo.icon) {
    selectedAppIcon.src = exeInfo.icon;
  } else {
    selectedAppIcon.src = 'assets/icon.png';
  }

  unselectedAppDropzone.classList.add('hidden');
  selectedAppBox.classList.remove('hidden');

  // Suggest a space name that this app doesn't use yet
  if (!inputSpaceName.value.trim()) {
    const taken = currentSpaces
      .filter(s => s.appName.toLowerCase() === exeInfo.appName.toLowerCase())
      .map(s => s.name.toLowerCase());
    let suggestion = ['Work', 'Personal'].find(name => !taken.includes(name.toLowerCase()));
    for (let n = 3; !suggestion; n++) {
      if (!taken.includes(`account ${n}`)) suggestion = `Account ${n}`;
    }
    inputSpaceName.value = suggestion;
  }

  // Update mode badge
  const modeInfo = getModeDisplay(exeInfo.detectedMode);
  detectionText.textContent = `Auto-Detected: ${modeInfo.tag} (${modeInfo.hint})`;
  detectionBadge.style.opacity = '1';

  updateProfilePreview();
}

async function handleBrowseExe() {
  try {
    const res = await window.api.selectExe();
    if (res) {
      setExecutable(res);
    }
  } catch (err) {
    showToast(errorText(err), 'error');
  }
}

async function updateProfilePreview() {
  const request = ++previewRequest;
  const folder = await window.api.previewFolder(
    selectedExeData ? selectedExeData.appName : 'AppName',
    inputSpaceName.value.trim() || 'SpaceName'
  );
  // Ignore answers that arrive after newer typing.
  if (request === previewRequest) profilePreviewPath.textContent = folder;
}

async function handleCreateSpace() {
  if (!selectedExeData || !selectedExeData.exePath) {
    showToast('Please select an application (.exe) first', 'error');
    return;
  }

  const spaceName = inputSpaceName.value.trim();
  if (!spaceName) {
    showToast('Please provide an Account / Space name', 'error');
    inputSpaceName.focus();
    return;
  }

  // Check duplicate
  const duplicate = currentSpaces.find(
    s => s.appName.toLowerCase() === selectedExeData.appName.toLowerCase() &&
         s.name.toLowerCase() === spaceName.toLowerCase()
  );
  if (duplicate) {
    showToast(`A space named "${spaceName}" already exists for ${selectedExeData.appName}`, 'error');
    return;
  }

  const modeVal = selectMode.value;
  const effectiveMode = modeVal === 'auto' ? selectedExeData.detectedMode : modeVal;

  const payload = {
    appName: selectedExeData.appName,
    name: spaceName,
    exePath: selectedExeData.exePath,
    appMode: effectiveMode,
    customArgs: inputCustomArgs.value.trim(),
    icon: selectedExeData.icon
  };

  try {
    const created = await window.api.createSpace(payload);
    currentSpaces.push(created);
    searchInput.value = '';
    clearSearchBtn.classList.add('hidden');
    renderSpaces();
    closeCreationSheet();
    showToast(`Space created for ${created.appName} (${created.name})!`);
  } catch (err) {
    showToast(errorText(err), 'error');
  }
}

// ==========================================================================
// DELETE SHEET
// ==========================================================================

function openDeleteModal(space) {
  closeContextMenu();
  deletingSpace = space;
  deleteSubtitle.textContent = `Are you sure you want to remove "${space.appName} (${space.name})"?`;

  deleteFolderPath.textContent = space.profileRoot;

  checkDeleteData.checked = true;
  deleteModal.classList.remove('hidden');
}

function closeDeleteModal() {
  deletingSpace = null;
  deleteModal.classList.add('hidden');
}

async function confirmDelete() {
  if (!deletingSpace || btnConfirmDelete.disabled) return;
  btnConfirmDelete.disabled = true;
  try {
    const spaceId = deletingSpace.id;
    const deleteData = checkDeleteData.checked;
    const res = await window.api.deleteSpace(spaceId, deleteData);

    currentSpaces = currentSpaces.filter(s => s.id !== spaceId);
    renderSpaces();
    closeDeleteModal();
    if (res.leftover) {
      showToast(`Space removed, but some files are left in ${res.leftover}`, 'error');
    } else {
      showToast('Space removed.');
    }
  } catch (err) {
    showToast(errorText(err), 'error');
  } finally {
    btnConfirmDelete.disabled = false;
  }
}

// ==========================================================================
// SETTINGS MODAL
// ==========================================================================

function openSettingsModal() {
  closeContextMenu();
  showBaseDir();
  settingsModal.classList.remove('hidden');
}

function closeSettingsModal() {
  settingsModal.classList.add('hidden');
}

async function handleBrowseBaseDir() {
  try {
    const folder = await window.api.selectFolder();
    if (folder) {
      currentSettings = await window.api.saveSettings({ baseDir: folder });
      showBaseDir();
      showToast(`New spaces will be stored in ${folder}`);
    }
  } catch (err) {
    showToast(errorText(err), 'error');
  }
}

async function handleCreateAppShortcut() {
  try {
    const res = await window.api.createAppDesktopShortcut();
    if (res && res.success) {
      showToast('Dup Space shortcut added to your desktop!');
    }
  } catch (err) {
    showToast(errorText(err), 'error');
  }
}

// ==========================================================================
// EVENT LISTENERS & SHORTCUTS
// ==========================================================================

function isOpen(modal) {
  return !modal.classList.contains('hidden');
}

async function handleDroppedFiles(files) {
  dragOverlay.classList.add('hidden');
  if (!files || !files.length) return;
  try {
    const program = await window.api.inspectExe(window.api.getPathForFile(files[0]));
    if (isOpen(creationModal)) setExecutable(program);
    else openCreationSheet(program);
  } catch (err) {
    showToast(errorText(err), 'error');
  }
}

function setupEventListeners() {
  // Search
  searchInput.addEventListener('input', () => {
    if (searchInput.value) {
      clearSearchBtn.classList.remove('hidden');
    } else {
      clearSearchBtn.classList.add('hidden');
    }
    renderSpaces();
  });

  clearSearchBtn.addEventListener('click', () => {
    searchInput.value = '';
    clearSearchBtn.classList.add('hidden');
    renderSpaces();
    searchInput.focus();
  });

  // New Space triggers
  btnNewSpace.addEventListener('click', () => openCreationSheet());
  btnEmptyNew.addEventListener('click', () => openCreationSheet());
  btnEmptyBrowse.addEventListener('click', async () => {
    await handleBrowseExe();
    if (selectedExeData) {
      openCreationSheet(selectedExeData);
    }
  });

  // Empty dropzone click anywhere
  if (emptyDropzone) {
    emptyDropzone.addEventListener('click', (e) => {
      if (e.target.closest('button')) return;
      openCreationSheet();
    });
  }

  // App Selection in Sheet
  unselectedAppDropzone.addEventListener('click', handleBrowseExe);
  btnChangeExe.addEventListener('click', handleBrowseExe);

  const btnChooseApp = document.getElementById('btn-choose-app');
  if (btnChooseApp) {
    btnChooseApp.addEventListener('click', (e) => {
      e.stopPropagation();
      handleBrowseExe();
    });
  }

  // Sheet inner dropzone drag & drop
  unselectedAppDropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    e.stopPropagation();
    unselectedAppDropzone.classList.add('drag-active');
  });

  unselectedAppDropzone.addEventListener('dragleave', (e) => {
    e.preventDefault();
    e.stopPropagation();
    unselectedAppDropzone.classList.remove('drag-active');
  });

  unselectedAppDropzone.addEventListener('drop', async (e) => {
    e.preventDefault();
    e.stopPropagation();
    unselectedAppDropzone.classList.remove('drag-active');
    await handleDroppedFiles(e.dataTransfer.files);
  });

  // Quick pills
  quickPills.forEach(pill => {
    pill.addEventListener('click', () => {
      inputSpaceName.value = pill.dataset.name;
      updateProfilePreview();
      inputSpaceName.focus();
    });
  });

  inputSpaceName.addEventListener('input', updateProfilePreview);

  // Advanced accordion
  btnToggleAdvanced.addEventListener('click', () => {
    const expanded = advancedDrawer.classList.toggle('open');
    btnToggleAdvanced.classList.toggle('expanded', expanded);
    const label = document.getElementById('advanced-toggle-label');
    if (label) {
      label.textContent = expanded ? 'Advanced Options ▴' : 'Advanced Options ▾';
    }
  });

  selectMode.addEventListener('change', () => {
    const mode = selectMode.value;
    const modeInfo = getModeDisplay(mode === 'auto' ? selectedExeData?.detectedMode : mode);
    document.getElementById('mode-hint').textContent = modeInfo.hint;
  });

  // Sheet Submit / Cancel
  spaceForm.addEventListener('submit', (e) => {
    e.preventDefault();
    handleCreateSpace();
  });
  btnCancelCreate.addEventListener('click', closeCreationSheet);
  btnCloseModal.addEventListener('click', closeCreationSheet);

  // Settings
  btnSettings.addEventListener('click', openSettingsModal);
  btnCloseSettings.addEventListener('click', closeSettingsModal);
  btnSaveSettings.addEventListener('click', closeSettingsModal);
  btnBrowseBaseDir.addEventListener('click', handleBrowseBaseDir);
  btnCreateAppShortcut.addEventListener('click', handleCreateAppShortcut);

  // Delete
  btnCancelDelete.addEventListener('click', closeDeleteModal);
  btnConfirmDelete.addEventListener('click', confirmDelete);
  const btnCloseDelete = document.getElementById('btn-close-delete');
  if (btnCloseDelete) {
    btnCloseDelete.addEventListener('click', closeDeleteModal);
  }

  // Context Menu Actions
  menuShortcut.addEventListener('click', async () => {
    if (!activeContextSpace) return;
    const space = activeContextSpace;
    closeContextMenu();
    try {
      await window.api.createDesktopShortcut(space.id);
      showToast(`Desktop shortcut created for ${space.appName} (${space.name})!`);
    } catch (err) {
      showToast(errorText(err), 'error');
    }
  });

  menuExportBat.addEventListener('click', async () => {
    if (!activeContextSpace) return;
    const space = activeContextSpace;
    closeContextMenu();
    try {
      const res = await window.api.exportBat(space.id);
      if (res && res.success) {
        showToast(`Exported launch script to: ${res.exportedPath}`);
      }
    } catch (err) {
      showToast(errorText(err), 'error');
    }
  });

  menuOpenFolder.addEventListener('click', async () => {
    if (!activeContextSpace) return;
    const space = activeContextSpace;
    closeContextMenu();
    try {
      await window.api.openFolder(space.id);
      showToast(`Opened folder for ${space.appName} (${space.name})`);
    } catch (err) {
      showToast(errorText(err), 'error');
    }
  });

  menuDelete.addEventListener('click', () => {
    if (!activeContextSpace) return;
    const space = activeContextSpace;
    openDeleteModal(space);
  });

  // Close context menu on outside click
  window.addEventListener('click', closeContextMenu);
  window.addEventListener('resize', closeContextMenu);
  document.querySelector('.main-content').addEventListener('scroll', closeContextMenu);

  // A space started from its desktop shortcut
  window.api.onSpacesChanged(loadStoreData);

  // Drag & Drop Handling
  window.addEventListener('dragover', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer && e.dataTransfer.types.includes('Files')) {
      dragOverlay.classList.remove('hidden');
    }
  });

  window.addEventListener('dragleave', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.clientX <= 0 || e.clientY <= 0 || e.clientX >= window.innerWidth || e.clientY >= window.innerHeight) {
      dragOverlay.classList.add('hidden');
    }
  });

  window.addEventListener('drop', async (e) => {
    e.preventDefault();
    e.stopPropagation();
    await handleDroppedFiles(e.dataTransfer.files);
  });

  // Keyboard Shortcuts
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeCreationSheet();
      closeSettingsModal();
      closeDeleteModal();
      closeContextMenu();
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') {
      e.preventDefault();
      // Don't clear a form that is already being filled in.
      if (![creationModal, settingsModal, deleteModal].some(isOpen)) openCreationSheet();
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      searchInput.focus();
    }
  });
}

// Start
document.addEventListener('DOMContentLoaded', init);
