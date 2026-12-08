
const express = require('express');
const cors = require('cors');

const app = express();

app.use(cors());
app.use(express.json({ limit: '1mb' }));

const GEMINI_API_KEY = process.env.GEMINI_API_KEY?.trim();

const MODEL = 'gemini-3.8-flash';

app.get('/', (req, res) => {
  res.json({
    status: 'online',
    message: 'AI Study Backend is running!'
  });
});

app.post('/api/ai-chat', async (req, res) => {
  try {
    const { userMessage } = req.body;

    if (!userMessage || typeof userMessage !== 'string' || !userMessage.trim()) {
      return res.status(400).json({
        error: 'Message is required'
      });
    }

    if (!GEMINI_API_KEY) {
      return res.status(500).json({
        error: 'Gemini API Key is missing on server'
      });
    }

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
ক্লাস ১০-এর শিক্ষার্থীদের উচ্চতর গণিত, পদার্থবিজ্ঞান,
রসায়ন, ICT এবং অন্যান্য বিষয়ে সাহায্য করবে।
সহজ বাংলায় ধাপে ধাপে বুঝিয়ে উত্তর দেবে।

প্রশ্ন: ${userMessage.trim()}`
                }
              ]
            }
          ]
        }),
        signal: AbortSignal.timeout(60000)
      }
    );

    const data = await apiResponse.json();

    if (!apiResponse.ok) {
      console.error('Gemini API Error:', {
        status: apiResponse.status,
        error: data.error
      });

      return res.status(apiResponse.status).json({
        error: data.error?.message || 'Gemini API request failed'
      });
    }

    const reply = data?.candidates?.[0]?.content?.parts
      ?.map(part => part.text || '')
      .join('')
      .trim();

    if (!reply) {
      console.error('Empty AI response:', data);

      return res.status(502).json({
        error: 'AI did not return a text response'
      });
    }

    return res.json({ reply });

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

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log(`Backend server is running on port ${PORT}`);
});

