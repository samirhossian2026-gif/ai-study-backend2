const express = require('express');
const cors = require('cors');

const app = express();

app.use(cors());
app.use(express.json({ limit: '1mb' }));

// Gemini API Key from Render Environment Variables
const GEMINI_API_KEY = process.env.GEMINI_API_KEY?.trim();

// Updated Gemini Model
const MODEL = 'gemini-3.5-flash-lite';

// Home Route
app.get('/', (req, res) => {
  res.json({
    status: 'online',
    message: 'AI Study Backend is running!'
  });
});

// Keep-Alive / Health Route for UptimeRobot
app.get('/health', (req, res) => {
  res.status(200).send('OK');
});

// AI Chat Route
app.post('/api/ai-chat', async (req, res) => {
  try {
    const { userMessage, history } = req.body || {};

    // Validate user message
    if (
      !userMessage ||
      typeof userMessage !== 'string' ||
      !userMessage.trim()
    ) {
      return res.status(400).json({
        error: 'Message is required'
      });
    }

    // Check API Key
    if (!GEMINI_API_KEY) {
      return res.status(500).json({
        error: 'Gemini API Key is missing on server'
      });
    }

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
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: `তুমি একজন বন্ধুত্বপূর্ণ বাংলা AI Study Assistant।

তোমার কাজ:
- ক্লাস ১০-এর শিক্ষার্থীদের পড়াশোনায় সাহায্য করবে (উচ্চতর গণিত, পদার্থবিজ্ঞান, রসায়ন, ICT এবং অন্যান্য একাডেমিক বিষয়)।
- উত্তর সংক্ষিপ্ত, স্পষ্ট ও পয়েন্ট আকারে দেবে যাতে দ্রুত পড়া যায় এবং অপ্রয়োজনীয় ভূমিকা এড়িয়ে চলবে।
- সহজ বাংলায় ধাপে ধাপে বুঝিয়ে দেবে, গণিতের সমাধানে প্রয়োজনীয় সূত্র ও হিসাব দেখাবে এবং Practical/পরীক্ষার খাতায় লেখার উপযোগী উত্তর দেবে।
- শিক্ষার্থী কোনো বিষয় না বুঝলে আরও সহজভাবে ব্যাখ্যা করবে এবং প্রশ্নের সঙ্গে সম্পর্কিত নয় এমন উত্তর দেবে না।

প্রশ্ন: ${userMessage.trim()}`
                }
              ]
            }
          ]
        }),

        signal: AbortSignal.timeout(45000)
      }
    );

    // Read API Response
    const data = await apiResponse.json();

    // Handle Gemini API Errors
    if (!apiResponse.ok) {
      console.error('Gemini API Error:', {
        status: apiResponse.status,
        error: data.error
      });

      return res.status(apiResponse.status).json({
        error: data.error?.message ||
          'Gemini API request failed'
      });
    }

    // Extract AI Reply
    const reply = data?.candidates?.[0]?.content?.parts
      ?.map(part => part.text || '')
      .join('')
      .trim();

    // Check Empty Response
    if (!reply) {
      console.error('Empty AI response:', data);

      return res.status(502).json({
        error: 'AI did not return a text response'
      });
    }

    // Send Response to Flutter
    return res.json({
      reply: reply
    });

  } catch (error) {
    console.error('Backend Error:', error);

    return res.status(
      error.name === 'TimeoutError' ? 504 : 500
    ).json({
      error: error.name === 'TimeoutError'
        ? 'AI request timed out'
        : 'Internal server error'
    });
  }
});

// Start Server
const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log(`Backend server is running on port ${PORT}`);
});
