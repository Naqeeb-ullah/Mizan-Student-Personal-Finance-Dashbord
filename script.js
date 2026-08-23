/**
 * DropVault - Core Ingest & Storage Controller
 * 
 * DESIGN PRINCIPLES:
 * - Isolation and strict encapsulation inside a self-invoked lifecycle closure.
 * - Solid state management with event-driven rendering pipelines.
 * - Graceful quota limits and local persistence error boundaries.
 * - Pro-grade file tracking and custom asset diagnostics.
 */

(function () {
  'use strict';

  // ==========================================================================
  // Global State Configuration
  // ==========================================================================
  const Config = {
    storageKey: 'dropvault_image_vault',
    maxFileSize: 2 * 1024 * 1024, // Strict 2MB ceiling to optimize client-side quota limit
    allowedTypes: ['image/png', 'image/jpeg', 'image/jpg', 'image/gif'],
    toastDuration: 3500,
    progressTickInterval: 50 // millisecond pacing of progress increments
  };

  const State = {
    vaultAssets: [], // Array representing saved file records
    activeUploadsCount: 0
  };

  // ==========================================================================
  // DOM Elements Selector Cache & Query Engine
  // ==========================================================================
  const DOM = {
    dropzone: document.getElementById('dropzone'),
    fileInput: document.getElementById('file-input'),
    errorContainer: document.getElementById('error-container'),
    errorText: document.getElementById('error-text'),
    btnCloseError: document.getElementById('btn-close-error'),
    uploadQueue: document.getElementById('upload-queue'),
    queueList: document.getElementById('queue-list'),
    galleryEmpty: document.getElementById('gallery-empty'),
    galleryGrid: document.getElementById('gallery-grid'),
    vaultStatusText: document.getElementById('vault-status-text'),
    btnClearVault: document.getElementById('btn-clear-vault'),
    globalToast: document.getElementById('global-toast'),
    toastMessage: document.getElementById('toast-message'),
    
    // Detailed View Modal Elements
    detailsModal: document.getElementById('details-modal'),
    modalOverlay: document.getElementById('modal-overlay'),
    modalImage: document.getElementById('modal-image'),
    modalFilename: document.getElementById('modal-filename'),
    modalType: document.getElementById('modal-type'),
    modalSize: document.getElementById('modal-size'),
    modalDate: document.getElementById('modal-date'),
    modalDownload: document.getElementById('modal-download'),
    modalDelete: document.getElementById('modal-delete'),
    modalClose: document.getElementById('modal-close')
  };

  // ==========================================================================
  // Helper Math & Utility Functions
  // ==========================================================================
  
  /**
   * Generates a unique secure pseudo-ID for tracked uploaded records
   */
  function generateUUID() {
    return 'asset_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
  }

  /**
   * Formats raw bytes to standard human-readable sizes
   */
  function formatBytes(bytes, decimals = 1) {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const dm = decimals < 0 ? 0 : decimals;
    const sizes = ['Bytes', 'KB', 'MB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
  }

  /**
   * Format standard timestamps for local visual representation
   */
  function formatTimestamp(timestampString) {
    const d = new Date(timestampString);
    return d.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true
    });
  }

  // ==========================================================================
  // UI Display & Feedback Managers
  // ==========================================================================

  /**
   * Triggers global floating green success notification
   */
  function showToast(message) {
    DOM.toastMessage.textContent = message;
    DOM.globalToast.classList.remove('hidden');
    
    // Reset any ongoing timeouts
    if (window.toastTimeout) {
      clearTimeout(window.toastTimeout);
    }
    
    window.toastTimeout = setTimeout(() => {
      DOM.globalToast.classList.add('hidden');
    }, Config.toastDuration);
  }

  /**
   * Triggers clean red inline error feedback panel with automatic dismiss timeout
   */
  function showError(message) {
    DOM.errorText.textContent = message;
    DOM.errorContainer.classList.remove('hidden');
    
    if (window.errorTimeout) {
      clearTimeout(window.errorTimeout);
    }
    
    window.errorTimeout = setTimeout(() => {
      DOM.errorContainer.classList.add('hidden');
    }, 6000);
  }

  /**
   * Hides the error banner immediately
   */
  function dismissError() {
    DOM.errorContainer.classList.add('hidden');
    if (window.errorTimeout) {
      clearTimeout(window.errorTimeout);
    }
  }

  // ==========================================================================
  // Persistence Layer Setup
  // ==========================================================================

  /**
   * Synchronizes the in-memory array to browser's client-side localStorage
   * Incorporates an error capture layer to intercept Quota limit blocks.
   */
  function serializeVault() {
    try {
      localStorage.setItem(Config.storageKey, JSON.stringify(State.vaultAssets));
      return true;
    } catch (error) {
      // Exceeded storage quota limit (typically ~5MB for whole localstorage in browser)
      console.error('Storage sync warning:', error);
      showError('LocalStorage capacity exceeded. Remove existing images to make room.');
      return false;
    }
  }

  /**
   * Pulls existing assets into state during initialization sequences
   */
  function deserializeVault() {
    const stored = localStorage.getItem(Config.storageKey);
    if (stored) {
      try {
        State.vaultAssets = JSON.parse(stored);
      } catch (err) {
        console.error('Corrupt storage payload. Flushing local cache.', err);
        State.vaultAssets = [];
        serializeVault();
      }
    } else {
      State.vaultAssets = [];
    }
  }

  // ==========================================================================
  // UI Renderer Pipelines
  // ==========================================================================

  /**
   * Updates state counters, list views, and toggles empty screens
   */
  function renderVaultGallery() {
    const totalFiles = State.vaultAssets.length;
    
    // Update numeric indicator labels
    DOM.vaultStatusText.textContent = `${totalFiles} client-persisted ${totalFiles === 1 ? 'file' : 'files'} online`;
    
    if (totalFiles === 0) {
      DOM.galleryEmpty.classList.remove('hidden');
      DOM.galleryGrid.classList.add('hidden');
      DOM.btnClearVault.classList.add('hidden');
      return;
    }
    
    DOM.galleryEmpty.classList.add('hidden');
    DOM.galleryGrid.classList.remove('hidden');
    DOM.btnClearVault.classList.remove('hidden');
    
    // Clean current rendered grid items
    DOM.galleryGrid.innerHTML = '';
    
    // Inject children in reverse chronological order (newest uploads first)
    [...State.vaultAssets].reverse().forEach(asset => {
      const card = document.createElement('div');
      card.className = 'gallery-card';
      card.id = asset.id;
      
      card.innerHTML = `
        <div class="gallery-image-wrapper">
          <img class="gallery-image" src="${asset.data}" alt="${asset.name}" loading="lazy">
        </div>
        <div class="gallery-card-overlay">
          <div class="gallery-card-actions">
            <button class="gallery-card-btn preview" aria-label="Inspect asset metadata">
              <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
                <circle cx="12" cy="12" r="3"></circle>
              </svg>
            </button>
            <button class="gallery-card-btn delete" aria-label="Delete asset from state">
              <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                <polyline points="3 6 5 6 21 6"></polyline>
                <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
              </svg>
            </button>
          </div>
          <div class="gallery-card-meta">
            <h4 class="gallery-card-filename">${asset.name}</h4>
            <span class="gallery-card-size">${formatBytes(asset.size)}</span>
          </div>
        </div>
      `;
      
      // Hook event listeners specifically to children targets within the overlay boundaries
      card.querySelector('.preview').addEventListener('click', (e) => {
        e.stopPropagation(); // Avoid triggering card outer click
        openDetailedView(asset.id);
      });
      
      card.querySelector('.delete').addEventListener('click', (e) => {
        e.stopPropagation();
        deleteAsset(asset.id);
      });
      
      // Whole card clicks open the detailed modal
      card.addEventListener('click', () => {
        openDetailedView(asset.id);
      });
      
      DOM.galleryGrid.appendChild(card);
    });
  }

  // ==========================================================================
  // Core Business Logics & Ingestion Flow
  // ==========================================================================

  /**
   * Processes native raw file list selections. Validates formats and manages counts.
   */
  function handleIncomingFiles(filesList) {
    if (!filesList || filesList.length === 0) return;
    
    // Dismiss any residual error panels
    dismissError();
    
    const validQueue = [];
    
    for (let i = 0; i < filesList.length; i++) {
      const file = filesList[i];
      
      // Trace Format Validation
      if (!Config.allowedTypes.includes(file.type)) {
        showError(`Format rejected: ${file.name || 'Unknown'}. Only JPG, PNG, and GIF images are permitted.`);
        continue;
      }
      
      // Trace Size Limits Validation
      if (file.size > Config.maxFileSize) {
        showError(`Payload too large: ${file.name}. File must be under ${formatBytes(Config.maxFileSize)}.`);
        continue;
      }
      
      validQueue.push(file);
    }
    
    // Kickstart asynchronous ingest sequences
    validQueue.forEach(file => {
      ingestAndSimulateUpload(file);
    });
  }

  /**
   * Utilizes FileReader API to capture raw image byte-sequences, then runs progress pipeline
   */
  function ingestAndSimulateUpload(file) {
    const reader = new FileReader();
    
    // State management: Notify active upload streams
    State.activeUploadsCount++;
    DOM.uploadQueue.classList.remove('hidden');
    
    // Register temporary random trackers to associate simulation targets with their DOM widgets
    const trackId = 'track_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5);
    
    // Prepare standard temporary queue node
    const queueItem = document.createElement('div');
    queueItem.className = 'queue-item';
    queueItem.id = trackId;
    
    queueItem.innerHTML = `
      <div class="queue-item-meta">
        <canvas class="queue-thumb-preview" id="thumb-${trackId}" width="32" height="32"></canvas>
        <div class="queue-details">
          <p class="queue-filename">${file.name}</p>
          <span class="queue-filesize font-mono">${formatBytes(file.size)}</span>
        </div>
        <span class="queue-percentage font-mono" id="pct-${trackId}">0%</span>
      </div>
      <div class="progress-bar-container">
        <div class="progress-bar-fill" id="fill-${trackId}"></div>
      </div>
    `;
    
    DOM.queueList.appendChild(queueItem);
    
    // Execute async reading of source image
    reader.onload = function (event) {
      const base64Data = event.target.result;
      
      // Render micro thumbnail onto visual canvas
      const canvas = document.getElementById(`thumb-${trackId}`);
      if (canvas) {
        const ctx = canvas.getContext('2d');
        const img = new Image();
        img.onload = function () {
          // Centered cover rendering math
          const scale = Math.max(canvas.width / img.width, canvas.height / img.height);
          const x = (canvas.width / 2) - (img.width / 2) * scale;
          const y = (canvas.height / 2) - (img.height / 2) * scale;
          ctx.drawImage(img, x, y, img.width * scale, img.height * scale);
        };
        img.src = base64Data;
      }
      
      // Kick off progression loop
      animateProgress(file, base64Data, trackId);
    };
    
    reader.onerror = function () {
      showError(`Read pipeline failed for image: ${file.name}`);
      finalizeTrackNode(trackId);
    };
    
    // Execute reader
    reader.readAsDataURL(file);
  }

  /**
   * Paces a realistic progress percentage flow proportional to payload parameters.
   */
  function animateProgress(file, base64Data, trackId) {
    const progressFill = document.getElementById(`fill-${trackId}`);
    const progressPct = document.getElementById(`pct-${trackId}`);
    
    let currentProgress = 0;
    
    // Pace increment: slightly throttled increments for larger payloads
    const sizeWeight = Math.max(1, (file.size / (1024 * 500))); // weight factors per 500KB chunk
    const velocity = (Math.random() * 6 + 4) / sizeWeight;       // logical step sizes
    
    const intervalId = setInterval(() => {
      currentProgress += velocity;
      
      if (currentProgress >= 100) {
        currentProgress = 100;
        clearInterval(intervalId);
        
        // Push successful asset metadata records to state
        const registerSuccessful = commitAssetToVault({
          id: generateUUID(),
          name: file.name,
          type: file.type || 'image/png',
          size: file.size,
          data: base64Data,
          uploadedAt: new Date().toISOString()
        });
        
        if (registerSuccessful) {
          progressFill.classList.add('success');
          progressPct.textContent = '100%';
          progressFill.style.width = '100%';
          
          // Toast notification feedback
          showToast(`Ingested ${file.name} successfully.`);
        } else {
          progressFill.style.background = 'var(--accent-error)';
          progressPct.textContent = 'Failed';
          progressPct.style.color = 'var(--accent-error)';
        }
        
        // Remove tracking item node from active queue gracefully
        setTimeout(() => {
          const itemNode = document.getElementById(trackId);
          if (itemNode) {
            itemNode.style.transition = 'opacity 0.3s ease, transform 0.3s ease';
            itemNode.style.opacity = '0';
            itemNode.style.transform = 'translateY(-10px)';
            
            setTimeout(() => {
              itemNode.remove();
              finalizeTrackNode(trackId);
            }, 300);
          } else {
            finalizeTrackNode(trackId);
          }
        }, 1000);
        
      } else {
        const rounded = Math.floor(currentProgress);
        progressFill.style.width = `${rounded}%`;
        progressPct.textContent = `${rounded}%`;
      }
    }, Config.progressTickInterval);
  }

  /**
   * Finalizes tracker node states and synchronizes queue screen displays
   */
  function finalizeTrackNode(trackId) {
    State.activeUploadsCount = Math.max(0, State.activeUploadsCount - 1);
    if (State.activeUploadsCount === 0) {
      DOM.uploadQueue.classList.add('hidden');
    }
  }

  /**
   * Safe transaction method wrapper to push images into storage state
   */
  function commitAssetToVault(assetObject) {
    // Avoid exact duplicate names if possible to keep assets recognizable
    const duplicateMatchName = State.vaultAssets.some(entry => entry.name === assetObject.name && entry.size === assetObject.size);
    if (duplicateMatchName) {
      const split = assetObject.name.lastIndexOf('.');
      if (split !== -1) {
        const title = assetObject.name.substring(0, split);
        const format = assetObject.name.substring(split);
        assetObject.name = `${title}_${Math.floor(Math.random() * 1000)}${format}`;
      }
    }

    State.vaultAssets.push(assetObject);
    
    const syncSuccess = serializeVault();
    if (syncSuccess) {
      renderVaultGallery();
      return true;
    } else {
      // Rollback memory assignment
      State.vaultAssets.pop();
      return false;
    }
  }

  /**
   * Deletes a precise image target from persistence state
   */
  function deleteAsset(id) {
    const originalLength = State.vaultAssets.length;
    State.vaultAssets = State.vaultAssets.filter(asset => asset.id !== id);
    
    if (State.vaultAssets.length !== originalLength) {
      serializeVault();
      renderVaultGallery();
      showToast('Asset deleted from browser filesystem.');
      
      // Close modal if running detailed inspect view of the deleted asset
      if (!DOM.detailsModal.classList.contains('hidden') && DOM.detailsModal.dataset.activeId === id) {
        closeDetailedView();
      }
    }
  }

  /**
   * Erases all persisted files safely upon user approval
   */
  function clearAllVaultAssets() {
    if (confirm('Are you absolutely sure you want to delete all stored files from your local browser vault? This action is permanent.')) {
      State.vaultAssets = [];
      serializeVault();
      renderVaultGallery();
      closeDetailedView();
      showToast('Vault fully cleared.');
    }
  }

  // ==========================================================================
  // Detailed View Modal Operations
  // ==========================================================================

  /**
   * Resolves target element, maps preview states, and launches the dialog
   */
  function openDetailedView(id) {
    const asset = State.vaultAssets.find(item => item.id === id);
    if (!asset) return;
    
    // Store metadata index context directly on DOM element for context actions
    DOM.detailsModal.dataset.activeId = id;
    
    DOM.modalImage.src = asset.data;
    DOM.modalImage.alt = asset.name;
    DOM.modalFilename.textContent = asset.name;
    DOM.modalType.textContent = asset.type;
    DOM.modalSize.textContent = formatBytes(asset.size) + ` (${asset.size.toLocaleString()} bytes)`;
    DOM.modalDate.textContent = formatTimestamp(asset.uploadedAt);
    
    // Configure action anchor paths
    DOM.modalDownload.href = asset.data;
    DOM.modalDownload.download = asset.name;
    
    // Show Modal
    DOM.detailsModal.classList.remove('hidden');
    document.body.style.overflow = 'hidden'; // Lock main scrolling threads
  }

  /**
   * Deactivates the detailed dialog
   */
  function closeDetailedView() {
    DOM.detailsModal.classList.add('hidden');
    DOM.detailsModal.removeAttribute('data-active-id');
    DOM.modalImage.src = '';
    document.body.style.overflow = ''; // Unlock main scrolling threads
  }

  // ==========================================================================
  // Event Bindings & Listeners setup
  // ==========================================================================

  function initializeEventListeners() {
    
    // Click Trigger mapping
    DOM.dropzone.addEventListener('click', () => {
      DOM.fileInput.click();
    });
    
    DOM.fileInput.addEventListener('change', (e) => {
      handleIncomingFiles(e.target.files);
      // Reset input value to allow re-uploading the same file if desired
      DOM.fileInput.value = '';
    });
    
    // Drag Over highlights
    DOM.dropzone.addEventListener('dragover', (e) => {
      e.preventDefault();
      e.stopPropagation();
      DOM.dropzone.classList.add('dragover');
    });
    
    DOM.dropzone.addEventListener('dragenter', (e) => {
      e.preventDefault();
      e.stopPropagation();
      DOM.dropzone.classList.add('dragover');
    });
    
    DOM.dropzone.addEventListener('dragleave', (e) => {
      e.preventDefault();
      e.stopPropagation();
      DOM.dropzone.classList.remove('dragover');
    });
    
    // File drops capture
    DOM.dropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      e.stopPropagation();
      DOM.dropzone.classList.remove('dragover');
      
      if (e.dataTransfer && e.dataTransfer.files) {
        handleIncomingFiles(e.dataTransfer.files);
      }
    });

    // Close buttons bindings
    DOM.btnCloseError.addEventListener('click', dismissError);
    DOM.btnClearVault.addEventListener('click', clearAllVaultAssets);
    
    DOM.modalClose.addEventListener('click', closeDetailedView);
    DOM.modalOverlay.addEventListener('click', closeDetailedView);
    
    // Modal Delete binding
    DOM.modalDelete.addEventListener('click', () => {
      const activeId = DOM.detailsModal.dataset.activeId;
      if (activeId) {
        if (confirm('Delete this file permanently?')) {
          deleteAsset(activeId);
        }
      }
    });
    
    // Keyboard safety: Close active overlays on Escape key hit
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (!DOM.detailsModal.classList.contains('hidden')) {
          closeDetailedView();
        }
        dismissError();
      }
    });
  }

  // ==========================================================================
  // Initial Bootup Sequence
  // ==========================================================================
  function boot() {
    deserializeVault();
    initializeEventListeners();
    renderVaultGallery();
  }

  // Kickstart execution
  window.addEventListener('DOMContentLoaded', boot);

})();
