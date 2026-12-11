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
    <div
      style={{
        padding: "8px 16px",
        background: "var(--pf-editor-font, #faf7f2)",
        display: "flex",
        alignItems: "center",
        height: "44px",
      }}
    >
      <button
        onClick={handleOpen}
        style={{
          flexShrink: 0,
          minWidth: "44px",
          height: "44px",
          marginRight: "8px",
        }}
      >
        Open PDF
      </button>
      {filePath && (
        <span
          style={{
            flexShrink: 0,
            minWidth: "44px",
            marginLeft: "8px",
            color: "var(--pf-editor-font, #212529)",
          }}
        >
          Selected: {filePath}
        </span>
      )}
    </div>
  );
};

export default Toolbar;