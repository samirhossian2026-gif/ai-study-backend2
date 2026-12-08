
const express = require('express');
const cors = require('cors');

const app = express();

app.use(cors());
app.use(express.json({ limit: '1mb' }));

// Environment Variables
const GEMINI_API_KEY = process.env.GEMINI_API_KEY?.trim();
const MODEL = process.env.GEMINI_MODEL?.trim() || 'gemini-3.8-flash';

// Home Route
app.get('/', (req, res) => {
  res.json({
    status: 'online',
    message: 'AI Study Backend is running!'
  });
});

// AI Study Instructions
const SYSTEM_INSTRUCTION = `
তুমি একজন উন্নত বাংলা AI Study Assistant।

তোমার প্রধান কাজ:
- ক্লাস ১০-এর শিক্ষার্থীদের পড়াশোনায় সাহায্য করা।
- উচ্চতর গণিত, পদার্থবিজ্ঞান, রসায়ন, ICT, বাংলা ও ইংরেজি বুঝিয়ে দেওয়া।
- সহজ ও পরিষ্কার বাংলায় উত্তর দেওয়া।
- শিক্ষার্থীর আগের প্রশ্নের Context মনে রেখে উত্তর দেওয়া।

গণিত সমাধানের বিশেষ নিয়ম:
1. প্রথমে প্রশ্নটি ভালোভাবে বুঝবে।
2. প্রদত্ত তথ্য (Given) লিখবে।
3. প্রয়োজনীয় সূত্র (Formula) লিখবে।
4. সূত্রে মান বসাবে।
5. প্রতিটি হিসাব ধাপে ধাপে দেখাবে।
6. প্রয়োজন হলে এককসহ উত্তর দেবে।
7. শেষে চূড়ান্ত উত্তর স্পষ্টভাবে লিখবে।

গুরুত্বপূর্ণ:
- কোনো হিসাব অনুমান করে করবে না।
- সূত্র ভুল ব্যবহার করবে না।
- প্রশ্নে তথ্য অসম্পূর্ণ থাকলে তা জানাবে।
- একই অঙ্কে একাধিক ধাপ থাকলে কোনো ধাপ বাদ দেবে না।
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

// AI Chat Route
app.post('/api/ai-chat', async (req, res) => {
  try {
    const { userMessage, history = [] } = req.body || {};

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
        error: 'Message is too long. Please send a shorter question.'
      });
    }

    // Check API Key
    if (!GEMINI_API_KEY) {
      return res.status(500).json({
        error: 'Gemini API Key is missing on server'
      });
    }

    // Validate and Limit Chat History
    const safeHistory = Array.isArray(history)
      ? history
          .filter(item =>
            item &&
            ['user', 'model'].includes(item.role) &&
            typeof item.text === 'string' &&
            item.text.trim().length > 0
          )
          .slice(-12)
          .map(item => ({
            role: item.role,
            parts: [
              {
                text: item.text.slice(0, 4000)
              }
            ]
          }))
      : [];

    // Add Current User Message
    const contents = [
      ...safeHistory,
      {
        role: 'user',
        parts: [
          {
            text: userMessage.trim()
          }
        ]
      }
    ];

    // Gemini API Request
    const apiResponse = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`,
      {
        method: 'POST',

        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': GEMINI_API_KEY
        },

        body: JSON.stringify({
          systemInstruction: {
            parts: [
              {
                text: SYSTEM_INSTRUCTION
              }
            ]
          },

          contents: contents,

          generationConfig: {
            temperature: 0.2,
            maxOutputTokens: 2048
          }
        }),

        signal: AbortSignal.timeout(65000)
      }
    );

    const data = await apiResponse.json();

    // Handle Gemini API Error
    if (!apiResponse.ok) {
      console.error('Gemini API Error:', {
        status: apiResponse.status,
        error: data.error
      });

      return res.status(apiResponse.status).json({
        error:
          data.error?.message ||
          'Gemini API request failed'
      });
    }

    // Extract AI Response
    const reply = data?.candidates?.[0]?.content?.parts
      ?.map(part => part.text || '')
      .join('')
      .trim();

    // Empty Response
    if (!reply) {
      console.error('Empty Gemini Response:', {
        promptFeedback: data.promptFeedback,
        candidates: data.candidates
      });

      return res.status(502).json({
        error: 'AI could not generate an answer. Please try again.'
      });
    }

    // Send Response to Flutter
    return res.json({
      reply: reply
    });

  } catch (error) {
    console.error('Backend Error:', error);

    if (
      error.name === 'TimeoutError' ||
      error.name === 'AbortError'
    ) {
      return res.status(504).json({
        error: 'AI request timed out. Please try again.'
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
