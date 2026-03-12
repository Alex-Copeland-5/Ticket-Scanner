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
const scanPill = document.getElementById("scan-pill");
const submissionStatus = document.getElementById("submission-status");
const submissionPreview = document.getElementById("submission-preview");
const itemTypeInputs = Array.from(document.querySelectorAll('input[name="itemType"]'));
const submitTicketButton = document.getElementById("submit-ticket-btn");

let activeStream = null;
let supabaseClient = null;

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
  setSubmissionState(`Supabase connected. Form submissions will insert into the ${config.table} table.`, "success");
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

  const imageDataUrl = captureCanvas.toDataURL("image/jpeg", 0.95);
  decodeImage(imageDataUrl, "camera capture");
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

async function savePayloadToSupabase(payload) {
  if (!supabaseClient) {
    setSubmissionState("Preview updated. Supabase insert skipped because the client is not configured yet.", "idle");
    return;
  }

  const tableName = window.SUPABASE_CONFIG.table;
  const row = {
    barcode_value: payload.barcodeValue,
    truck_name: payload.truckName,
    item_type: payload.itemType,
    diameter: payload.diameter,
    scanned_at: payload.scannedAt,
    source: payload.source,
  };

  setSubmissionState("Saving ticket to Supabase...", "working");
  submitTicketButton.disabled = true;

  try {
    const {error} = await supabaseClient.from(tableName).insert([row]);

    if (error) {
      throw error;
    }

    setSubmissionState(`Ticket saved to Supabase table ${tableName}.`, "success");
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
