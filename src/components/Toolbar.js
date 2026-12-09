import React, { useState } from "react";

const Toolbar = () => {
  const [filePath, setFilePath] = useState("");

  const handleOpen = async () => {
    try {
      const result = await window.puthiflowApi.openFileDialog();
      if (result && !result.canceled && result.filePaths && result.filePaths[0]) {
        setFilePath(result.filePaths[0]);
      }
    } catch (err) {
      console.error("Failed to open file dialog:", err);
    }
  };

  return (
    <div style={{ padding: "10px", background: "#f5f5f5", display: "flex", alignItems: "center" }}>
      <button onClick={handleOpen}>Open PDF</button>
      {filePath && <span style={{ marginLeft: "10px" }}>Selected: {filePath}</span>}
    </div>
  );
};

export default Toolbar;