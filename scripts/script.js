const userEntryData = {
  diameter: "",
  imageFile: null,
  imageName: "",
  imageType: "",
  imageSize: 0,
};

window.userEntryData = userEntryData;
window.getUserEntryData = function getUserEntryData() {
  return {
    ...userEntryData,
  };
};

document.addEventListener("DOMContentLoaded", () => {
  const fileInput = document.getElementById("image-upload");
  const diameterInput = document.getElementById("diameter");

  if (!fileInput || !diameterInput) {
    return;
  }

  const updateFileData = () => {
    const selectedFile = fileInput.files[0] || null;

    userEntryData.imageFile = selectedFile;
    userEntryData.imageName = selectedFile ? selectedFile.name : "";
    userEntryData.imageType = selectedFile ? selectedFile.type : "";
    userEntryData.imageSize = selectedFile ? selectedFile.size : 0;
  };

  const updateDiameterData = () => {
    userEntryData.diameter = diameterInput.value.trim();
  };

  fileInput.addEventListener("change", updateFileData);
  diameterInput.addEventListener("input", updateDiameterData);

  updateFileData();
  updateDiameterData();
});
