const barcodeReaders = [
  "code_128_reader",
  "code_39_reader",
  "codabar_reader",
  "ean_reader",
  "ean_8_reader",
  "upc_reader",
  "upc_e_reader",
];

const imageUploadInput = document.getElementById("image-upload");
const startCameraButton = document.getElementById("start-camera-btn");
const captureImageButton = document.getElementById("capture-image-btn");
const stopCameraButton = document.getElementById("stop-camera-btn");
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
const submissionStatus = document.getElementById("submission-status");
const submissionPreview = document.getElementById("submission-preview");
const itemTypeInputs = Array.from(document.querySelectorAll('input[name="itemType"]'));
const submitTicketButton = document.getElementById("submit-ticket-btn");

let activeStream = null;
let supabaseClient = null;
let selectedImageFile = null;

function formatFileSize(bytes) {
  if (!bytes) {
    return "0 KB";
  }

  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }

  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function setSelectedImage(file, sourceLabel) {
  selectedImageFile = file;
  attachedImageStatus.textContent = `Validation image attached from ${sourceLabel}: ${file.name} (${formatFileSize(file.size)}).`;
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
  return `${ticketId}/validation.${getFileExtension(file)}`;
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
  const selectedItemType = itemTypeInputs.find((input) => input.checked)?.value || "";
  const config = window.SUPABASE_CONFIG || {};

  return {
    barcodeValue: ticketIdInput.value.trim(),
    truckName: truckNameInput.value.trim(),
    itemType: selectedItemType,
    diameter: diameterInput.value.trim(),
    scannedAt: new Date().toISOString(),
    source: config.sourceLabel || "ticket-intake-web",
  };
}

function validatePayload(payload) {
  if (!selectedImageFile) {
    return "Attach a validation image by uploading one or using Capture and scan.";
  }

  if (!payload.barcodeValue) {
    return "Scan a barcode or enter the barcode value before submitting.";
  }

  if (!payload.itemType) {
    return "Choose whether the ticket is for a hanger or leaner.";
  }

  if (!payload.truckName) {
    return "Enter the truck name before submitting.";
  }

  if (!payload.diameter) {
    return "Enter the diameter before submitting.";
  }

  return "";
}

async function uploadTicketImage(ticketId, storagePath) {
  const config = window.SUPABASE_CONFIG || {};
  const bucketName = config.bucket || "ticket-images";

  const {error: uploadError} = await supabaseClient.storage.from(bucketName).upload(storagePath, selectedImageFile, {
    contentType: selectedImageFile.type || "image/jpeg",
    upsert: false,
  });

  if (uploadError) {
    throw new Error(`Image upload failed: ${uploadError.message}`);
  }
}

async function savePayloadToSupabase(payload) {
  if (!supabaseClient) {
    setSubmissionState("Preview updated. Supabase save skipped because the client is not configured yet.", "idle");
    return;
  }

  const tableName = window.SUPABASE_CONFIG.table;
  const ticketId = crypto.randomUUID();
  const imageStoragePath = buildImageStoragePath(ticketId, selectedImageFile);
  const row = {
    id: ticketId,
    barcode_value: payload.barcodeValue,
    truck_name: payload.truckName,
    item_type: payload.itemType,
    diameter: payload.diameter,
    scanned_at: payload.scannedAt,
    source: payload.source,
    image_path: imageStoragePath,
    image_filename: selectedImageFile.name,
    image_mime_type: selectedImageFile.type || "image/jpeg",
    image_size_bytes: selectedImageFile.size,
  };

  setSubmissionState("Saving ticket and validation image to Supabase...", "working");
  submitTicketButton.disabled = true;

  try {
    await uploadTicketImage(ticketId, imageStoragePath);

    const {error} = await supabaseClient.from(tableName).insert([row]);

    if (error) {
      throw error;
    }

    setSubmissionState(`Ticket and validation image saved to Supabase table ${tableName}.`, "success");
  } catch (error) {
    console.error(error);
    setSubmissionState(`Supabase insert failed: ${error.message}`, "error");
  } finally {
    submitTicketButton.disabled = false;
  }
}

itemTypeInputs.forEach((input) => {
  input.addEventListener("change", () => {
    if (!input.checked) {
      return;
    }

    itemTypeInputs.forEach((otherInput) => {
      if (otherInput !== input) {
        otherInput.checked = false;
      }
    });
  });
});

imageUploadInput.addEventListener("change", (event) => {
  const [file] = event.target.files || [];

  if (!file) {
    return;
  }

  setSelectedImage(file, "uploaded image");

  const objectUrl = URL.createObjectURL(file);
  decodeImage(objectUrl, "uploaded image");

  setTimeout(() => {
    URL.revokeObjectURL(objectUrl);
  }, 1000);
});

startCameraButton.addEventListener("click", startCamera);
captureImageButton.addEventListener("click", captureFrameAndScan);
stopCameraButton.addEventListener("click", () => {
  stopCamera();
  setScanState("Camera stopped. You can upload an image or start the camera again.", "idle");
});

ticketForm.addEventListener("submit", (event) => {
  event.preventDefault();

  const payload = buildPayload();
  const validationMessage = validatePayload(payload);

  if (validationMessage) {
    setSubmissionState(validationMessage, "error");
    submissionPreview.textContent = JSON.stringify(payload, null, 2);
    return;
  }

  submissionPreview.textContent = JSON.stringify(payload, null, 2);
  savePayloadToSupabase(payload);
});

window.addEventListener("beforeunload", stopCamera);
initializeSupabase();
