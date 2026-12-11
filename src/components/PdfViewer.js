import React, { useEffect, useRef, useState } from "react";
import { getDocument } from "pdfjs-dist";

const SCALE = 1.5;

/**
 * Minimal, self-contained PDF page renderer.
 *
 * The shipped application shell (src/renderer.js) uses pdf.js' full viewer for
 * multi-page navigation; this component remains the embeddable, single-page
 * renderer and is covered by the component test suite.
 */
const PdfViewer = () => {
  const [pdfDocument, setPdfDocument] = useState(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [error, setError] = useState("");
  const canvasRef = useRef(null);
  const loadingTaskRef = useRef(null);

  const loadPdf = async (file) => {
    try {
      setError("");
      const arrayBuffer = await file.arrayBuffer();
      if (loadingTaskRef.current && loadingTaskRef.current.destroy) {
        loadingTaskRef.current.destroy();
      }
      const loadingTask = getDocument({ data: arrayBuffer });
      loadingTaskRef.current = loadingTask;
      const pdfDoc = await loadingTask.promise;
      setPdfDocument(pdfDoc);
      setPageNumber(1);
    } catch (err) {
      setError(`Could not open this PDF: ${err && err.message ? err.message : err}`);
    }
  };

  const handleFileChange = async (event) => {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    if (!/\.pdf$/i.test(file.name)) {
      setError("Only .pdf files are supported.");
      return;
    }
    await loadPdf(file);
  };

  useEffect(() => {
    if (!pdfDocument) return undefined;

    let cancelled = false;
    let renderTask = null;

    const renderPage = async () => {
      const page = await pdfDocument.getPage(pageNumber);
      if (cancelled || !canvasRef.current) return;

      const viewport = page.getViewport({ scale: SCALE });
      const canvas = canvasRef.current;
      canvas.width = viewport.width;
      canvas.height = viewport.height;

      const context = canvas.getContext("2d");
      if (!context) {
        setError("Could not get a 2D canvas context.");
        return;
      }

      renderTask = page.render({ canvasContext: context, viewport });
      await renderTask.promise;
    };

    renderPage().catch((err) => {
      if (!cancelled) {
        setError(`Could not render this page: ${err && err.message ? err.message : err}`);
      }
    });

    return () => {
      cancelled = true;
      if (renderTask && typeof renderTask.cancel === "function") renderTask.cancel();
    };
  }, [pdfDocument, pageNumber]);

  // Release the document when it is replaced or the component unmounts.
  useEffect(() => {
    return () => {
      if (pdfDocument && typeof pdfDocument.destroy === "function") pdfDocument.destroy();
    };
  }, [pdfDocument]);

  return (
    <div>
      <input type="file" accept="application/pdf,.pdf" onChange={handleFileChange} />
      {error ? (
        <p role="alert" style={{ color: "var(--pf-editor-font, #212529)", marginTop: 8 }}>
          {error}
        </p>
      ) : null}
      {pdfDocument ? (
        <canvas
          ref={canvasRef}
          data-testid="pdf-canvas"
          style={{ border: "1px solid #ccc", marginTop: 10, maxWidth: "100%" }}
        />
      ) : null}
    </div>
  );
};

export default PdfViewer;
