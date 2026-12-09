import React, { useEffect, useState, useRef } from "react";
import { getDocument } from "pdfjs-dist";

const PdfViewer = () => {
  const [pdfDocument, setPdfDocument] = useState(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [scale, setScale] = useState(1.5);
  const canvasRef = useRef(null);

  const loadPdf = async (file) => {
    const arrayBuffer = await file.arrayBuffer();
    const loadingTask = getDocument({ data: arrayBuffer });
    const pdfDoc = await loadingTask.promise;
    setPdfDocument(pdfDoc);
    setPageNumber(1);
    if (canvasRef.current) {
      canvasRef.current = null;
    }
  };

  useEffect(() => {
    if (!pdfDocument) return;

    const renderPage = async (num) => {
      if (!canvasRef.current) return;

      const page = await pdfDocument.getPage(num);
      const viewport = page.getViewport({ scale });
      canvasRef.current.height = viewport.height;
      canvasRef.current.width = viewport.width;

      const ctx = canvasRef.current.getContext("2d");
      if (!ctx) {
        console.error("Could not get canvas context");
        return;
      }

      await pdfDocument.getPage(num).then((page) => {
        page.render({
          canvasContext: ctx,
          viewport,
        }).promise;
      });
    };

    renderPage(pageNumber);
  }, [pdfDocument, pageNumber, canvasRef]);

  const handleFileChange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    const arrayBuffer = await file.arrayBuffer();
    const loadingTask = getDocument({ data: arrayBuffer });
    const pdfDoc = await loadingTask.promise;
    setPdfDocument(pdfDoc);
    setPageNumber(1);
  };

  return (
    <div>
      <input
        type="file"
        accept="application/pdf"
        onChange={handleFileChange}
      />
      {pdfDocument && (
        <canvas
          ref={canvasRef}
          style={{ border: "1px solid #ccc", marginTop: "10px" }}
        />
      )}
    </div>
  );
};

export default PdfViewer;