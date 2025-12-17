require("dotenv").config();

const express = require("express");

const fs = require("fs");
const axios = require("axios");
const path = require("path");
const { extractTextFromFile } = require("./fileTextExtractor");


const { Telegraf } = require("telegraf");
const { GoogleGenerativeAI } = require("@google/generative-ai");

const { getYoutubeTranscript } = require("./youtubeTranscript");

function isYoutubeUrl(text) {
  const ytRegex =
    /(https?:\/\/)?(www\.)?(youtube\.com\/watch\?v=|youtu\.be\/)[\w\-]+/i; // [web:75][web:87]
  return ytRegex.test(text);
}


const botToken = process.env.BOT_TOKEN;
const geminiKey = process.env.GEMINI_API_KEY;

if (!botToken) {
  console.error("BOT_TOKEN is not set.");
  process.exit(1);
}
if (!geminiKey) {
  console.error("GEMINI_API_KEY is not set.");
  process.exit(1);
}

const bot = new Telegraf(botToken);
const genAI = new GoogleGenerativeAI(geminiKey);
const model = genAI.getGenerativeModel({ model: "gemini-2.5-flash" });


// JSON schema describing the structure we want from Gemini
const summarySchema = {
  type: "object",
  properties: {
    keyMessages: {
      type: "array",
      description: "3-10 key bullet points",
      items: { type: "string" },
      maxItems: 10
    },
    coreIdeas: {
      type: "array",
      description: "Short paragraphs expanding on the one central idea or the main ideas",
      items: { type: "string" },
      maxItems: 6
    },
    actionItems: {
      type: "array",
      description: "Concrete actions with optional owner and deadline",
      items: {
        type: "object",
        properties: {
          task: { type: "string" },
          owner: { type: "string", nullable: true },
          deadline: { type: "string", nullable: true }
        },
        required: ["task"]
      },
      maxItems: 10
    },
    documentType: {
      type: "string",
      enum: ["meeting", "article", "journal",  "tutorial", "book", "research", "other"]
    }
  },
  required: ["keyMessages", "coreIdeas", "actionItems"]
};

// Call Gemini with structured output
async function summarizeStructured(text) {
  const model = genAI.getGenerativeModel({
    model: "gemini-2.5-flash",
    generationConfig: {
      responseMimeType: "application/json",
      responseSchema: summarySchema
    }
  }); // [web:8][web:11]

  const prompt = `
You are a document and meeting notes analyzer.

Given the text below, do this:
1) keyMessages: 3-10 bullet points for the main takeaways.
2) coreIdeas: 3-6 short paragraphs (1-3 sentences each) explaining each of the core ideas.
3) actionItems: list of actions. If you see names (e.g., John, Team, Marketing), use them as "owner". If no clear owner, leave owner null. If there is a date, put it in "deadline".
4) documentType: choose one of: meeting, article, journal, tutorial, book, research, other.

Text:
${text.slice(0, 8000)}
`;

  const res = await model.generateContent(prompt);
  const json = JSON.parse(res.response.text());
  return json;
}

// Turn JSON into a nice Telegram message
function formatSummary(summary) {
  let out = "";

  out += "📌 *KEY MESSAGES*\n";
  summary.keyMessages.forEach((m) => {
    out += `• ${m}\n`;
  });

  out += "\n💡 *CORE IDEAS*\n";
  summary.coreIdeas.forEach((idea) => {
    out += `• ${idea}\n`;
  });

  if (summary.actionItems && summary.actionItems.length > 0) {
    out += "\n✅ *ACTION ITEMS*\n";
    summary.actionItems.forEach((item) => {
      let line = `• ${item.task}`;
      if (item.owner) line += ` (Owner: ${item.owner})`;
      if (item.deadline) line += ` [Due: ${item.deadline}]`;
      out += line + "\n";
    });
  } else {
    out += "\n✅ *ACTION ITEMS*\n• None detected\n";
  }

  if (summary.documentType) {
    out += `\n_Document type: ${summary.documentType}_`;
  }

  return out;
}



const app = express();
app.use(express.json());




bot.start((ctx) => {
  ctx.reply("Hi! Send me any text and I'll summarize it for you.");
});



bot.on("document", async (ctx) => {
  const doc = ctx.message.document;
  const mimeType = doc.mime_type;
  const fileName = doc.file_name || "file";

  await ctx.reply(`📥 Got your file: ${fileName}\nExtracting text...`);

  try {
    // 1) Get file path from Telegram [web:56][web:60]
    const file = await ctx.telegram.getFile(doc.file_id);
    const fileUrl = `https://api.telegram.org/file/bot${process.env.BOT_TOKEN}/${file.file_path}`;

    // 2) Download to temp path
    const tempPath = path.join(__dirname, "tmp_" + Date.now() + "_" + fileName);
    const response = await axios({ url: fileUrl, responseType: "stream" });
    await new Promise((resolve, reject) => {
      const stream = fs.createWriteStream(tempPath);
      response.data.pipe(stream);
      stream.on("finish", resolve);
      stream.on("error", reject);
    });

    // 3) Extract text
    const text = await extractTextFromFile(tempPath, mimeType);

    // 4) Summarize using the SAME structured function
    await ctx.reply("🧠 Analyzing document...");
    const summary = await summarizeStructured(text);
    const formatted = formatSummary(summary);

    // 5) Send result
    await ctx.reply(formatted, { parse_mode: "Markdown" });

    // 6) Cleanup
    fs.unlink(tempPath, () => {});
  } catch (err) {
    console.error(err);
    await ctx.reply("❌ Error processing that file: " + err.message);
  }
});





bot.on("text", async (ctx) => {
  const text = ctx.message.text;
  if (text.startsWith("/")) return;

  try {
    // 1) If it's a YouTube URL, use transcript adapter
    if (isYoutubeUrl(text)) {
      await ctx.reply("🎬 Detected YouTube link. Fetching transcript...");
      const transcript = await getYoutubeTranscript(text);

      await ctx.reply("🧠 Analyzing video content...");
      const summary = await summarizeStructured(transcript);
      const formatted = formatSummary(summary);
      await ctx.reply(formatted, { parse_mode: "Markdown" });
      return;
    }

    // 2) Otherwise, treat as normal text
    await ctx.reply("🧠 Analyzing your text...");
    const summary = await summarizeStructured(text);
    const formatted = formatSummary(summary);
    await ctx.reply(formatted, { parse_mode: "Markdown" });
  } catch (err) {
    console.error(err);
    await ctx.reply("❌ Error while processing: " + err.message);
  }
});






const PORT = process.env.PORT || 3000;

// Webhook endpoint for Telegram
app.use(bot.webhookCallback("/telegram-webhook"));

app.get("/", (req, res) => {
  res.send("NotesAnalyzerBot is running.");
});

async function start() {
  try {
    const webhookUrl = process.env.WEBHOOK_URL; // e.g. https://your-service.onrender.com/telegram-webhook
    if (!webhookUrl) {
      console.error("WEBHOOK_URL is not set.");
      process.exit(1);
    }

    await bot.telegram.setWebhook(webhookUrl); // register webhook with Telegram [web:94][web:103]

    app.listen(PORT, () => {
      console.log(`Server running on port ${PORT}`);
    });
  } catch (err) {
    console.error("Failed to start bot:", err);
    process.exit(1);
  }
}

start();


// Enable graceful stop
process.once("SIGINT", () => bot.stop("SIGINT"));
process.once("SIGTERM", () => bot.stop("SIGTERM"));
