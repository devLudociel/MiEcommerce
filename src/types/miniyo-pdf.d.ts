declare module 'pdfmake/build/pdfmake' {
  const pdf: {
    createPdf(definition: {
      pageSize: { width: number; height: number };
      pageMargins: number;
      content: {
        image: string;
        width: number;
        height: number;
        absolutePosition: { x: number; y: number };
      }[];
    }): { getBlob: (done: (file: Blob) => void) => void };
  };
  export default pdf;
}
