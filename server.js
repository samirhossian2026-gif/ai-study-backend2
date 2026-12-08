
const express = require('express');
const cors = require('cors');

const app = express();

app.use(cors());
app.use(express.json({ limit: '12mb' }));

// Environment Variables
const GEMINI_API_KEY = process.env.GEMINI_API_KEY?.trim();
const MODEL =
  process.env.GEMINI_MODEL?.trim() || 'gemini-3.5-flash-lite';

// Home Route
app.get('/', (req, res) => {
  res.json({
    status: 'online',
    message: 'AI Study Backend is running!',
    features: [
      'AI Chat',
      'Image Understanding',
      'Smart Math Solver',
      'Chat History',
      'Auto Retry',
      'Bangla Study Assistant'
    ]
  });
});

// AI Study Instructions
const SYSTEM_INSTRUCTION = `
তুমি একজন উন্নত বাংলা AI Study Assistant।

তোমার প্রধান কাজ:
- ক্লাস ১০-এর শিক্ষার্থীদের পড়াশোনায় সাহায্য করা।
- উচ্চতর গণিত, পদার্থবিজ্ঞান, রসায়ন, ICT, বাংলা ও ইংরেজি বুঝিয়ে দেওয়া।
- সহজ ও পরিষ্কার বাংলায় উত্তর দেওয়া।
- আগের কথোপকথনের Context মনে রেখে উত্তর দেওয়া।

গণিত সমাধানের বিশেষ নিয়ম:
1. প্রথমে প্রশ্নটি ভালোভাবে বুঝবে।
2. প্রদত্ত তথ্য (Given) লিখবে।
3. প্রয়োজনীয় সূত্র (Formula) লিখবে।
4. সূত্রে মান বসাবে।
5. প্রতিটি হিসাব ধাপে ধাপে দেখাবে।
6. প্রয়োজন হলে এককসহ উত্তর দেবে।
7. শেষে চূড়ান্ত উত্তর স্পষ্টভাবে লিখবে।
8. প্রতিটি হিসাব পুনরায় যাচাই করবে।

IMAGE UNDERSTANDING:
- ব্যবহারকারী ছবি দিলে সম্পূর্ণ ছবিটি বিশ্লেষণ করবে।
- ছবির লেখা, অঙ্ক, সূত্র ও ডায়াগ্রাম বুঝবে।
- ছবি অস্পষ্ট হলে অনুমান না করে জানাবে।
- ছবিতে থাকা প্রশ্নের উত্তর ধাপে ধাপে দেবে।
- প্রয়োজন হলে ছবির গুরুত্বপূর্ণ অংশগুলো ব্যাখ্যা করবে।
- গণিতের ছবিতে প্রতিটি সংখ্যা ও চিহ্ন ভালোভাবে যাচাই করবে।
- ছবির কোনো তথ্য বুঝতে না পারলে সেটি স্পষ্টভাবে জানাবে।

VISUAL LEARNING:
- যে বিষয় ছবি দিয়ে বোঝানো সহজ, সেখানে একটি Diagram বা Illustration
  প্রয়োজন বলে উল্লেখ করবে।
- ছবির প্রতিটি গুরুত্বপূর্ণ অংশের নাম ও কাজ বুঝিয়ে দেবে।
- বাস্তবে তৈরি না হওয়া কোনো ছবির URL বা Image Link তৈরি করবে না।
- শুধু ছবি প্রয়োজন হলেই Visual Explanation প্রস্তাব করবে।

গুরুত্বপূর্ণ:
- কোনো হিসাব অনুমান করে করবে না।
- সূত্র ভুল ব্যবহার করবে না।
- প্রশ্নে তথ্য অসম্পূর্ণ থাকলে তা জানাবে।
- একই অঙ্কে কোনো ধাপ বাদ দেবে না।
- অপ্রয়োজনীয় বড় উত্তর দেবে না।
- শিক্ষার্থী ভুল বুঝলে সহজভাবে আবার বুঝিয়ে দেবে।
- আগের কথোপকথনের সঙ্গে বর্তমান প্রশ্নের সম্পর্ক বজায় রাখবে।

ICT Practical:
উত্তর প্রয়োজন হলে এই ৫টি অংশে সাজাবে:
1. উদ্দেশ্য
2. প্রয়োজনীয় উপকরণ
3. কাজের ধাপ
4. ফলাফল
5. পরীক্ষার খাতায় লেখার নিয়ম

পরীক্ষার উপযোগী উত্তর:
প্রয়োজন অনুযায়ী সংজ্ঞা, ব্যাখ্যা, সূত্র ও উদাহরণ ব্যবহার করবে।
`;

// Retry Helper
const sleep = (ms) =>
  new Promise(resolve => setTimeout(resolve, ms));

async function generateWithRetry(contents) {
  const MAX_ATTEMPTS = 3;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': GEMINI_API_KEY
          },
          body: JSON.stringify({
            systemInstruction: {
              parts: [{ text: SYSTEM_INSTRUCTION }]
            },
            contents,
            generationConfig: {
              temperature: 0.2,
              maxOutputTokens: 2048
            }
          }),
          signal: AbortSignal.timeout(65000)
        }
      );

      const data = await response.json();

      if (response.ok) {
        return data;
      }

      const retryable = [
        429, 500, 502, 503, 504
      ].includes(response.status);

      if (!retryable || attempt === MAX_ATTEMPTS) {
        const error = new Error(
          data.error?.message || 'Gemini API request failed'
        );

        error.status = response.status;
        throw error;
      }

      console.log(
        `Gemini retry ${attempt}/${MAX_ATTEMPTS} - ${response.status}`
      );

    } catch (error) {
      if (error.status) {
        throw error;
      }

      if (attempt === MAX_ATTEMPTS) {
        throw error;
      }

      console.log(`Network retry ${attempt}/${MAX_ATTEMPTS}`);
    }

    await sleep(1000 * Math.pow(2, attempt - 1));
  }

  throw new Error('AI request failed');
}

// AI Chat Route
app.post('/api/ai-chat', async (req, res) => {
  try {
    const {
      userMessage,
      history = [],
      imageBase64,
      mimeType
    } = req.body || {};

    // Validate Message
    if (
      typeof userMessage !== 'string' ||
      !userMessage.trim()
    ) {
      return res.status(400).json({
        error: 'Message is required'
      });
    }

    if (userMessage.length > 4000) {
      return res.status(400).json({
        error: 'Message is too long'
      });
    }

    // Check API Key
    if (!GEMINI_API_KEY) {
      return res.status(500).json({
        error: 'Gemini API Key is missing on server'
      });
    }

    // Prepare Chat History
    const safeHistory = Array.isArray(history)
      ? history
          .filter(item =>
            item &&
            ['user', 'model'].includes(item.role) &&
            typeof item.text === 'string' &&
            item.text.trim()
          )
          .slice(-12)
          .map(item => ({
            role: item.role,
            parts: [{
              text: item.text.slice(0, 4000)
            }]
          }))
      : [];

    // Current Message
    const currentParts = [
      { text: userMessage.trim() }
    ];

    // IMAGE UNDERSTANDING
    if (imageBase64) {
      if (typeof imageBase64 !== 'string') {
        return res.status(400).json({
          error: 'Invalid image data'
        });
      }

      const allowedMimeTypes = [
        'image/jpeg',
        'image/png',
        'image/webp'
      ];

      if (!allowedMimeTypes.includes(mimeType)) {
        return res.status(400).json({
          error: 'Unsupported image format'
        });
      }

      // Support both raw Base64 and Data URL
      const cleanBase64 = imageBase64.replace(
        /^data:image\/[a-zA-Z0-9.+-]+;base64,/,
        ''
      );

      if (
        cleanBase64.length > 11 * 1024 * 1024 ||
        !/^[A-Za-z0-9+/]*={0,2}$/.test(cleanBase64)
      ) {
        return res.status(400).json({
          error: 'Invalid or oversized image'
        });
      }

      currentParts.push({
        inlineData: {
          mimeType: mimeType,
          data: cleanBase64
        }
      });
    }

    const contents = [
      ...safeHistory,
      {
        role: 'user',
        parts: currentParts
      }
    ];

    // Generate AI Response
    const data = await generateWithRetry(contents);

    // Extract Reply
    const reply = data?.candidates?.[0]?.content?.parts
      ?.map(part => part.text || '')
      .join('')
      .trim();

    if (!reply) {
      console.error('Empty Gemini Response:', {
        promptFeedback: data.promptFeedback,
        candidates: data.candidates
      });

      return res.status(502).json({
        error: 'AI could not generate an answer. Please try again.'
      });
    }

    // Flutter Response Format (UNCHANGED)
    return res.json({
      reply: reply
    });

  } catch (error) {
    console.error('Backend Error:', {
      message: error.message,
      status: error.status
    });

    if (
      error.name === 'TimeoutError' ||
      error.name === 'AbortError'
    ) {
      return res.status(504).json({
        error: 'AI request timed out. Please try again.'
      });
    }

    if (error.status) {
      return res.status(error.status).json({
        error: error.message
      });
    }

    return res.status(500).json({
      error: 'Internal server error'
    });
  }
});

// Start Server
const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log(`Backend server is running on port ${PORT}`);
  console.log(`Gemini Model: ${MODEL}`);
});
