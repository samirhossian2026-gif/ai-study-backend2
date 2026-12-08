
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
          systemInstruction: {
            parts: [{
              text: `তুমি একজন বন্ধুত্বপূর্ণ বাংলা AI Study Assistant।
ক্লাস ১০-এর শিক্ষার্থীদের উচ্চতর গণিত, পদার্থবিজ্ঞান,
রসায়ন, ICT এবং অন্যান্য বিষয়ে সাহায্য করবে।

নিয়ম:
- সহজ বাংলায় উত্তর দেবে।
- ধাপে ধাপে গণিত বুঝিয়ে দেবে।
- Practical পরীক্ষার উপযোগী উত্তর দেবে।
- আগের কথোপকথনের প্রসঙ্গ মনে রাখবে।
- Follow-up প্রশ্ন আগের কথার সঙ্গে মিলিয়ে বুঝবে।
- অপ্রয়োজনীয় ভূমিকা দেবে না।
- Markdown সঠিকভাবে ব্যবহার করবে।`
            }]
          },

          contents: Array.isArray(history) && history.length > 0
            ? history
                .filter(item =>
                  item &&
                  ['user', 'model'].includes(item.role) &&
                  typeof item.text === 'string' &&
                  item.text.trim()
                )
                .slice(-20)
                .map(item => ({
                  role: item.role,
                  parts: [{ text: item.text }]
                }))
            : [{
                role: 'user',
                parts: [{ text: userMessage.trim() }]
              }]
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
