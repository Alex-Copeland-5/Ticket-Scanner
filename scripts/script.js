const barcodeReaders = [
  "code_128_reader",
  "code_39_reader",
  "codabar_reader",
  "ean_reader",
  "ean_8_reader",
  "upc_reader",
  "upc_e_reader",
];

const RECENT_TICKETS_KEY = "cc-service-recent-tickets";
const MAX_RECENT_TICKETS = 6;

const imageUploadInput = document.getElementById("image-upload");
const startCameraButton = document.getElementById("start-camera-btn");
const captureImageButton = document.getElementById("capture-image-btn");
const stopCameraButton = document.getElementById("stop-camera-btn");
const cancelEditButton = document.getElementById("cancel-edit-btn");
const cameraPreview = document.getElementById("camera-preview");
const captureCanvas = document.getElementById("capture-canvas");
const ticketForm = document.getElementById("ticket-form");
const ticketIdInput = document.getElementById("ticket-id");
const truckNameInput = document.getElementById("truck-name");
const diameterInput = document.getElementById("diameter");
const scanStatus = document.getElementById("scan-status");
const barcodeResult = document.getElementById("barcode-result");
const attachedImageStatus = document.getElementById("attached-image-status");
const scanPill = document.getElementById("scan-pill");
const formModePill = document.getElementById("form-mode-pill");
const submissionStatus = document.getElementById("submission-status");
const submissionPreview = document.getElementById("submission-preview");
const recentTicketsList = document.getElementById("recent-tickets-list");
const recentTicketsEmpty = document.getElementById("recent-tickets-empty");
const itemTypeInputs = Array.from(document.querySelectorAll('input[name="itemType"]'));
const submitTicketButton = document.getElementById("submit-ticket-btn");
const allowedTruckValues = Array.from(truckNameInput.options)
  .map((option) => option.value)
  .filter(Boolean);

let activeStream = null;
let supabaseClient = null;
let selectedImageFile = null;
let editingTicketId = null;
let existingImageMeta = null;
let recentTickets = loadRecentTickets();

function loadRecentTickets() {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(RECENT_TICKETS_KEY) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function persistRecentTickets() {
  sessionStorage.setItem(RECENT_TICKETS_KEY, JSON.stringify(recentTickets));
}

function formatFileSize(bytes) {
  if (!bytes) {
    return "0 KB";
  }

  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }

  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatTimestamp(value) {
  if (!value) {
    return "Just now";
  }

  return new Date(value).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function getSelectedItemType() {
  const checkedInputs = itemTypeInputs.filter((input) => input.checked);
  return checkedInputs.length === 1 ? checkedInputs[0].value : "";
}

function getImageMetaFromFile(file, imagePath) {
  return {
    imagePath,
    imageFilename: file.name,
    imageMimeType: file.type || "image/jpeg",
    imageSizeBytes: file.size,
  };
}

function setAttachedImageMessage(message) {
  attachedImageStatus.textContent = message;
}

function setSelectedImage(file, sourceLabel) {
  selectedImageFile = file;
  setAttachedImageMessage(
    `Validation image attached from ${sourceLabel}: ${file.name} (${formatFileSize(file.size)}).`,
  );
}

function clearSelectedImage() {
  selectedImageFile = null;
  existingImageMeta = null;
  imageUploadInput.value = "";
  setAttachedImageMessage("No validation image attached yet.");
}

function setExistingImage(imageMeta) {
  existingImageMeta = imageMeta;
  selectedImageFile = null;
  imageUploadInput.value = "";

  if (!imageMeta?.imagePath) {
    setAttachedImageMessage("No validation image attached yet.");
    return;
  }

  setAttachedImageMessage(
    `Keeping saved validation image: ${imageMeta.imageFilename || imageMeta.imagePath} (${formatFileSize(imageMeta.imageSizeBytes)}). Upload or capture a new image to replace it.`,
  );
}

function getFileExtension(file) {
  const extensionFromName = file.name.split(".").pop()?.toLowerCase();

  if (extensionFromName && extensionFromName !== file.name.toLowerCase()) {
    return extensionFromName;
  }

  if (file.type === "image/png") {
    return "png";
  }

  if (file.type === "image/webp") {
    return "webp";
  }

  return "jpg";
}

function buildImageStoragePath(ticketId, file) {
  return `${ticketId}/validation-${Date.now()}.${getFileExtension(file)}`;
}

function setSubmissionState(message, state = "idle") {
  submissionStatus.textContent = message;
  submissionStatus.dataset.state = state;
}

function initializeSupabase() {
  const config = window.SUPABASE_CONFIG;
  const supabaseFactory = window.supabase;
  const publicKey = config?.publishableKey || config?.anonKey || "";

  if (!supabaseFactory?.createClient) {
    setSubmissionState("Supabase client library failed to load. Check your network connection.", "error");
    return;
  }

  if (
    !config?.url ||
    !publicKey ||
    config.url.includes("your-project") ||
    publicKey.includes("your-publishable-key") ||
    publicKey.includes("your-anon-key")
  ) {
    setSubmissionState(
      "Supabase is not configured yet. Add your project URL and publishable key to scripts/supabase-config.js.",
      "idle",
    );
    return;
  }

  supabaseClient = supabaseFactory.createClient(config.url, publicKey);
  setSubmissionState(
    `Supabase connected. Form submissions will insert into ${config.table} and upload images to ${config.bucket}.`,
    "success",
  );
}

function setScanState(message, state = "idle") {
  scanStatus.textContent = message;
  scanPill.dataset.state = state;

  if (state === "success") {
    scanPill.textContent = "Barcode found";
    return;
  }

  if (state === "working") {
    scanPill.textContent = "Scanning";
    return;
  }

  if (state === "error") {
    scanPill.textContent = "Scan failed";
    return;
  }

  scanPill.textContent = "Waiting for scan";
}

function updateBarcodeResult(code, sourceLabel) {
  ticketIdInput.value = code;
  barcodeResult.textContent = `Ticket ID ${code} captured from ${sourceLabel}.`;
  setScanState(`Barcode decoded successfully from ${sourceLabel}.`, "success");
  refreshFormState();
}

function handleDecodeResult(result, sourceLabel) {
  const code = result?.codeResult?.code;

  if (!code) {
    barcodeResult.textContent = "No readable barcode was found in that image.";
    setScanState("Quagga could not detect a supported barcode. Try better lighting or a tighter image crop.", "error");
    return false;
  }

  updateBarcodeResult(code, sourceLabel);
  return true;
}

function decodeImage(source, sourceLabel) {
  setScanState(`Scanning ${sourceLabel}...`, "working");

  Quagga.decodeSingle(
    {
      decoder: {
        readers: barcodeReaders,
      },
      locate: true,
      src: source,
      numOfWorkers: 0,
      inputStream: {
        size: 1200,
      },
    },
    (result) => {
      handleDecodeResult(result, sourceLabel);
    },
  );
}

async function startCamera() {
  if (!navigator.mediaDevices?.getUserMedia) {
    setScanState("This browser does not support camera access.", "error");
    return;
  }

  try {
    activeStream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: {ideal: "environment"},
      },
    });

    cameraPreview.srcObject = activeStream;
    await cameraPreview.play();

    captureImageButton.disabled = false;
    stopCameraButton.disabled = false;
    startCameraButton.disabled = true;
    setScanState("Camera ready. Position the ticket barcode inside the frame, then capture an image.", "idle");
  } catch (error) {
    console.error(error);
    setScanState("Camera permission was denied or no camera was available.", "error");
  }
}

function stopCamera() {
  if (activeStream) {
    activeStream.getTracks().forEach((track) => track.stop());
  }

  activeStream = null;
  cameraPreview.srcObject = null;
  captureImageButton.disabled = true;
  stopCameraButton.disabled = true;
  startCameraButton.disabled = false;
}

function captureFrameAndScan() {
  if (!activeStream) {
    setScanState("Start the camera before trying to capture an image.", "error");
    return;
  }

  const width = cameraPreview.videoWidth;
  const height = cameraPreview.videoHeight;

  if (!width || !height) {
    setScanState("Camera feed is not ready yet. Try again in a moment.", "error");
    return;
  }

  captureCanvas.width = width;
  captureCanvas.height = height;

  const context = captureCanvas.getContext("2d");
  context.drawImage(cameraPreview, 0, 0, width, height);

  captureCanvas.toBlob(
    (blob) => {
      if (!blob) {
        setScanState("Camera capture failed. Try again.", "error");
        return;
      }

      const capturedFile = new File([blob], `ticket-capture-${Date.now()}.jpg`, {
        type: "image/jpeg",
        lastModified: Date.now(),
      });

      setSelectedImage(capturedFile, "camera capture");

      const objectUrl = URL.createObjectURL(capturedFile);
      decodeImage(objectUrl, "camera capture");

      setTimeout(() => {
        URL.revokeObjectURL(objectUrl);
      }, 1000);
    },
    "image/jpeg",
    0.95,
  );
}

function buildPayload() {
  const config = window.SUPABASE_CONFIG || {};

  return {
    barcodeValue: ticketIdInput.value.trim(),
    truckName: truckNameInput.value.trim(),
    itemType: getSelectedItemType(),
    diameter: diameterInput.value.trim(),
    scannedAt: new Date().toISOString(),
    source: config.sourceLabel || "ticket-intake-web",
  };
}

function validatePayload(payload) {
  const checkedCount = itemTypeInputs.filter((input) => input.checked).length;
  const diameterValue = Number.parseFloat(payload.diameter);
  const hasImage = Boolean(selectedImageFile || existingImageMeta?.imagePath);

  if (!hasImage) {
    return "Attach a validation image by uploading one or using Capture and scan.";
  }

  if (!payload.barcodeValue) {
    return "Scan a barcode or enter the barcode value before submitting.";
  }

  if (!allowedTruckValues.includes(payload.truckName)) {
    return "Choose a valid truck from the list before submitting.";
  }

  if (checkedCount !== 1 || !payload.itemType) {
    return "Choose one and only one item type before submitting.";
  }

  if (!payload.diameter) {
    return "Enter the diameter before submitting.";
  }

  if (!Number.isFinite(diameterValue) || diameterValue <= 0) {
    return "Enter a valid diameter greater than 0.";
  }

  return "";
}

function buildPreviewPayload(payload) {
  return {
    mode: editingTicketId ? "update-recent-ticket" : "insert-new-ticket",
    barcodeValue: payload.barcodeValue,
    truckName: payload.truckName,
    itemType: payload.itemType,
    diameter: payload.diameter,
    scannedAt: payload.scannedAt,
    source: payload.source,
    imageAttached: Boolean(selectedImageFile || existingImageMeta?.imagePath),
    imagePath: existingImageMeta?.imagePath || "",
    newImageName: selectedImageFile?.name || "",
  };
}

function updateSubmitButtonState() {
  const payload = buildPayload();
  const validationMessage = validatePayload(payload);

  submitTicketButton.disabled = Boolean(validationMessage);
  submitTicketButton.textContent = editingTicketId ? "Update recent ticket" : "Save ticket";
  formModePill.textContent = editingTicketId ? "Editing recent" : "New ticket";
  formModePill.dataset.state = editingTicketId ? "working" : "idle";
  cancelEditButton.hidden = !editingTicketId;
}

function refreshFormState() {
  submissionPreview.textContent = JSON.stringify(buildPreviewPayload(buildPayload()), null, 2);
  updateSubmitButtonState();
}

function updateRecentTickets(ticket) {
  recentTickets = [ticket, ...recentTickets.filter((existingTicket) => existingTicket.id !== ticket.id)].slice(
    0,
    MAX_RECENT_TICKETS,
  );
  persistRecentTickets();
  renderRecentTickets();
}

function renderRecentTickets() {
  recentTicketsList.innerHTML = "";
  recentTicketsEmpty.hidden = recentTickets.length > 0;

  recentTickets.forEach((ticket) => {
    const item = document.createElement("article");
    item.className = "recent-ticket-item";

    const topLine = document.createElement("div");
    topLine.className = "recent-ticket-topline";

    const barcode = document.createElement("span");
    barcode.className = "recent-ticket-barcode";
    barcode.textContent = ticket.barcodeValue;

    const time = document.createElement("span");
    time.className = "recent-ticket-time";
    time.textContent = `Saved ${formatTimestamp(ticket.savedAt)}`;

    topLine.append(barcode, time);

    const meta = document.createElement("div");
    meta.className = "recent-ticket-meta";
    meta.textContent = `${ticket.truckName} • ${ticket.itemType} • Diameter ${ticket.diameter}`;

    const editButton = document.createElement("button");
    editButton.type = "button";
    editButton.className = "button-secondary";
    editButton.textContent = "Edit this ticket";
    editButton.addEventListener("click", () => {
      loadRecentTicket(ticket.id);
    });

    item.append(topLine, meta, editButton);
    recentTicketsList.append(item);
  });
}

function setItemTypeValue(itemType) {
  itemTypeInputs.forEach((input) => {
    input.checked = input.value === itemType;
  });
}

function loadRecentTicket(ticketId) {
  const ticket = recentTickets.find((entry) => entry.id === ticketId);

  if (!ticket) {
    return;
  }

  editingTicketId = ticket.id;
  ticketIdInput.value = ticket.barcodeValue;
  truckNameInput.value = ticket.truckName;
  diameterInput.value = ticket.diameter;
  setItemTypeValue(ticket.itemType);
  barcodeResult.textContent = `Editing recent ticket ${ticket.barcodeValue}.`;
  setScanState("Recent ticket loaded. Update the fields you need to correct, then save again.", "idle");
  setExistingImage({
    imagePath: ticket.imagePath,
    imageFilename: ticket.imageFilename,
    imageMimeType: ticket.imageMimeType,
    imageSizeBytes: ticket.imageSizeBytes,
  });
  setSubmissionState(
    "Editing a recent ticket from this browser session. Upload or capture a new image only if you want to replace it.",
    "working",
  );
  refreshFormState();
  window.scrollTo({top: 0, behavior: "smooth"});
}

function resetForm() {
  editingTicketId = null;
  ticketForm.reset();
  itemTypeInputs.forEach((input) => {
    input.checked = false;
  });
  clearSelectedImage();
  barcodeResult.textContent = "No barcode scanned yet.";
  setScanState("Choose an image or start the camera to scan a barcode.", "idle");
  refreshFormState();
}

function buildTicketRecord(ticketId, payload, imageMeta) {
  return {
    id: ticketId,
    barcode_value: payload.barcodeValue,
    truck_name: payload.truckName,
    item_type: payload.itemType,
    diameter: payload.diameter,
    scanned_at: payload.scannedAt,
    source: payload.source,
    image_path: imageMeta?.imagePath || null,
    image_filename: imageMeta?.imageFilename || null,
    image_mime_type: imageMeta?.imageMimeType || null,
    image_size_bytes: imageMeta?.imageSizeBytes || null,
    updated_at: new Date().toISOString(),
  };
}

async function uploadSelectedImage(ticketId) {
  const config = window.SUPABASE_CONFIG || {};
  const bucketName = config.bucket || "ticket-images";
  const imagePath = buildImageStoragePath(ticketId, selectedImageFile);

  const {error: uploadError} = await supabaseClient.storage.from(bucketName).upload(imagePath, selectedImageFile, {
    contentType: selectedImageFile.type || "image/jpeg",
    upsert: false,
  });

  if (uploadError) {
    throw new Error(`Image upload failed: ${uploadError.message}`);
  }

  return getImageMetaFromFile(selectedImageFile, imagePath);
}

function getCurrentImageMeta() {
  if (selectedImageFile) {
    return null;
  }

  return existingImageMeta;
}

function buildRecentTicketEntry(ticketId, payload, imageMeta) {
  return {
    id: ticketId,
    barcodeValue: payload.barcodeValue,
    truckName: payload.truckName,
    itemType: payload.itemType,
    diameter: payload.diameter,
    imagePath: imageMeta?.imagePath || "",
    imageFilename: imageMeta?.imageFilename || "",
    imageMimeType: imageMeta?.imageMimeType || "",
    imageSizeBytes: imageMeta?.imageSizeBytes || 0,
    savedAt: new Date().toISOString(),
  };
}

function buildDuplicateMessage() {
  return editingTicketId
    ? "That barcode is already assigned to another ticket. Keep the original barcode or ask an admin to correct the older record."
    : "That barcode has already been submitted. Open the recent ticket below if it was one of your last entries, or ask an admin to correct an older record.";
}

async function savePayloadToSupabase(payload) {
  if (!supabaseClient) {
    setSubmissionState("Preview updated. Supabase save skipped because the client is not configured yet.", "idle");
    return;
  }

  const tableName = window.SUPABASE_CONFIG.table;
  const ticketId = editingTicketId || crypto.randomUUID();

  setSubmissionState(
    editingTicketId
      ? "Updating recent ticket and validation image in Supabase..."
      : "Saving ticket and validation image to Supabase...",
    "working",
  );
  submitTicketButton.disabled = true;

  try {
    let imageMeta = getCurrentImageMeta();

    if (selectedImageFile) {
      imageMeta = await uploadSelectedImage(ticketId);
    }

    const row = buildTicketRecord(ticketId, payload, imageMeta);

    if (editingTicketId) {
      const {error} = await supabaseClient.from(tableName).update(row).eq("id", ticketId);

      if (error) {
        throw error;
      }
    } else {
      const {error} = await supabaseClient.from(tableName).insert([row]);

      if (error) {
        throw error;
      }
    }

    updateRecentTickets(buildRecentTicketEntry(ticketId, payload, imageMeta));
    setSubmissionState(
      editingTicketId
        ? `Recent ticket ${payload.barcodeValue} updated successfully.`
        : `Ticket and validation image saved to Supabase table ${tableName}.`,
      "success",
    );
    resetForm();
  } catch (error) {
    console.error(error);

    if (error?.code === "23505" || `${error?.message || ""}`.toLowerCase().includes("duplicate")) {
      setSubmissionState(buildDuplicateMessage(), "error");
    } else {
      setSubmissionState(`Supabase insert failed: ${error.message}`, "error");
    }
  } finally {
    updateSubmitButtonState();
  }
}

itemTypeInputs.forEach((input) => {
  input.addEventListener("change", () => {
    if (!input.checked) {
      refreshFormState();
      return;
    }

    itemTypeInputs.forEach((otherInput) => {
      if (otherInput !== input) {
        otherInput.checked = false;
      }
    });

    refreshFormState();
  });
});

imageUploadInput.addEventListener("change", (event) => {
  const [file] = event.target.files || [];

  if (!file) {
    refreshFormState();
    return;
  }

  setSelectedImage(file, "uploaded image");

  const objectUrl = URL.createObjectURL(file);
  decodeImage(objectUrl, "uploaded image");

  setTimeout(() => {
    URL.revokeObjectURL(objectUrl);
  }, 1000);

  refreshFormState();
});

[ticketIdInput, truckNameInput, diameterInput].forEach((input) => {
  input.addEventListener("input", refreshFormState);
  input.addEventListener("change", refreshFormState);
});

startCameraButton.addEventListener("click", startCamera);
captureImageButton.addEventListener("click", captureFrameAndScan);
stopCameraButton.addEventListener("click", () => {
  stopCamera();
  setScanState("Camera stopped. You can upload an image or start the camera again.", "idle");
});
cancelEditButton.addEventListener("click", () => {
  setSubmissionState("Edit cancelled. You are back in new ticket mode.", "idle");
  resetForm();
});

ticketForm.addEventListener("submit", (event) => {
  event.preventDefault();

  const payload = buildPayload();
  const validationMessage = validatePayload(payload);

  if (validationMessage) {
    setSubmissionState(validationMessage, "error");
    submissionPreview.textContent = JSON.stringify(buildPreviewPayload(payload), null, 2);
    updateSubmitButtonState();
    return;
  }

  submissionPreview.textContent = JSON.stringify(buildPreviewPayload(payload), null, 2);
  savePayloadToSupabase(payload);
});

window.addEventListener("beforeunload", stopCamera);

renderRecentTickets();
initializeSupabase();
resetForm();
