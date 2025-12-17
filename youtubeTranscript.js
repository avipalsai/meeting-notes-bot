const axios = require("axios");

async function getYoutubeTranscript(url) {
  const apiKey = process.env.SUPADATA_API_KEY;
  if (!apiKey) {
    throw new Error("SUPADATA_API_KEY is not set");
  }

  const endpoint = "https://api.supadata.ai/v1/transcript"; // [web:13][web:86]

  const res = await axios.get(endpoint, {
    params: { url },
    headers: {
      "x-api-key": apiKey
    },
    timeout: 20000
  });

  // Supadata returns segments in content[].text [web:13]
  const data = res.data;
  if (!data || !Array.isArray(data.content)) {
    throw new Error("Unexpected transcript format from Supadata");
  }

  const transcript = data.content
    .map((segment) => segment.text)
    .join(" ");

  if (!transcript || transcript.trim().length === 0) {
    throw new Error("Empty transcript returned");
  }

  return transcript;
}

module.exports = { getYoutubeTranscript };
