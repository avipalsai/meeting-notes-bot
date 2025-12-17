const fs = require("fs");
const mammoth = require("mammoth");
const { PdfReader } = require("pdfreader");


async function extractTextFromFile(filePath, mimeType) {
  if (mimeType === "text/plain") {
    return fs.readFileSync(filePath, "utf-8");
  }


  if (
    mimeType ===
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  ) {
    const result = await mammoth.extractRawText({ path: filePath }); // .docx [web:57][web:69]
    return result.value;
  }


    if (mimeType === "application/pdf") {
    const dataBuffer = fs.readFileSync(filePath);

    return new Promise((resolve, reject) => {
      const reader = new PdfReader();
      let text = "";

      reader.parseBuffer(dataBuffer, (err, item) => {
        if (err) {
          return reject(err);
        }
        if (!item) {
          // end of file
          return resolve(text);
        }
        if (item.text) {
          text += item.text + " ";
        }
      });
    });
  }



  throw new Error("Unsupported file type: " + mimeType);
}

module.exports = { extractTextFromFile };
