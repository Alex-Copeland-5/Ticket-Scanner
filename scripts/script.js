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
const diameterInput = document.getElementById("diameter");
const scanStatus = document.getElementById("scan-status");
const barcodeResult = document.getElementById("barcode-result");
const scanPill = document.getElementById("scan-pill");
const submissionPreview = document.getElementById("submission-preview");
const itemTypeInputs = Array.from(document.querySelectorAll('input[name="itemType"]'));

let activeStream = null;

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

  return {
    barcodeValue: ticketIdInput.value.trim(),
    itemType: selectedItemType,
    diameter: diameterInput.value.trim(),
    scannedAt: new Date().toISOString(),
  };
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
  submissionPreview.textContent = JSON.stringify(payload, null, 2);
});

window.addEventListener("beforeunload", stopCamera);
